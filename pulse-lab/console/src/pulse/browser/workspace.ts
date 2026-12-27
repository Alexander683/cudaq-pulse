import type { AxisValue, Recipe, SweepAxis, SweepRun } from "../../components/sweeps/sweepData";
import { PulseRpcError, workspaceId } from "../rpc";
import { runEngine, type EnginePoint, type EngineRequest } from "./engine";
import { BrowserStore } from "./storage";
import { analyzePoints } from "./analysis";
import { decodeShare, portableExperiment } from "./portable";

const catalog = [
  { id: "transmon-rabi", name: "Transmons", root: "browser/transmons", starter: "transmons",
    description: "Drive a transmon and inspect the Rabi response.", experiment: "Rabi pulse · Pulse MLIR",
    files: ["experiments/browser-rabi.lab.json", "routines/rabi.mlir", "devices/transmon-system.json",
      "experiments/browser-chevron.lab.json", "routines/chevron.mlir", "devices/chevron-target.json",
      "experiments/browser-reset.lab.json", "routines/active-reset.mlir"], directory: "" },
  { id: "neutral-atoms", name: "Neutral Atoms", root: "browser/neutral-atoms", starter: "neutral-atoms",
    description: "Inspect a Rydberg laser pulse and its site.", experiment: "Rydberg Rabi pulse · Pulse MLIR",
    files: ["experiments/starter.lab.json", "routines/pulse.mlir", "devices/system.json"], directory: "neutral-atoms/" },
  { id: "cat-qubits", name: "Cat Qubits", root: "browser/cat-qubits", starter: "cat-qubits",
    description: "Drive a storage mode and inspect its simulated population.", experiment: "Storage-mode displacement · Pulse MLIR",
    files: ["experiments/starter.lab.json", "routines/pulse.mlir", "devices/system.json",
      "experiments/storage-checkpoints.lab.json", "routines/storage-checkpoints.mlir"], directory: "cat-qubits/" },
];
const current = catalog.find(project => project.id === workspaceId) ?? catalog[0];
const workspace = { id: current.id, name: current.name, root: current.root, starter: current.starter };
const store = new BrowserStore(current === catalog[0] ? undefined : current.id);
const active = new Map<string, AbortController>();
const bytes = (text: string) => new TextEncoder().encode(text);

interface SourceFile {
  path: string;
  text: string;
  revision: string;
}

interface BrowserPoint extends EnginePoint {
  index: number;
  display_point: Record<string, AxisValue>;
}

interface BrowserRun {
  status: BrowserStatus;
  input_revision: string;
  source: SourceFile;
  recipe: SourceFile;
  engine: EngineRequest;
  displayed: Array<Record<string, AxisValue>>;
  results: BrowserPoint[];
}

type BrowserStatus = SweepRun & { point_index?: number; editor_draft?: boolean };
interface BrowserCalibration {
  id: string; parameter: string; target: string; backend: string; status: "proposed" | "promoted";
  created_at: number; promoted_at?: number; run_id: string; recipe_revision: string; base_revision?: string;
  analysis: ReturnType<typeof analyzePoints>;
}

function fail(message: string, code = "invalid_request"): never {
  throw new PulseRpcError(message, code);
}

function projectPath(path: unknown): string {
  if (typeof path !== "string" || path.includes("\\") || path.includes("\0") ||
      path.split("/").some(part => !part || part.startsWith("."))) fail("Choose a project-relative file path.");
  return path;
}

async function revision(text: string) {
  const hash = await crypto.subtle.digest("SHA-256", bytes(text));
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
}

async function file(path: string, text: string): Promise<SourceFile> {
  if (bytes(text).byteLength > 2 * 1024 * 1024) fail("Workspace files can contain at most 2 MiB.", "too_large");
  return { path, text, revision: await revision(text) };
}

let seeded: Promise<string | undefined> | undefined;

function seed() {
  seeded ??= (async () => {
    const root = new URL(import.meta.env.BASE_URL, location.href);
    const prepared = await Promise.all(current.files.map(async path => {
      const response = await fetch(new URL("starter/" + current.directory + path, root));
      if (!response.ok) fail(`The public lab is missing ${path}.`, "starter_unavailable");
      return file(path, await response.text());
    }));
    await Promise.all(prepared.map(input => store.update<SourceFile>("file/" + input.path, saved => saved ?? input)));
    const query = location.hash.split("?")[1];
    const share = new URLSearchParams(query).get("share");
    return share ? await importBundle(decodeShare(share)) : undefined;
  })();
  return seeded;
}

