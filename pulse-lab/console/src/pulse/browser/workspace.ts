import type { AxisValue, Recipe, SweepAxis, SweepRun } from "../../components/sweeps/sweepData";
import { PulseRpcError, workspaceId } from "../rpc";
import { runEngine, type EnginePoint, type EngineRequest } from "./engine";
import { BrowserStore } from "./storage";
import { analyzePoints } from "./analysis";
import { decodeShare, portableExperiment } from "./portable";
import { parseTargetProfile, parseVisualChannels } from "../../components/topology/workspaceHardware";
import type { WorkspaceEntry } from "../Workspace";
import {
  browserVisualCatalog, emitGraph, encodeGraph, graphExtension, matchingVisualLink, parseGraph, sourceLinkPath,
  unifiedVisualDiff, visualLink, type VisualEmission, type VisualLink,
} from "./visualWorkspace";

const catalog = [
  { id: "transmon-rabi", name: "Transmons", root: "browser/transmons", starter: "transmons",
    description: "Drive a transmon and inspect the Rabi response.", experiment: "Rabi pulse · Pulse MLIR",
    files: ["experiments/browser-rabi.lab.json", "routines/rabi.mlir", "devices/transmon-system.json",
      "experiments/browser-chevron.lab.json", "routines/chevron.mlir", "devices/chevron-target.json",
      "experiments/browser-visual-chevron.lab.json", "routines/visual_chevron.pulse.json",
      "experiments/browser-reset.lab.json", "routines/active-reset.mlir",
      "experiments/browser-visual-reset.lab.json", "routines/visual_active_reset.pulse.json",
      "experiments/browser-classical-reset.lab.json", "routines/classical-reset.mlir",
      "experiments/browser-classical-wait.lab.json", "routines/classical-wait.mlir",
      "experiments/browser-visual-wait.lab.json", "routines/visual_adaptive_delay.pulse.json"], directory: "" },
  { id: "neutral-atoms", name: "Neutral Atoms", root: "browser/neutral-atoms", starter: "neutral-atoms",
    description: "Inspect a Rydberg laser pulse and its site.", experiment: "Rydberg Rabi pulse · Pulse MLIR",
    files: ["experiments/starter.lab.json", "routines/pulse.mlir", "devices/system.json"], directory: "neutral-atoms/" },
  { id: "cat-qubits", name: "Cat Qubits", root: "browser/cat-qubits", starter: "cat-qubits",
    description: "Drive a storage mode and inspect its simulated population.", experiment: "Storage-mode displacement · Pulse MLIR",
    files: ["experiments/starter.lab.json", "routines/pulse.mlir", "devices/system.json",
      "experiments/storage-checkpoints.lab.json", "routines/storage-checkpoints.mlir"], directory: "cat-qubits/" },
];
const starter = workspaceId === null ? catalog[0] : catalog.find(project => project.id === workspaceId);
const registry = new BrowserStore();
const store = starter === catalog[0] ? registry : new BrowserStore(workspaceId ?? undefined);
const active = new Map<string, AbortController>();
const bytes = (text: string) => new TextEncoder().encode(text);

interface SourceFile {
  path: string;
  text: string;
  revision: string;
}

interface UserWorkspace extends WorkspaceEntry {
  default_recipe?: string;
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
  profile?: SourceFile;
  graph?: SourceFile;
  sourceLink?: SourceFile;
  visual?: Pick<VisualLink, "path" | "revision" | "source"> & { link: string };
  engine: EngineRequest;
  displayed: Array<Record<string, AxisValue>>;
  results: BrowserPoint[];
}

type BrowserStatus = SweepRun & { point_index?: number; editor_draft?: boolean };
export interface BrowserDeviceProfile {
  path: string;
  name?: string;
  format: string;
  carriers: number[];
}

