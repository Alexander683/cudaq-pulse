import { useEffect, useState, type FormEvent, type MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Panel from "../components/common/Panel";
import { rpc } from "./rpc";

type Recipe = { path: string; name: string };
type Proposal = {
  id: string;
  path: string;
  state: string;
  summary: string;
  diff: string;
  recipe?: { backend?: string };
  visual_program?: unknown;
  applied_revision?: string;
  preflight?: { point_count?: number; backend?: string; target?: string; check?: string };
};

const input = "w-full rounded-md border border-[var(--border)] bg-[var(--bg)] p-2 text-xs";
const button = "rounded-md border border-[var(--border)] px-3 py-2 text-xs font-semibold hover:border-[var(--accent)] disabled:opacity-50";

export default function PulseAssistant({ defaultRecipe, requestedProposal, onApplied, onNavigate }: {
  defaultRecipe?: string;
  requestedProposal?: string;
  onApplied: () => void;
  onNavigate: () => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [recipe, setRecipe] = useState(defaultRecipe ?? "");
  const [prompt, setPrompt] = useState("");
  const [externalId, setExternalId] = useState("");
  const [proposal, setProposal] = useState<Proposal>();
  const [reviewedLink, setReviewedLink] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const params = new URLSearchParams(location.search);
  const run = params.get("run");
  const point = params.get("point");
  const routeRecipe = params.get("recipe");
  const loadingProposal = Boolean(requestedProposal && reviewedLink !== requestedProposal);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const available = await rpc<Recipe[]>("list_recipes");
        const recorded = run ? await rpc<{ recipe_path?: string }>("get_run", { id: run }).catch(() => null) : null;
        if (active) {
          setRecipes(available);
          const preferred = routeRecipe ?? recorded?.recipe_path ?? defaultRecipe;
          setRecipe(path => available.find(entry => entry.path === preferred)?.path ??
            available.find(entry => entry.path === path)?.path ?? available[0]?.path ?? "");
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
      }
    }
    void load();
    return () => { active = false; };
  }, [defaultRecipe, routeRecipe, run]);

  useEffect(() => {
    if (!requestedProposal) return;
    let active = true;
    setProposal(undefined);
    setError("");
    rpc<Proposal>("agent_status", { id: requestedProposal }).then(result => {
      if (active) setProposal(result);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    }).finally(() => {
      if (active) setReviewedLink(requestedProposal);
    });
    return () => { active = false; };
  }, [requestedProposal]);

  async function act(action: () => Promise<void>) {
    if (busy || loadingProposal) return;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  }

  function propose(event: FormEvent) {
    event.preventDefault();
    void act(async () => {
      setProposal(undefined);
      const current = await rpc<{ revision: string }>("read_recipe", { path: recipe });
      const recorded = run && point !== null ? await rpc<{ recipe_path?: string }>("get_run", { id: run }) : null;
      const context = recorded?.recipe_path === recipe && point !== null && /^\d+$/.test(point)
        ? { run_id: run, point_index: Number(point) }
        : {};
      setProposal(await rpc<Proposal>("agent_propose", { path: recipe, revision: current.revision, prompt, ...context }));
    });
  }

  function apply(current: Proposal) {
    void act(async () => {
      const saved = await rpc<{ revision: string }>("agent_apply", { id: current.id });
      setProposal({ ...current, state: "applied", applied_revision: saved.revision });
      onApplied();
    });
  }

  function simulate(current: Proposal) {
    if (!current.applied_revision) return;
    void act(async () => {
      const result = await rpc<{ id: string }>("submit", {
        path: current.path, revision: current.applied_revision, action: "run",
      });
      onNavigate();
      navigate({ pathname: "/run", search: new URLSearchParams({ recipe: current.path, run: result.id }).toString() });
    });
  }

  const checkpoint = proposal?.preflight;
  const backend = checkpoint?.backend ?? proposal?.recipe?.backend ?? "simulator";
  const installedRecipe = proposal?.state === "applied" && proposal.recipe;

  function followLink(event: MouseEvent<HTMLAnchorElement>) {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onNavigate();
  }

  return (
    <div className="space-y-3">
      <Panel title="Experiment">
        <form className="space-y-2" onSubmit={propose}>
          <label className="block text-xs text-[var(--muted)]">Recipe
            <select className={input} value={recipe} onChange={event => setRecipe(event.target.value)} disabled={!recipes.length || busy}>
              {recipes.map(item => <option key={item.path} value={item.path}>{item.name}</option>)}
            </select>
          </label>
          <label className="block text-xs text-[var(--muted)]">Propose a sweep change
            <textarea className={input} rows={3} maxLength={4000} required value={prompt}
              onChange={event => setPrompt(event.target.value)} placeholder="Set detuning from -5 to 5 with 7 points" />
          </label>
          <button className={button} disabled={!recipe || busy || loadingProposal}>Prepare proposal</button>
        </form>
      </Panel>
      {error && <p className="text-xs text-rose-400" role="alert">{error}</p>}
      {loadingProposal && <p role="status" className="text-xs text-[var(--muted)]">Loading proposal…</p>}
      {proposal && !loadingProposal && (
        <Panel title="Review proposal">
          <p className="break-words text-xs">{proposal.summary}</p>
          <p className="mt-1 break-words text-[11px] text-[var(--muted)]">
            {[proposal.path, checkpoint?.target, checkpoint?.backend, checkpoint?.check,
              checkpoint?.point_count !== undefined ? `${checkpoint.point_count} points` : null].filter(Boolean).join(" · ")}
          </p>
          <pre className="my-3 max-h-64 overflow-auto whitespace-pre-wrap break-all bg-[var(--bg)] p-2 text-[11px]">{proposal.diff}</pre>
          {proposal.state === "applied" && <p role="status" className="mb-2 text-xs text-[var(--accent)]">Proposal applied</p>}
          <div className="flex flex-wrap items-center gap-2">
            {proposal.state === "prepared" && <button type="button" className={button} disabled={busy}
              onClick={() => apply(proposal)}>Apply reviewed change</button>}
            {installedRecipe && backend === "simulator" && proposal.applied_revision && (
              <button type="button" className={button} disabled={busy} onClick={() => simulate(proposal)}>Simulate updated recipe</button>
            )}
            {installedRecipe && backend.startsWith("hardware:") && (
              <Link className={button} onClick={followLink} to={{
                pathname: "/run", search: new URLSearchParams({ recipe: proposal.path }).toString(), hash: "run",
              }}>Open hardware run review</Link>
            )}
            {proposal.recipe ? (
              <Link className={button} onClick={followLink} to={{
                pathname: "/calibration", search: new URLSearchParams({ recipe: proposal.path }).toString(), hash: "builder",
              }}>Open sweep builder</Link>
            ) : (
              <Link className={button} onClick={followLink} to={{
                pathname: "/", search: new URLSearchParams({ source: proposal.path }).toString(),
              }}>{proposal.visual_program ? "Open visual program" : "Open source"}</Link>
            )}
          </div>
        </Panel>
      )}
      <details className="rounded-md border border-[var(--border)] p-2 text-xs">
        <summary>Review an MCP proposal</summary>
        <form className="mt-2 flex flex-wrap gap-2" onSubmit={event => {
          event.preventDefault();
          void act(async () => setProposal(await rpc<Proposal>("agent_status", { id: externalId.trim() })));
        }}>
          <input className={input} aria-label="MCP proposal ID" value={externalId} required pattern="[a-f0-9]{32}"
            onChange={event => setExternalId(event.target.value)} />
          <button className={button} disabled={busy || loadingProposal}>Open proposal</button>
        </form>
      </details>
    </div>
  );
}
