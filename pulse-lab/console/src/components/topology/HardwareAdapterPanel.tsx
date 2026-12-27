import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import Panel from "../common/Panel";
import type { RecipeFile } from "../sweeps/sweepData";
import { rpc } from "../../pulse/rpc";
import type { Workspace } from "../../pulse/Workspace";

interface Adapter {
  command: string[];
  targets: string[];
  max_points: number;
  max_shots: number;
  max_total_shots?: number;
  timeout_seconds?: number;
  dependencies?: string[];
}

interface AdapterProfile {
  revision: string;
  adapters: Record<string, Adapter>;
  python: string;
}

interface AdapterDraft {
  name: string;
  executable: string;
  args: string[];
  targets: string;
  points: string;
  shots: string;
  total: string;
  timeout: string;
  dependencies: string;
}

const quiet = "text-xs text-[var(--muted)]";
const field = "min-h-8 w-full min-w-0 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-xs";
const button = "min-h-8 rounded-md border border-[var(--border)] px-2 text-xs hover:border-[var(--accent)] disabled:opacity-50";
const primary = "min-h-8 rounded-md bg-[var(--accent)] px-3 text-xs font-semibold text-black disabled:opacity-50";
const note = (error: unknown) => error instanceof Error ? error.message : String(error);
const lines = (value: string) => value.split("\n").map(line => line.trim()).filter(Boolean);

function editor(name = "", adapter?: Adapter, target = ""): AdapterDraft {
  return {
    name, executable: adapter?.command[0] ?? "", args: adapter?.command.slice(1) ?? [],
    targets: adapter?.targets.join("\n") ?? target, points: String(adapter?.max_points ?? 1),
    shots: String(adapter?.max_shots ?? 1), total: String(adapter?.max_total_shots ?? ""),
    timeout: String(adapter?.timeout_seconds ?? ""), dependencies: adapter?.dependencies?.join("\n") ?? "",
  };
}