interface BrowserDeviceMode {
  carrier: number;
  levels: number;
  driveScale?: number;
}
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
    const prepared = await Promise.all((starter?.files ?? []).map(async path => {
      const response = await fetch(new URL("starter/" + starter?.directory + path, root));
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

function visualPath(value: unknown) {
  const path = projectPath(value);
  if (!path.endsWith(graphExtension)) fail("Visual programs use the .pulse.json extension.", "visual_path");
  return path;
}

async function verifyGeneratedSource(params: Record<string, unknown>) {
  const graph = await read(visualPath(params.path));
  const graphConflict = () => fail("The visual program changed. Reload it before generating source.", "conflict");
  if (graph.revision !== params.revision) graphConflict();
  const context = await visualContext(graph.path, params.recipe_path);
  const emitted = emitProfileGraph(params.language, parseGraph(graph.text), context.options, context.profile);
  const path = projectPath(params.source || emitted.suggested_path);
  if (!path.endsWith(".mlir")) fail("Generated Pulse MLIR source requires a .mlir path.", "visual_source_path");
  const [current, link] = await Promise.all([
    store.get<SourceFile>("file/" + path), store.get<SourceFile>("file/" + sourceLinkPath(path)),
  ]);
  const linked = current && link ? matchingVisualLink(link.text, current) : undefined;
  const review = { ...emitted, path, visual_path: graph.path, visual_revision: graph.revision,
    current_revision: current?.revision ?? null, linked: linked?.path === graph.path,
    target_revision: context.revision,
    diff: unifiedVisualDiff(path, current?.text ?? "", emitted.text) };
  return { graph, graphConflict, context, review };
}

async function materializeVisual(params: Record<string, unknown>) {
  const { graph, graphConflict, context, review } = await verifyGeneratedSource(params);
  const sourceConflict = () => fail("The source exists or changed. Review the source diff before replacing it.", "conflict");
  const targetConflict = () => fail("The experiment or its profile changed. Review the generated source again.", "conflict");
  if ((params.source_revision ?? null) !== review.current_revision) sourceConflict();
  if (review.target_revision !== (params.target_revision ?? null)) targetConflict();
  const source = await file(review.path, review.text);
  const map = await file(sourceLinkPath(source.path), JSON.stringify(visualLink(review, graph, source), null, 2) + "\n");
  await store.writeFiles([
    { path: graph.path, revision: graph.revision, conflict: graphConflict },
    { path: source.path, revision: review.current_revision, conflict: sourceConflict },
    ...context.files.map(input => ({ path: input.path, revision: input.revision, conflict: targetConflict })),
  ], [source, map]);
  return { ...review, ...source, linked: true };
}

function deviceProfile(saved: Pick<SourceFile, "path" | "text">): BrowserDeviceProfile | undefined {
  if (!saved.path.toLowerCase().endsWith(".json")) return;
  try {
    const target = parseTargetProfile(JSON.parse(saved.text));
    if (!target) return;
    return { path: saved.path, name: target.name, format: target.format,
      carriers: (target.carriers ?? []).map(item => item.id).filter(id => typeof id === "number") };
  } catch { return undefined; }
}

function emitProfileGraph(language: unknown, program: unknown, settings: Record<string, unknown>, profile?: SourceFile) {
  const document = profile && JSON.parse(profile.text) as Record<string, unknown>;
  const target = document && parseTargetProfile(document);
  const options = { ...settings };
  if (target) {
    const carriers = parseVisualChannels(program).flatMap(channel => channel.carriers ?? [])
      .filter((id): id is number => typeof id === "number" && id <= 1_000_000);
    const span = Math.max(-1, ...carriers) + 1;
    const channels = new Map(target.carriers?.map(carrier => [carrier.id, carrier] as const));
    if (carriers.some(carrier => !channels.has(carrier))) fail("The selected device profile does not contain every graph carrier.");
    if (settings.drive_frequencies_hz === undefined) {
      options.drive_frequencies_hz = Array.from({ length: span }, (_, id) => channels.get(id)?.frequencyHz ?? 0);
    }
    if (settings.readout_frequencies_hz === undefined) {
      options.readout_frequencies_hz = Array.from({ length: span }, (_, id) => channels.get(id)?.readoutFrequencyHz ?? 0);
    }
  }
  const controlSystem = document?.control_system as { links?: unknown } | undefined;
  const emitted = emitGraph(language, program, { clock_ghz: target?.clockGHz,
    gate_calibrations: document?.gate_calibrations, line_tones: document?.line_tones,
    classical_links: controlSystem?.links, ...options });
  const resolved = { ...emitted.routine_options, ...options };
  if (emitted.routine_options.classical_handlers) {
    resolved.classical_handlers = { ...emitted.routine_options.classical_handlers as object,
      ...options.classical_handlers as object | undefined };
  }
  return { ...emitted, routine_options: resolved };
}

async function visualContext(graphPath: unknown, recipePath: unknown) {
  const saved = typeof recipePath === "string" ? await read(recipePath) : undefined;
  const routine = saved && recipeFrom(saved).routine;
  if (!saved || routine?.kind !== "visual" || routine.source !== graphPath) {
    return { options: {}, profile: undefined, files: [] as SourceFile[], revision: null };
  }
  const { language: _language, visual_observations: _observations, ...settings } = routine.options ?? {};
  const profile = typeof settings.target_profile === "string" ? await read(settings.target_profile) : undefined;
  if (profile && !deviceProfile(profile)) fail("Choose a saved CUDA-Q Pulse target profile for this graph.");
  const files = [saved, ...(profile ? [profile] : [])];
  return { options: settings, profile, files,
    revision: await revision(files.map(input => input.revision).join("")) };
}

function simulatorOptions(options: Record<string, unknown>, value: unknown) {
  if (!Array.isArray(value) || !value.length) fail("Choose at least one simulation carrier.");
  const modes = new Set<number>();
  const rows: BrowserDeviceMode[] = [];
  let dimension = 1;
  for (const mode of value) {
    const { carrier, levels, driveScale } = (mode ?? {}) as Partial<BrowserDeviceMode>;
    if (typeof carrier !== "number" || !Number.isSafeInteger(carrier) || carrier < 0 || modes.has(carrier)) {
      fail("Simulation carriers must be distinct nonnegative integers.");
    }
    if (carrier >= 1024 * 1024) fail("This carrier index exceeds the workspace file size limit for simulation settings.");
    if (typeof levels !== "number" || !Number.isSafeInteger(levels) || levels < 1 || !Number.isSafeInteger(dimension * levels) || dimension * levels > 81) {
      fail("Use positive integer level counts with a combined register dimension of at most 81.");
    }
    if (driveScale !== undefined && (typeof driveScale !== "number" || !Number.isFinite(driveScale))) fail("Drive scales must be finite numbers.");
    dimension *= levels;
    modes.add(carrier);
    rows.push({ carrier, levels, driveScale });
  }
  const hasScale = rows.some(row => row.driveScale !== undefined);
  if (hasScale && rows.some(row => row.driveScale === undefined)) fail("Enter a drive scale for each mode, or leave all drive scales blank to use the MLIR settings.");

  const levelCounts: number[] = Array.isArray(options.level_counts) ? [...options.level_counts] : [];
  const driveScales: number[] = Array.isArray(options.drive_scale_rad_per_ns) ? [...options.drive_scale_rad_per_ns] : [];
  for (const { carrier, levels, driveScale } of rows) {
    while (levelCounts.length <= carrier) levelCounts.push(1);
    levelCounts[carrier] = levels;
    if (driveScale !== undefined) {
      while (driveScales.length <= carrier) driveScales.push(1);
      driveScales[carrier] = driveScale;
    }
  }
  options.modes = [...modes];
  options.level_counts = levelCounts;
  if (hasScale) options.drive_scale_rad_per_ns = driveScales;
  else delete options.drive_scale_rad_per_ns;
}

async function configureDevice(params: Record<string, unknown>) {
  const saved = await read(params.path);
  if (params.revision !== saved.revision) fail("The experiment changed. Reload its device settings before saving.", "conflict");
  const recipe = recipeFrom(saved);
  const options = { ...recipe.routine.options };
  if (params.profile === null) delete options.target_profile;
  else if (params.profile !== undefined) {
    const profile = await read(params.profile);
    if (!deviceProfile(profile)) fail("Choose a saved CUDA-Q Pulse system or target profile.");
    options.target_profile = profile.path;
  }
  if (params.modes !== undefined) simulatorOptions(options, params.modes);
  const updated = { ...recipe, routine: { ...recipe.routine, options } };
  await plan(updated);
  return { ...await write(saved.path, JSON.stringify(updated, null, 2) + "\n", saved.revision), recipe: updated };
}

async function prepareBundle(payload: string) {
  const portable = portableExperiment(JSON.parse(payload));
  const hash = (await revision(payload)).slice(0, 16);
  const extension = portable.recipe.routine.kind === "visual" ? graphExtension : ".mlir";
  const sourcePath = `routines/shared-${hash}${extension}`;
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
  await plan(recipe, source, target);
  const saved = await file(recipePath, JSON.stringify(recipe, null, 2) + "\n");
  return { recipePath, files: target ? [source, target, saved] : [source, saved] };
}

async function importBundle(payload: string) {
  const prepared = await prepareBundle(payload);
  for (const input of prepared.files) await store.update<SourceFile>("file/" + input.path, current => current ?? input);
  return prepared.recipePath;
}

function checkedBundle(payload: unknown): string {
  if (typeof payload !== "string" || bytes(payload).byteLength > 5 * 1024 * 1024) fail("Choose a Pulse Lab bundle under 5 MiB.");
  return payload;
}

function requiredName(name: unknown): string {
  if (typeof name !== "string" || !name.trim()) fail("Enter a project name.");
  return name.trim();
}

function userWorkspaceKey(id: unknown): string {
  if (typeof id !== "string" || !/^project-[0-9a-f-]{36}$/.test(id)) fail("Choose a custom browser project.", "workspace_not_found");
  return "workspace/" + id;
}

async function prepareFolder(inputs: unknown) {
  if (!Array.isArray(inputs) || !inputs.length) fail("Choose a folder containing readable project files.");
  const files: SourceFile[] = [];
  const paths = new Set<string>();
  for (const input of inputs) {
    const expected = input as { path?: unknown; text?: unknown } | null;
    const path = projectPath(expected?.path);
    if (paths.has(path)) fail(`The folder contains the same project path twice: ${path}.`);
    if (typeof expected?.text !== "string") fail(`The file ${path} must be readable UTF-8 text.`);
    paths.add(path);
    files.push(await file(path, expected.text));
  }
  const recipes = files.filter(input => {
    if (!input.path.endsWith(".lab.json")) return false;
    try {
      const recipe = recipeFrom(input);
      return (recipe.routine?.kind === "mlir" || recipe.routine?.kind === "visual" && recipe.routine.options?.language === "mlir") &&
        paths.has(recipe.routine.source) &&
        (!recipe.backend || recipe.backend === "simulator");
    } catch { return false; }
  });
  const project = files.find(input => input.path === "pulse-lab.json");
  let requested: unknown;
  try { requested = project && JSON.parse(project.text)?.default_recipe; }
  catch { /* A project can still be opened to repair its configuration. */ }
  const recipePath = (recipes.find(input => input.path === requested) ?? recipes[0])?.path;
  return { files, recipePath };
}

async function createWorkspace(params: Record<string, unknown>) {
  const name = requiredName(params.name);
  const id = "project-" + crypto.randomUUID();
  const prepared = params.mode === "folder" ? await prepareFolder(params.files) :
    params.mode === "bundle" ? await prepareBundle(checkedBundle(params.payload)) :
    params.mode === "blank" ? { files: [], recipePath: undefined } : fail("Choose how to initialize the browser workspace.");
  const workspace = { id, name, root: `browser/projects/${id}`, default_recipe: prepared.recipePath };
  await registry.createWorkspace(workspace, prepared.files);
  return workspace;
}

function recipeFrom(saved: SourceFile): Recipe {
  try { return JSON.parse(saved.text) as Recipe; }
  catch { return fail(`${saved.path} must contain a JSON experiment.`); }
}

const scales: Record<string, number> = {
  Hz: 1, kHz: 1e3, MHz: 1e6, GHz: 1e9,
  ns: 1, us: 1e3, "µs": 1e3, ms: 1e6, s: 1e9,
  rad: 1, cycles: 1,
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

function samplingOptions(recipe: Recipe, options: Record<string, unknown>) {
  const nested = options.simulation;
  if (nested !== undefined && (!nested || typeof nested !== "object" || Array.isArray(nested))) fail("Choose a simulation settings object.");
  const simulation = nested as Record<string, unknown> | undefined;
  const nestedShots = simulation?.shots_count;
  const shots = recipe.shots ?? nestedShots ?? 1;
  if (typeof shots !== "number" || !Number.isSafeInteger(shots) || shots < 0 || shots > 1_000_000) {
    fail("Choose an integer from 0 to 1,000,000 shots per point.");
  }
  if (recipe.shots !== undefined && nestedShots !== undefined && nestedShots !== null && nestedShots !== recipe.shots) {
    fail("Experiment shots and simulation.shots_count must agree.");
  }
  const mode = simulation?.branches;
  if (mode !== undefined && mode !== "all" && mode !== "sampled") fail("Choose all or sampled readout branches.");
  if (mode === "sampled" && shots === 0) fail("Sampled branches require at least one shot per point.");
  const seed = options.seed ?? simulation?.seed ?? undefined;
  if (seed !== undefined && (typeof seed !== "number" || !Number.isSafeInteger(seed) || seed < 0)) {
    fail("The shot seed must be a nonnegative safe integer.");
  }
  return { shots, seed };
}

async function plan(recipe: Recipe, suppliedSource?: SourceFile, suppliedProfile?: SourceFile) {
  if (!recipe?.name?.trim() || !recipe.target?.trim() || !recipe.routine?.source?.trim() ||
      !Array.isArray(recipe.axes) || recipe.axes.length > 12) fail("Give the experiment a name, target and routine.");
  const graphRoutine = recipe.routine.kind === "visual";
  if ((!graphRoutine && recipe.routine.kind !== "mlir") || (recipe.backend && recipe.backend !== "simulator")) {
    fail("The browser runs visual programs and Pulse MLIR on the CPU simulator. Select a host runtime for other routines or hardware.", "unsupported_adapter");
  }
  if (!graphRoutine && !recipe.routine.entry?.trim()) fail("Choose a Pulse MLIR entry point.");
  const sourcePath = graphRoutine ? visualPath(recipe.routine.source) : recipe.routine.source;
  const source = suppliedSource ?? await read(sourcePath);
  let options = { ...recipe.routine.options };
  const profilePath = options.target_profile;
  const candidate = suppliedProfile ?? (typeof profilePath === "string" ? await store.get<SourceFile>("file/" + projectPath(profilePath)) : undefined);
  const profile = candidate && deviceProfile(candidate) ? candidate : undefined;
  let emitted: VisualEmission | undefined;
  let parameters = { ...recipe.parameters };
  if (graphRoutine) {
    if (options.concrete || options.place_qudits === false) fail("Visual Pulse MLIR requires compiler placement and scheduling.");
    const { language, visual_observations: _observations, ...settings } = options;
    if (typeof profilePath === "string" && !profile) fail("Choose a saved CUDA-Q Pulse target profile for this graph.");
    emitted = emitProfileGraph(language, parseGraph(source.text), settings, profile);
    if (settings.carriers !== undefined && JSON.stringify(settings.carriers) !== JSON.stringify(emitted.carriers)) {
      fail("The graph's physical channels determine its Pulse MLIR carrier bindings.");
    }
    options = emitted.routine_options;
    const bound = new Set([...Object.keys(parameters), ...recipe.axes.map(axis => axis.name)]);
    const used = new Set(emitted.parameters.map(parameter => parameter.name));
    const extra = [...bound].filter(name => !used.has(name));
    if (extra.length) fail("Bindings not used by this visual program: " + extra.join(", "));
    parameters = { ...Object.fromEntries(emitted.parameters.filter(parameter => !bound.has(parameter.name))
      .map(parameter => [parameter.name, parameter.default])), ...parameters };
  }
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
    ...parameters,
    ...Object.fromEntries(axes.map(axis => {
      const value = point[axis.name];
      if (typeof value !== "number" || !Number.isFinite(value)) fail("Pulse MLIR parameters must be numeric.");
      const scale = axis.unit ? scales[axis.unit] : 1;
      if (!scale || !Number.isFinite(value * scale)) fail(`Unsupported units for ${axis.name}.`);
      return [axis.name, value * scale];
    })),
  }));
  for (const parameter of emitted?.parameters ?? []) {
    if (points.some(point => {
      const value = point[parameter.name];
      return typeof value !== "number" || !Number.isFinite(value) || (parameter.type === "integer" && !Number.isSafeInteger(value));
    })) fail(`Visual parameter ${parameter.name} needs a ${parameter.type === "integer" ? "whole number" : "number"}.`);
  }
  if (options.concrete && points.some(point => Object.keys(point).length)) fail("A concrete Pulse MLIR program has no parameters to bind.");
  const { shots, seed } = samplingOptions(recipe, options);
  return {
    source, profile, emitted, axes, displayed, points, options, seed,
    execution: { mode: "simulator", backend: "simulator", target: recipe.target, shots,
      point_count: points.length, total_shots: points.length * shots },
  };
}

const artifactIndex = (point?: BrowserPoint) => Object.fromEntries(Object.entries(point?.artifacts ?? {}).map(([name, text]) =>
  [name, { path: name, size: bytes(text).byteLength }]));

function publicPoint(point: BrowserPoint) {
  return { ...point, metrics: point.metrics ?? {}, artifacts: artifactIndex(point) };
}

function publicRun(run: BrowserRun, summary = false) {
  const first = run.results[0];
  const files = [run.source, run.recipe, run.profile, run.graph, run.sourceLink].flatMap(input =>
    input ? [[input.path, { revision: input.revision, size: bytes(input.text).byteLength }]] : []);
  return { ...run.status, input_revision: run.input_revision,
    source_revision: (run.graph ?? run.source).revision, files: Object.fromEntries(files),
    ...(run.visual && { visual_source: run.visual }),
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
  const current = await read(recipe.routine?.source);
  let input = current;
  if (draft) {
    if (params.source !== current.path || params.source_revision !== current.revision || typeof params.text !== "string") {
      fail("The source changed. Reload it before compiling the draft.", "conflict");
    }
    input = await file(current.path, params.text);
  }
  const validated = await plan(recipe, input);
  const action = draft || params.action === "compile" ? "compile" : "run";
  const index = action === "compile" ? Number(params.point_index ?? 0) : undefined;
  if (index !== undefined && (!Number.isInteger(index) || index < 0 || index >= validated.points.length)) fail("Choose a valid experiment point.");
  const points = index === undefined ? validated.points : [validated.points[index]];
  const displayed = index === undefined ? validated.displayed : [validated.displayed[index]];
  const { profile, emitted } = validated;
  let source = input;
  let graph: SourceFile | undefined;
  let sourceLink: SourceFile | undefined;
  let origin: VisualLink | undefined;
  if (emitted) {
    graph = input;
    const key = (await revision(graph.path)).slice(0, 16);
    source = await file(`pulse-lab-generated/${key}/${emitted.entry}.mlir`, emitted.text);
    origin = visualLink(emitted, graph, source);
    sourceLink = await file(sourceLinkPath(source.path), JSON.stringify(origin, null, 2) + "\n");
  } else if (source.path.endsWith(".mlir")) {
    const possibleLink = await store.get<SourceFile>("file/" + sourceLinkPath(source.path));
    origin = possibleLink && matchingVisualLink(possibleLink.text, source);
    if (origin) sourceLink = possibleLink;
  }
  const visual = origin && sourceLink ? { path: origin.path, revision: origin.revision, source: origin.source, link: sourceLink.path } : undefined;
  const shots = validated.execution.shots;
  // Capture a generated seed with the run so an unseeded experiment can still be reproduced.
  const seed = action === "run" && shots > 0 ? validated.seed ?? crypto.getRandomValues(new Uint32Array(1))[0] : undefined;
  const options = seed === undefined ? validated.options : { ...validated.options, seed };
  return start({
    source, recipe: saved, profile, graph, sourceLink, visual,
    input_revision: await revision(saved.revision + source.revision + (profile?.revision ?? "") +
      (graph?.revision ?? "") + (sourceLink?.revision ?? "") + (seed ?? "")), displayed,
    engine: { action, source: source.text, entry: emitted?.entry ?? recipe.routine.entry, options, points, shots },
  }, {
    recipe, recipe_path: saved.path, recipe_revision: saved.revision, action,
    point_index: index, editor_draft: draft, created_at: new Date().toISOString(), execution: validated.execution,
    point_count: points.length, axes: validated.axes,
  });
}

export async function browserRpc(method: string, params: Record<string, unknown>): Promise<unknown> {
  switch (method) {
    case "list_workspaces": return { default: catalog[0].id,
      workspaces: [...catalog.map(({ id, name, root, starter }) => ({ id, name, root, starter })),
        ...(await registry.list<UserWorkspace>("workspace/"))] };
    case "list_starters": return catalog.map(({ id, name, description, experiment }) =>
      ({ id, name, description, experiment, simulated: true, opened: id === starter?.id }));
    case "open_starter": return catalog.find(project => project.id === params.id) ?? fail("Choose a bundled QPU workspace.");
    case "create_browser_workspace": return createWorkspace(params);
    case "rename_browser_workspace": return registry.update<UserWorkspace>(userWorkspaceKey(params.id), current => {
      if (!current) fail("This browser project was removed.", "workspace_not_found");
      return { ...current, name: requiredName(params.name) };
    });
    case "delete_browser_workspace": {
      userWorkspaceKey(params.id);
      const id = params.id as string;
      if (!await registry.removeWorkspace(id)) fail("This browser project was removed.", "workspace_not_found");
      if (id === workspaceId) active.forEach(controller => controller.abort());
      return { id };
    }
  }

  const workspace = starter ?? (workspaceId && await registry.get<UserWorkspace>(userWorkspaceKey(workspaceId)));
  if (!workspace) fail("This browser project is unavailable. Choose a workspace to continue.", "workspace_not_found");
  const shared = await seed();
  switch (method) {
    case "workspace": return { id: workspace.id, name: workspace.name, root: workspace.root,
      default_recipe: shared ?? ("files" in workspace ? workspace.files[0] : workspace.default_recipe), environment: {}, hardware_backends: {} };
    case "capabilities": return { api_version: 1, compiler_explorer: { source_drafts: true }, visual_program_version: 2,
      routine_adapters: { visual: { execution: "Pulse MLIR in WebAssembly", lowerings: ["mlir"], source_editing: true },
        mlir: { execution: "Pulse C ABI in WebAssembly", source_editing: true } },
      analysis: ["peak", "rabi"], sweep_types: ["float", "integer"], sweep_spacings: ["linear", "log", "values"] };
    case "visual_catalog": return browserVisualCatalog();
    case "list_visuals": return (await store.list<SourceFile>("file/")).filter(saved => saved.path.endsWith(graphExtension)).map(saved => {
      try {
        const program = parseGraph(saved.text);
        return { path: saved.path, name: typeof program.label === "string" && program.label ? program.label : program.name };
      } catch {
        return { path: saved.path, name: saved.path.slice(saved.path.lastIndexOf("/") + 1, -graphExtension.length) };
      }
    }).sort((a, b) => a.path.localeCompare(b.path));
    case "read_visual": {
      const saved = await read(visualPath(params.path));
      return { path: saved.path, revision: saved.revision, program: parseGraph(saved.text) };
    }
    case "save_visual": {
      const path = visualPath(params.path);
      const { program, text } = encodeGraph(params.program);
      const saved = await write(path, text, params.revision);
      return { path, revision: saved.revision, program };
    }
    case "generate_visual": {
      const context = await visualContext(params.graph_path, params.recipe_path);
      return emitProfileGraph(params.language, params.program, { ...context.options,
        ...(params.target_options as object | undefined) }, context.profile);
    }
    case "visual_diff": return (await verifyGeneratedSource(params)).review;
    case "materialize_visual": return materializeVisual(params);
    case "browser_device_profiles": return (await store.list<SourceFile>("file/"))
      .flatMap(saved => { const profile = deviceProfile(saved); return profile ? [profile] : []; });
    case "import_browser_device_profile": {
      const path = projectPath(params.path);
      if (!path.startsWith("devices/") || typeof params.text !== "string") fail("Import a JSON device profile into the devices folder.");
      const profile = deviceProfile({ path, text: params.text });
      if (!profile) fail("Choose a CUDA-Q Pulse system or target JSON profile.");
      await write(path, params.text, null);
      return profile;
    }
    case "configure_browser_device": return configureDevice(params);
    case "export_browser_experiment": {
      const saved = await read(params.path);
      const recipe = recipeFrom(saved);
      const validated = await plan(recipe);
      const profile = validated.options.target_profile;
      const target = typeof profile === "string" ? (await read(profile)).text : undefined;
      return { format: "cudaq-pulse.lab.experiment/1", recipe, source: validated.source.text, target };
    }
    case "import_browser_experiment": {
      return { path: await importBundle(checkedBundle(params.payload)) };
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
      return [run.source, run.recipe, run.profile, run.graph, run.sourceLink].find(input => input?.path === params.path) ??
        fail("Captured file unavailable.", "not_found");
    }
    case "read_run_visual": {
      const run = await getRun(params.id);
      const link = run.sourceLink && matchingVisualLink(run.sourceLink.text, run.source);
      return link ?? fail("This run has no captured visual program for its exact source revision.", "not_found");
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
    case "agent_tools": return { protocol: "Browser", capabilities: [] };
    default: return fail("This operation needs the Pulse Lab host runtime.", "unsupported_browser_operation");
  }
}