async function read(path: unknown): Promise<SourceFile> {
  const name = projectPath(path);
  return await store.get<SourceFile>("file/" + name) ?? fail(`Workspace file unavailable: ${name}.`, "not_found");
}

async function write(path: unknown, text: unknown, expected: unknown) {
  const name = projectPath(path);
  if (typeof text !== "string") fail("Workspace file content must be text.");
  const next = await file(name, text);
  return store.update<SourceFile>("file/" + name, saved => {
    if ((saved?.revision ?? null) !== (expected ?? null)) fail(`${name} changed. Reload the saved file before applying your edit.`, "conflict");
    return next;
  });
}

async function importBundle(payload: string) {
  const portable = portableExperiment(JSON.parse(payload));
  const hash = (await revision(payload)).slice(0, 16);
  const sourcePath = `routines/shared-${hash}.mlir`;
  const targetPath = `devices/shared-${hash}.json`;
  const recipePath = `experiments/shared-${hash}.lab.json`;
  const options = { ...portable.recipe.routine.options };
  delete options.system_file;
  delete options.target_json;
  if (portable.target !== undefined) options.target_profile = targetPath;
  else delete options.target_profile;
  const recipe = { ...portable.recipe, routine: { ...portable.recipe.routine, source: sourcePath, options } };
  const source = await file(sourcePath, portable.source);
  const target = portable.target === undefined ? undefined : await file(targetPath, portable.target);
  for (const input of [source, target]) {
    if (input) await store.update<SourceFile>("file/" + input.path, current => current ?? input);
  }
  await plan(recipe);
  const saved = await file(recipePath, JSON.stringify(recipe, null, 2) + "\n");
  await store.update<SourceFile>("file/" + recipePath, current => current ?? saved);
  return recipePath;
}

function recipeFrom(saved: SourceFile): Recipe {
  try { return JSON.parse(saved.text) as Recipe; }
  catch { return fail(`${saved.path} must contain a JSON experiment.`); }
}

const scales: Record<string, number> = {
  Hz: 1, kHz: 1e3, MHz: 1e6, GHz: 1e9,
  ns: 1, us: 1e3, "µs": 1e3, ms: 1e6, s: 1e9,
};

function axisSamples(axis: SweepAxis): AxisValue[] {
  if (axis.spacing === "values") {
    if (!axis.values?.length || axis.values.length > 10_000 || new Set(axis.values).size !== axis.values.length) {
      fail(`Choose distinct values for ${axis.name}.`);
    }
    return axis.values;
  }
  const { start, stop, count } = axis;
  if (typeof start !== "number" || typeof stop !== "number" || !Number.isFinite(start) || !Number.isFinite(stop) ||
      count === undefined || !Number.isInteger(count) || count < 1 || count > 10_000 ||
      (count === 1 ? start !== stop : start === stop)) fail(`Enter valid sweep bounds for ${axis.name}.`);
  if (axis.spacing === "log" && (start <= 0 || stop <= 0)) fail(`Choose positive log bounds for ${axis.name}.`);
  return Array.from({ length: count }, (_, index) => {
    if (index === 0) return start;
    if (index === count - 1) return stop;
    const fraction = index / (count - 1);
    return axis.spacing === "log" ? Math.exp(Math.log(start) * (1 - fraction) + Math.log(stop) * fraction)
      : start * (1 - fraction) + stop * fraction;
  });
}

async function plan(recipe: Recipe) {
  if (!recipe?.name?.trim() || !recipe.target?.trim() || !recipe.routine?.entry?.trim() ||
      !Array.isArray(recipe.axes) || recipe.axes.length > 12) fail("Give the experiment a name, target and routine.");
  if (recipe.routine.kind !== "mlir" || (recipe.backend && recipe.backend !== "simulator")) {
    fail("The browser runtime runs Pulse MLIR on the CPU simulator. Select another runtime for a host routine or hardware.", "unsupported_adapter");
  }
  const source = await read(recipe.routine.source);
  const options = recipe.routine.options ?? {};
  const names = new Set(Object.keys(recipe.parameters ?? {}));
  let displayed: Array<Record<string, AxisValue>> = [{}];
  const axes = recipe.axes.map(axis => {
    if (!axis.name?.trim() || names.has(axis.name)) fail("Experiment parameter names must be distinct.");
    names.add(axis.name);
    const samples = axisSamples(axis);
    if (displayed.length * samples.length > 10_000) fail("The browser allows up to 10,000 points per run.");
    displayed = displayed.flatMap(point => samples.map(value => ({ ...point, [axis.name]: value })));
    return { ...axis, samples };
  });
  const points = displayed.map(point => ({
    ...recipe.parameters,
    ...Object.fromEntries(axes.map(axis => {
      const value = point[axis.name];
      if (typeof value !== "number" || !Number.isFinite(value)) fail("Pulse MLIR parameters must be numeric.");
      const scale = axis.unit ? scales[axis.unit] : 1;
      if (!scale || !Number.isFinite(value * scale)) fail(`Unsupported units for ${axis.name}.`);
      return [axis.name, value * scale];
    })),
  }));
  if (options.concrete && points.some(point => Object.keys(point).length)) fail("A concrete Pulse MLIR program has no parameters to bind.");
  const shots = recipe.shots ?? 1;
  if (shots !== 1) fail("This browser runtime supports exact simulation with one shot per point.");
  return {
    source, axes, displayed, points, options,
    execution: { mode: "simulator", backend: "simulator", target: recipe.target, shots,
      point_count: points.length, total_shots: points.length },
  };
}