export default function HardwareAdapterPanel({ workspace, experiment, onChanged, onSelected }: {
  workspace: Workspace;
  experiment: RecipeFile | null;
  onChanged?: () => void;
  onSelected?: () => void;
}) {
  const [profile, setProfile] = useState<AdapterProfile>();
  const [draft, setDraft] = useState<AdapterDraft>();
  const [editing, setEditing] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [checked, setChecked] = useState<{ name: string; status: string; message: string }>();
  const target = experiment?.recipe.target;
  const active = experiment?.recipe.backend || "simulator";
  const adapters = profile?.adapters ?? workspace.hardware_backends ?? {};

  function change<Key extends keyof AdapterDraft>(key: Key, value: AdapterDraft[Key]) {
    setDraft(current => current && { ...current, [key]: value });
  }

  async function perform(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (reason) {
      setError(note(reason));
    } finally {
      setBusy(false);
    }
  }

  function open(name = "") {
    void perform(async () => {
      const current = await rpc<AdapterProfile>("hardware_adapters");
      setProfile(current);
      setEditing(name);
      setDraft(editor(name, current.adapters[name], target));
    });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || !profile) return;
    const adapter: Adapter = {
      command: [draft.executable.trim(), ...draft.args],
      targets: lines(draft.targets),
      max_points: Number(draft.points), max_shots: Number(draft.shots),
      ...(draft.total ? { max_total_shots: Number(draft.total) } : {}),
      ...(draft.timeout ? { timeout_seconds: Number(draft.timeout) } : {}),
      ...(draft.dependencies.trim() ? { dependencies: lines(draft.dependencies) } : {}),
    };
    void perform(async () => {
      const name = draft.name.trim();
      const saved = await rpc<AdapterProfile>("save_hardware_adapter", { name, adapter,
        revision: profile.revision, replace: Boolean(editing) });
      setProfile(saved);
      setDraft(undefined);
      setChecked(undefined);
      setNotice(`Saved ${name}.`);
      onChanged?.();
    });
  }

  function check(name: string) {
    void perform(async () => {
      const result = await rpc<{ status: string; message: string }>("check_hardware_adapter", { name });
      setChecked({ name, ...result });
    });
  }

  function select(name?: string) {
    if (!experiment) return;
    void perform(async () => {
      await rpc<RecipeFile>("select_hardware_adapter", { path: experiment.path, revision: experiment.revision, name: name ?? null });
      setNotice(name ? `Selected ${name} for this experiment.` : "Selected the simulator for this experiment.");
      onSelected?.();
    });
  }

  return <Panel title="Hardware adapters" actions={
    <button type="button" className={button} onClick={() => open()} disabled={busy || Boolean(draft)}>+ Add adapter</button>
  }>
    <div className="min-w-0 space-y-3">
      {!Object.keys(adapters).length && !draft && <p className={quiet}>Connect an existing control integration to run on lab hardware.</p>}
      {Object.entries(adapters).map(([name, adapter]) => {
        const selected = active === `hardware:${name}`;
        const supports = target !== undefined && adapter.targets.includes(target);
        return <article key={name} className="space-y-2 rounded-md border border-[var(--border)] p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3 className="break-all font-mono text-xs font-semibold">{name}</h3>
            <span className={quiet}>{selected ? "Selected for experiment" : adapter.targets.join(", ")}</span>
          </div>
          <p className={quiet}>{adapter.max_points} points · {adapter.max_shots} shots per point
            {adapter.max_total_shots === undefined ? "" : ` · ${adapter.max_total_shots} total shots`}</p>
          <div className="flex flex-wrap gap-2">
            {supports && !selected && <button type="button" className={primary} disabled={busy}
              onClick={() => select(name)}>Use for this experiment</button>}
            {selected && experiment && <Link className={`${button} inline-flex items-center`}
              to={`/run?${new URLSearchParams({ recipe: experiment.path })}#run`}>Open execution review</Link>}
            <button type="button" className={button} disabled={busy} onClick={() => check(name)}>Check executable</button>
            <button type="button" className={button} disabled={busy || Boolean(draft)} onClick={() => open(name)}>Edit</button>
          </div>
          {checked?.name === name && <p role="status" className={checked.status === "missing" ? "text-xs text-amber-400" : quiet}>
            {checked.message}
          </p>}
        </article>;
      })}
      {active.startsWith("hardware:") && <button type="button" className={button} disabled={busy} onClick={() => select()}>Switch to simulator</button>}
      {draft && <form aria-label="Hardware adapter settings" className="space-y-3 border-t border-[var(--border)] pt-3" onSubmit={save}>
        <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
          <label className={`grid gap-1 ${quiet}`}>Adapter name
            <input required readOnly={Boolean(editing)} className={`${field} font-mono`} value={draft.name}
              pattern="[A-Za-z][A-Za-z0-9_-]{0,63}" onChange={event => change("name", event.target.value)} />
          </label>
          <label className={`grid gap-1 ${quiet}`}>Executable
            <input required className={`${field} font-mono`} value={draft.executable} placeholder="/path/to/adapter or python"
              onChange={event => change("executable", event.target.value)} />
          </label>
          <section className="min-w-0 space-y-2 sm:col-span-2" aria-label="Command arguments">
            <div className="flex flex-wrap gap-2">
              <button className={button} type="button" onClick={() => change("executable", profile?.python ?? "")}>Use workspace Python</button>
              <button className={button} type="button" onClick={() => change("args", [...draft.args, ""])}>+ Argument</button>
            </div>
            {draft.args.map((value, index) => <div key={index} className="flex gap-2">
              <input aria-label={`Argument ${index + 1}`} className={`${field} font-mono`} value={value}
                onChange={event => change("args", draft.args.map((argument, position) => position === index ? event.target.value : argument))} />
              <button aria-label={`Remove argument ${index + 1}`} type="button" className={button}
                onClick={() => change("args", draft.args.filter((_argument, position) => index !== position))}>Remove</button>
            </div>)}
            <p className={quiet}>Each field is one argument. For a Python module, enter <code>-m</code> and the module name in separate fields.</p>
          </section>
          <label className={`grid gap-1 ${quiet}`}>Allowed targets (one per line)
            <textarea rows={2} required className={`${field} py-1 font-mono`} value={draft.targets}
              onChange={event => change("targets", event.target.value)} />
          </label>
          <label className={`grid gap-1 ${quiet}`}>Additional workspace files (one per line)
            <textarea rows={2} className={`${field} py-1 font-mono`} value={draft.dependencies}
              onChange={event => change("dependencies", event.target.value)} />
          </label>
          {([{ key: "points", label: "Maximum points", max: 10_000, required: true },
            { key: "shots", label: "Maximum shots per point", max: 1_000_000, required: true },
            { key: "total", label: "Maximum total shots", max: Number(draft.points) * Number(draft.shots) },
            { key: "timeout", label: "Timeout (seconds)", max: 3600 }] as const).map(({ key, label, max, ...constraint }) =>
            <label key={key} className={`grid gap-1 ${quiet}`}>{label}
              <input type="number" min={1} max={max || undefined} step={1} required={"required" in constraint}
                className={field} value={draft[key]} onChange={event => change(key, event.target.value)} />
            </label>)}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" className={primary}>Save adapter</button>
            <button type="button" className={button} onClick={() => setDraft(undefined)}>Cancel</button>
          </div>
        </fieldset>
      </form>}
      {notice && <p role="status" className="text-xs text-[var(--accent)]">{notice}</p>}
      {error && <p role="alert" className="break-words text-xs text-rose-400">{error}</p>}
    </div>
  </Panel>;
}
