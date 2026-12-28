// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import WorkspaceHardwareTab from "../components/topology/WorkspaceHardwareTab";
import type { RecipeFile, RecipeSummary, SweepRun } from "../components/sweeps/sweepData";
import { useExperimentStore } from "../stores/experimentStore";
import { rpc } from "./rpc";
import { browserRuntime } from "./runtimeMode";
import BrowserDeviceSetup from "./BrowserDeviceSetup";
import type { Workspace } from "./Workspace";

type ListedRecipe = RecipeSummary & { options?: Record<string, unknown>; backend?: string };

function canAttachRack(routine?: Pick<ListedRecipe, "kind" | "options">, backend = "simulator") {
  return backend === "simulator" && !routine?.options?.concrete &&
    (routine?.kind === "mlir" || (routine?.kind === "visual" &&
      routine.options?.language === "mlir" && routine.options?.place_qudits !== false));
}

export default function DeviceWorkspace({ workspace, recipeRevision, refreshWorkspace }: {
  workspace: Workspace; recipeRevision?: number; refreshWorkspace: () => void;
}) {
  const [query, setQuery] = useSearchParams();
  const requested = query.get("recipe");
  const requestedRun = query.get("run");
  const requestedPoint = query.get("point");
  const workingRecipe = query.get("working_recipe");
  const setWorkspaceRecipe = useExperimentStore(state => state.setWorkspaceRecipe);
  const [recipes, setRecipes] = useState<ListedRecipe[]>([]);
  const [selection, setSelection] = useState<{ key: string; experiment: RecipeFile | null; run: SweepRun | null }>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const selectionKey = JSON.stringify([requested, requestedRun, workspace.root, workspace.default_recipe, recipeRevision, version]);
  const current = selection?.key === selectionKey ? selection : undefined;
  const experiment = current?.experiment;
  const path = experiment?.path;
  const run = current?.run;
  const pinned = requestedRun && run?.id === requestedRun ? run : undefined;
  const pointIndex = requestedPoint && /^\d+$/.test(requestedPoint) ? Number(requestedPoint) : undefined;
  const point = pinned?.results?.find(item => item.index === pointIndex);
  const measurements = point && query.get("view") === "measurements";
  const runPath = workingRecipe && recipes.some(item => item.path === workingRecipe) ? workingRecipe : path;
  const runQuery = new URLSearchParams();
  if (runPath) runQuery.set("recipe", runPath);
  if (pinned) runQuery.set("run", pinned.id);
  if (point) runQuery.set("point", String(point.index));
  if (measurements) runQuery.set("view", "measurements");
  const anchor = measurements ? "#measurements" : pinned ? "#program" : "";
  const runLink = `/run?${runQuery}${anchor}`;
  const routine = experiment?.recipe.routine;
  const browserDeviceEditable = routine?.kind === "mlir" || (routine?.kind === "visual" && routine.options?.language === "mlir");
  const needsRackRecipe = browserRuntime && experiment && !canAttachRack(routine, experiment.recipe.backend);
  const alternatives = needsRackRecipe ? recipes.filter(recipe => recipe.path !== path && canAttachRack(recipe, recipe.backend)) : [];
  const relatedName = experiment?.recipe.name.replace(/ · Pulse MLIR$/, " · Pulse Builder");
  const alternate = alternatives.find(recipe => recipe.name === relatedName) ??
    alternatives.find(recipe => recipe.kind === "visual") ?? alternatives[0];
  const reload = () => setVersion(current => current + 1);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    async function load() {
      const [listed, history] = await Promise.all([rpc<ListedRecipe[]>("list_recipes"), rpc<SweepRun[]>("list_runs")]);
      const explicitRun = requestedRun ? history.find(run => run.id === requestedRun && run.execution?.mode !== "recorded") : undefined;
      const defaultPath = [workspace.default_recipe, listed[0]?.path].find(item => listed.some(recipe => recipe.path === item));
      const candidate = requested ?? explicitRun?.recipe_path ?? defaultPath;
      const selected = listed.find(recipe => recipe.path === candidate);
      const recent = explicitRun?.recipe_path === candidate ? explicitRun
        : !requestedRun && selected ? history.find(run => run.recipe_path === selected.path && run.status === "succeeded") : undefined;
      const [experiment, run] = await Promise.all([
        selected ? rpc<RecipeFile>("read_recipe", { path: selected.path }) : null,
        recent ? rpc<SweepRun>("get_run", { id: recent.id }) : null,
      ]);
      if (!current) return;
      setRecipes(listed);
      setSelection({ key: selectionKey, experiment, run });
      if (experiment) setWorkspaceRecipe(experiment.path);
      if (candidate && !selected) setError(`Experiment unavailable: ${candidate}. Choose another experiment.`);
      else if (requestedRun && (!explicitRun || explicitRun.recipe_path !== candidate)) setError("This run was recorded for another experiment or workspace. Open it from Run, or choose one of this experiment’s runs.");
    }
    void load().catch(reason => {
      if (current) {
        setSelection(undefined);
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [requested, requestedRun, workspace.default_recipe, selectionKey, setWorkspaceRecipe]);

  return <div className="min-w-0 space-y-4">
    <header className="pl-page-head">
      <div className="min-w-0">
        <h1 className="pl-page-head__title">Device</h1>
        <p className="pl-page-head__lede">Target profile, topology, control electronics and hardware adapters for the selected experiment.</p>
      </div>
      {(path || pinned) && <Link className="pl-button" to={runLink}>{pinned ? "Return to recorded run" : "Open in Run"}</Link>}
    </header>
    {!!recipes.length && <label className="grid max-w-md gap-1 text-xs text-[var(--pl-fg-muted)]">
      Experiment
      <select value={requested ?? path ?? ""} disabled={loading}
        className="min-w-0 rounded-[var(--pl-radius-md)] border border-[var(--pl-line)] bg-[var(--pl-surface-1)] px-2 py-1.5 text-xs text-[var(--pl-fg)]"
        onChange={event => setQuery({ recipe: event.target.value })}>
        {(requested ?? path) && !recipes.some(item => item.path === (requested ?? path)) && <option value={requested ?? path}>Choose an experiment</option>}
        {recipes.map(recipe => <option key={recipe.path} value={recipe.path}>{recipe.name}</option>)}
      </select>
    </label>}
    {needsRackRecipe && <p className="text-xs text-[var(--pl-fg-muted)]">
      Attaching a rack needs an experiment that still runs the scheduler.{" "}
      {alternate ? <Link className="font-semibold text-[var(--pl-accent-fg)] hover:underline"
        to={{ pathname: "/device", search: new URLSearchParams({ recipe: alternate.path }).toString(), hash: "control-composition" }}>
        Open {alternate.name}
      </Link> : <Link className="font-semibold text-[var(--pl-accent-fg)] hover:underline" to="/">Create a visual experiment in Compiler</Link>}
    </p>}
    {error && <p role="alert" className="text-xs text-[var(--pl-danger-fg)]">{error}</p>}
    {loading && <div role="status" className="grid gap-3">
      <span className="sr-only">Loading device…</span>
      {!current && <>
        {!recipes.length && <div aria-hidden="true" className="pl-skeleton h-8 w-full max-w-md" />}
        <div aria-hidden="true" className="pl-skeleton h-24" />
      </>}
    </div>}
    <WorkspaceHardwareTab workspace={workspace} experiment={experiment ?? null} run={run ?? null}
      targetEditor={browserRuntime && browserDeviceEditable && experiment && experiment.path === (requested ?? path) &&
        <BrowserDeviceSetup key={experiment.path} experiment={experiment} onSaved={reload} />}
      onAttached={reload} onAdaptersChanged={refreshWorkspace} />
  </div>;
}