const artifactIndex = (point?: BrowserPoint) => Object.fromEntries(Object.entries(point?.artifacts ?? {}).map(([name, text]) =>
  [name, { path: name, size: bytes(text).byteLength }]));

function publicPoint(point: BrowserPoint) {
  return { ...point, metrics: point.metrics ?? {}, artifacts: artifactIndex(point) };
}

function publicRun(run: BrowserRun, summary = false) {
  const first = run.results[0];
  return { ...run.status, input_revision: run.input_revision,
    files: { [run.source.path]: { revision: run.source.revision }, [run.recipe.path]: { revision: run.recipe.revision } },
    ...(!summary && { schedule: first?.schedule, artifacts: artifactIndex(first),
      results: run.results.map(({ index, display_point, point, metrics }) => ({ index, display_point, point, metrics })) }) };
}

function currentCalibration(records: BrowserCalibration[], target: string, parameter: string) {
  return records.find(entry => entry.target === target && entry.parameter === parameter && entry.status === "promoted");
}

function coordinate(point: BrowserPoint) {
  return JSON.stringify(Object.entries(point.display_point).sort(([left], [right]) => left.localeCompare(right)));
}

async function getRun(id: unknown) {
  if (typeof id !== "string") fail("Choose a recorded run.");
  return await store.get<BrowserRun>("job/" + id) ?? fail("Run unavailable in this browser.", "not_found");
}

async function start(input: Omit<BrowserRun, "status" | "results">, status: Omit<BrowserStatus, "id" | "status" | "completed_points">) {
  const id = crypto.randomUUID();
  const engine = { ...input.engine, target: input.engine.target ?? status.recipe.target };
  const job: BrowserRun = { ...input, engine, status: { ...status, id, status: "running", completed_points: 0 }, results: [] };
  const key = "job/" + id;
  await store.update<BrowserRun>(key, () => job);
  const controller = new AbortController();
  active.set(id, controller);
  void finish();
  return publicRun(job);

  async function finish() {
    try {
      const resolved = await runEngine(engine, controller.signal, completed => {
        void store.update<BrowserRun>(key, existing => existing?.status.status === "running"
          ? { ...existing, status: { ...existing.status, completed_points: completed } } : existing ?? job)
          .catch(() => undefined);
      });
      if (resolved.length !== input.displayed.length) fail("The runtime returned an incomplete sweep.", "runtime_protocol");
      const results = resolved.map((point, index) => ({
        ...point, point: input.engine.points[index], index: status.action === "compile" ? status.point_index ?? 0 : index,
        display_point: input.displayed[index], artifacts: {
          ...(input.engine.options.concrete ? { scheduled_mlir: input.source.text } : {}),
          ...(point.schedule ? { schedule: JSON.stringify(point.schedule, null, 2) } : {}), ...point.artifacts,
        },
      }));
      await store.update<BrowserRun>(key, existing => existing?.status.status === "running"
        ? { ...existing, results, status: { ...existing.status, status: "succeeded", completed_points: results.length } }
        : existing ?? job);
    } catch (reason) {
      await store.update<BrowserRun>(key, existing => existing?.status.status === "running"
        ? { ...existing, status: { ...existing.status, status: "failed", error: reason instanceof Error ? reason.message : String(reason) } }
        : existing ?? job).catch(() => undefined);
    } finally {
      active.delete(id);
    }
  }
}

