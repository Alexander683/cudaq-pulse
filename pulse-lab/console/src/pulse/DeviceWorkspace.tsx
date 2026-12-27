import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import WorkspaceHardwareTab from "../components/topology/WorkspaceHardwareTab";
import type { RecipeFile, RecipeSummary, SweepRun } from "../components/sweeps/sweepData";
import { useExperimentStore } from "../stores/experimentStore";
import { rpc } from "./rpc";
import { browserRuntime } from "./runtimeMode";
import BrowserDeviceSetup from "./BrowserDeviceSetup";
import type { Workspace } from "./Workspace";

export default function DeviceWorkspace({ workspace, recipeRevision, refreshWorkspace }: {
  workspace: Workspace; recipeRevision?: number; refreshWorkspace: () => void;
}) {
  const [query, setQuery] = useSearchParams();
  const requested = query.get("recipe");
  const requestedRun = query.get("run");
  const setWorkspaceRecipe = useExperimentStore(state => state.setWorkspaceRecipe);
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [selection, setSelection] = useState<{ experiment: RecipeFile | null; run: SweepRun | null }>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const experiment = selection?.experiment;
  const path = experiment?.path;
  const routine = experiment?.recipe.routine;
  const browserDeviceEditable = routine?.kind === "mlir" || (routine?.kind === "visual" && routine.options?.language === "mlir");
  const reload = () => setVersion(current => current + 1);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    async function load() {
      const [listed, history] = await Promise.all([rpc<RecipeSummary[]>("list_recipes"), rpc<SweepRun[]>("list_runs")]);
      const explicitRun = requestedRun ? history.find(run => run.id === requestedRun) : undefined;
      const defaultPath = [workspace.default_recipe, listed[0]?.path].find(item => listed.some(recipe => recipe.path === item));
      const candidate = requested ?? explicitRun?.recipe_path ?? defaultPath;
      const selected = listed.find(recipe => recipe.path === candidate);
      const recent = selected && (explicitRun?.recipe_path === selected.path ? explicitRun
        : history.find(run => run.recipe_path === selected.path && run.status === "succeeded"));
      const [experiment, run] = await Promise.all([
        selected ? rpc<RecipeFile>("read_recipe", { path: selected.path }) : null,
        recent ? rpc<SweepRun>("get_run", { id: recent.id }) : null,
      ]);
      if (!current) return;
      setRecipes(listed);
      setSelection({ experiment, run });
      if (experiment) setWorkspaceRecipe(experiment.path);
      if (candidate && !selected) setError(`Experiment unavailable: ${candidate}.`);
      else if (requestedRun && (!explicitRun || explicitRun.recipe_path !== selected?.path)) setError("The requested run belongs to another experiment or workspace.");
    }
    void load().catch(reason => {
      if (current) {
        setSelection(undefined);
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [requested, requestedRun, workspace.root, workspace.default_recipe, recipeRevision, version, setWorkspaceRecipe]);

  return <div className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <h1 className="text-lg font-black tracking-tight">Device</h1>
      {path && <Link className="rounded border border-[var(--border)] px-3 py-1.5 text-xs hover:border-[var(--accent)]"
        to={`/run?${new URLSearchParams({ recipe: path })}`}>Open in Run</Link>}
    </div>
    {!!recipes.length && <label className="grid max-w-md gap-1 text-xs text-[var(--muted)]">
      Experiment
      <select value={requested ?? path ?? ""} disabled={loading}
        className="min-w-0 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1.5 text-xs text-[var(--text)]"
        onChange={event => setQuery({ recipe: event.target.value })}>
        {(requested ?? path) && !recipes.some(item => item.path === (requested ?? path)) && <option value={requested ?? path}>Choose an experiment</option>}
        {recipes.map(recipe => <option key={recipe.path} value={recipe.path}>{recipe.name}</option>)}
      </select>
    </label>}
    {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
    {loading && <p role="status" className="text-xs text-[var(--muted)]">Loading device…</p>}
    <WorkspaceHardwareTab workspace={workspace} experiment={experiment ?? null} run={selection?.run ?? null}
      targetEditor={browserRuntime && browserDeviceEditable && experiment && experiment.path === (requested ?? path) &&
        <BrowserDeviceSetup key={experiment.path} experiment={experiment} onSaved={reload} />}
      onAttached={reload} onAdaptersChanged={refreshWorkspace} />
  </div>;
}