async function submit(params: Record<string, unknown>, draft = false) {
  const saved = await read(params.path);
  if (params.revision !== undefined && params.revision !== saved.revision) fail("The experiment changed.", "conflict");
  const recipe = recipeFrom(saved);
  const validated = await plan(recipe);
  let source = validated.source;
  if (draft) {
    if (params.source !== source.path || params.source_revision !== source.revision || typeof params.text !== "string") {
      fail("The source changed. Reload it before compiling the draft.", "conflict");
    }
    source = await file(source.path, params.text);
  }
  const action = draft || params.action === "compile" ? "compile" : "run";
  const index = action === "compile" ? Number(params.point_index ?? 0) : undefined;
  if (index !== undefined && (!Number.isInteger(index) || index < 0 || index >= validated.points.length)) fail("Choose a valid experiment point.");
  const points = index === undefined ? validated.points : [validated.points[index]];
  const displayed = index === undefined ? validated.displayed : [validated.displayed[index]];
  return start({
    source, recipe: saved, input_revision: await revision(saved.revision + source.revision), displayed,
    engine: { action, source: source.text, entry: recipe.routine.entry, options: validated.options, points },
  }, {
    recipe, recipe_path: saved.path, recipe_revision: saved.revision, action,
    point_index: index, editor_draft: draft, created_at: new Date().toISOString(), execution: validated.execution,
    point_count: points.length, axes: validated.axes,
  });
}

export async function browserRpc(method: string, params: Record<string, unknown>): Promise<unknown> {
  const shared = await seed();
  switch (method) {
    case "list_workspaces": return { default: workspace.id,
      workspaces: catalog.map(({ id, name, root, starter }) => ({ id, name, root, starter })) };
    case "list_starters": return catalog.map(({ id, name, description, experiment }) =>
      ({ id, name, description, experiment, simulated: true, opened: id === workspace.id }));
    case "open_starter": return catalog.find(project => project.id === params.id) ?? fail("Choose a bundled QPU workspace.");
    case "workspace": return { ...workspace, default_recipe: shared ?? current.files[0], environment: {}, hardware_backends: {} };
    case "export_browser_experiment": {
      const saved = await read(params.path);
      const recipe = recipeFrom(saved);
      const validated = await plan(recipe);
      const profile = validated.options.target_profile;
      const target = typeof profile === "string" ? (await read(profile)).text : undefined;
      return { format: "cudaq-pulse.lab.experiment/1", recipe, source: validated.source.text, target };
    }
    case "import_browser_experiment": {
      if (typeof params.payload !== "string" || params.payload.length > 5 * 1024 * 1024) fail("Choose a Pulse Lab bundle under 5 MiB.");
      return { path: await importBundle(params.payload) };
    }
    case "list_files": return (await store.list<SourceFile>("file/")).map(({ path, text }) => ({ path, size: bytes(text).byteLength }));
    case "read_file": return read(params.path);
    case "write_file": return write(params.path, params.text, params.revision);
    case "create_file": return write(params.path, params.text, null);
    case "list_recipes": return (await store.list<SourceFile>("file/")).filter(saved => saved.path.endsWith(".lab.json")).flatMap(saved => {
      try { const recipe = recipeFrom(saved); return [{ path: saved.path, name: recipe.name, ...recipe.routine }]; }
      catch { return []; }
    });
    case "read_recipe": {
      const saved = await read(params.path);
      return { ...saved, recipe: recipeFrom(saved) };
    }
    case "create_recipe":
    case "write_recipe": {
      const recipe = params.recipe as Recipe;
      await plan(recipe);
      const path = projectPath(params.path);
      if (!path.endsWith(".lab.json")) fail("Experiment paths use the .lab.json extension.");
      const saved = await write(path, JSON.stringify(recipe, null, 2) + "\n", method === "create_recipe" ? null : params.revision);
      return { ...saved, recipe };
    }
    case "validate": {
      const recipe = params.recipe as Recipe ?? recipeFrom(await read(params.path));
      const validated = await plan(recipe);
      return { recipe, execution: validated.execution, point_count: validated.points.length };
    }
    case "toolchain_readiness": return { adapter: "mlir", status: "ready", checks: [] };
    case "submit": return submit(params);
    case "compile_source": return submit(params, true);
    case "list_runs": return (await store.list<BrowserRun>("job/"))
      .sort((a, b) => (b.status.created_at ?? "").localeCompare(a.status.created_at ?? "")).map(run => publicRun(run, true));
    case "get_run": return publicRun(await getRun(params.id));
    case "get_point": {
      const run = await getRun(params.id);
      const point = run.results.find(point => point.index === params.index);
      return point ? publicPoint(point) : fail("Requested point is unavailable.", "not_found");
    }
    case "read_snapshot_file": {
      const run = await getRun(params.id);
      return [run.source, run.recipe].find(input => input.path === params.path) ?? fail("Captured file unavailable.", "not_found");
    }
    case "read_artifact": {
      const run = await getRun(params.id);
      const point = params.index === undefined ? run.results[0] : run.results.find(point => point.index === params.index);
      const name = String(params.name);
      const text = point?.artifacts?.[name] ?? fail("Artifact unavailable for this point.", "not_found");
      const query = new URLSearchParams({ id: run.status.id, name });
      if (params.index !== undefined) query.set("index", String(params.index));
      return { name, text, encoding: "utf-8", size: bytes(text).byteLength, downloadUrl: "/artifact?" + query };
    }
    case "cancel_run": {
      const run = await getRun(params.id);
      const updated = await store.update<BrowserRun>("job/" + run.status.id, current => current?.status.status === "running"
        ? { ...current, status: { ...current.status, status: "cancelled" } } : current ?? run);
      active.get(run.status.id)?.abort();
      return publicRun(updated);
    }
    case "reproduce_run": {
      const previous = await getRun(params.id);
      if (previous.status.status !== "succeeded" || previous.status.action !== "run" || params.input_revision !== previous.input_revision) {
        fail("Choose a completed simulation with its captured input revision.");
      }
      const { status, results: _results, ...input } = previous;
      return start(input, { ...status, created_at: new Date().toISOString(), reproduced_from: status.id });
    }
    case "analyze_run": {
      const run = await getRun(params.id);
      if (run.status.status !== "succeeded") fail("Select a completed run to analyze.");
      return analyzePoints(run.results, run.status.axes ?? [], params);
    }
    case "propose_calibration": {
      const run = await getRun(params.id);
      const parameter = params.parameter;
      if (run.status.status !== "succeeded") fail("Select a completed run to analyze.");
      if (typeof parameter !== "string" || !/^[A-Za-z][\w.-]{0,79}$/.test(parameter)) fail("Enter a calibration parameter name.");
      const analysis = analyzePoints(run.results, run.status.axes ?? [], params);
      if (typeof analysis.value !== "number" || !Number.isFinite(analysis.value)) fail("Choose a numeric sweep coordinate for calibration.");
      const proposed: BrowserCalibration = {
        id: crypto.randomUUID().replace(/-/g, ""), parameter, target: run.status.recipe.target, backend: "simulator",
        status: "proposed", created_at: Date.now() / 1000, run_id: run.status.id, recipe_revision: run.recipe.revision, analysis,
      };
      const records = await store.update<BrowserCalibration[]>("calibrations", (existing = []) => [{
        ...proposed, base_revision: currentCalibration(existing, proposed.target, proposed.parameter)?.id,
      }, ...existing]);
      return records[0];
    }
    case "promote_calibration": {
      const records = await store.update<BrowserCalibration[]>("calibrations", (existing = []) => {
        const entry = existing.find(record => record.id === params.id);
        if (!entry || entry.status !== "proposed") fail("Choose a saved calibration proposal.");
        if (currentCalibration(existing, entry.target, entry.parameter)?.id !== entry.base_revision) {
          fail("This calibration changed after the proposal. Prepare a fresh proposal.", "conflict");
        }
        return [{ ...entry, status: "promoted", promoted_at: Date.now() / 1000 }, ...existing.filter(record => record !== entry)];
      });
      return records[0];
    }
    case "compare_runs": {
      const [first, second] = await Promise.all([getRun(params.first), getRun(params.second)]);
      const paired = new Map(second.results.map(point => [coordinate(point), point]));
      const points = first.results.flatMap(point => {
        const other = paired.get(coordinate(point));
        if (!other) return [];
        const delta = Object.fromEntries(Object.entries(point.metrics ?? {}).flatMap(([name, value]) => {
          const rhs = other.metrics?.[name];
          return typeof value === "number" && typeof rhs === "number" ? [[name, rhs - value]] : [];
        }));
        return [{ index: point.index, point: point.display_point, delta }];
      });
      return { matched_points: points.length, points };
    }
    case "list_calibrations": return await store.get<BrowserCalibration[]>("calibrations") ?? [];
    case "list_visuals": return [];
    case "agent_tools": return { protocol: "Browser", capabilities: [] };
    default: return fail("This operation needs the Pulse Lab host runtime.", "unsupported_browser_operation");
  }
}
