export type Fields = Record<string, unknown>;

export interface RecordedRecipe {
  name?: string;
  target?: string;
  routine?: { kind?: string; source?: string; entry?: string; options?: Fields };
}

export interface RecordedRun {
  id: string;
  action: string;
  status: string;
  created_at?: string;
  input_revision?: string;
  reproduced_from?: string;
  source_revision?: string;
  recipe?: RecordedRecipe;
  recipe_path?: string;
  point_index?: number;
  point_count?: number;
  completed_points?: number;
  decoder_point?: number | null;
  execution?: { mode?: string; backend?: string };
  files?: Record<string, unknown>;
  results?: RecordedPoint[];
  schedule?: unknown;
  artifacts?: unknown;
  diagnostics?: unknown[];
  error?: unknown;
  editor_draft?: boolean;
  visual_source?: { path: string; source: string };
}

export interface RecordedPoint {
  index: number;
  point?: Fields;
  display_point?: Fields;
  metrics?: Fields;
  schedule?: unknown;
  artifacts?: unknown;
  partial?: boolean;
  measurements?: unknown;
  branches?: unknown;
  branch_count?: number;
  record_count?: number;
}

export interface RecordedArtifact {
  name: string;
  encoding: "utf-8" | "base64" | "download";
  size: number;
  text: string;
}

export interface ScheduleEvent {
  index: number;
  kind: string;
  label: string;
  lane: string;
  start?: number;
  duration?: number;
  unit: string;
  conditions: unknown[];
  raw: Fields;
}

export interface TimelineLane {
  label: string;
  events: { event: ScheduleEvent; tier: number }[];
  tiers: number;
}

export interface RecordedTimeline {
  events: ScheduleEvent[];
  lanes: TimelineLane[];
  min: number;
  max: number;
  unit: string;
  hiddenTiming: number;
}

export interface Waveform {
  loopBody?: boolean;
  index: number;
  event: Fields;
  definition: unknown;
  i: number[];
  q: number[];
  rate?: number;
}

export interface RecordedReadoutRoute {
  logicalLine: number;
  qudit?: number;
  controller?: number;
  driver?: string;
  physicalPlace?: number;
}

export const record = (value: unknown): Fields =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};

export const scalar = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const number = (...values: unknown[]) => values.map(scalar).find(value => value !== undefined);
const label = (value: unknown) => typeof value === "string" || typeof value === "number" ? String(value) : undefined;

function controlIndex(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

export function controllerReadoutRoutes(payload: unknown): RecordedReadoutRoute[] {
  const program = record(payload);
  if (program.format !== "cudaq-pulse.controller/1" || !Array.isArray(program.lines)) return [];

  const controller = controlIndex(program.controller);
  const limits = record(program.limits);
  const driver = [limits.backend, limits.model, limits.version]
    .filter((part): part is string => typeof part === "string" && part.trim().length > 0).join(" · ") || undefined;
  return program.lines.flatMap(value => {
    const line = record(value);
    const logicalLine = controlIndex(line.line);
    if (line.role !== "readout" || logicalLine === undefined) return [];
    return [{ logicalLine, qudit: controlIndex(line.qudit), controller, driver,
      // An omitted place can mean either a legacy export or a default route.
      physicalPlace: controlIndex(line.line_place) }];
  });
}

export function scheduleEvents(schedule: unknown): ScheduleEvent[] {
  const metadata = record(schedule);
  const events = Array.isArray(schedule) ? schedule : metadata.events ?? metadata.instructions;
  if (!Array.isArray(events)) return [];

  const clock = scalar(metadata.clock_ghz);
  const tick = number(metadata.tick_ns, metadata.clock_period_ns, clock && clock > 0 ? 1 / clock : undefined);
  const scale = tick !== undefined && tick > 0 ? tick : undefined;
  return events.map((value, index) => {
    const raw = record(value);
    const explicitStart = scalar(raw.start_ns);
    const explicitEnd = scalar(raw.end_ns);
    const explicitDuration = scalar(raw.duration_ns);
    const rawStart = number(raw.start_tick, raw.start_ticks, raw.start_cycle, raw.start_cycles, raw.start);
    const rawEnd = number(raw.end_tick, raw.end_ticks, raw.end_cycle, raw.end_cycles, raw.end);
    const rawDuration = number(raw.duration_ticks, raw.duration_cycles, raw.duration);
    const declaredUnit = label(metadata.unit ?? metadata.time_unit);
    const nanoseconds = scale !== undefined || declaredUnit === "ns" || explicitStart !== undefined ||
      explicitEnd !== undefined || explicitDuration !== undefined;
    function timing(explicit: number | undefined, count: number | undefined) {
      if (explicit !== undefined) return explicit;
      if (count === undefined) return undefined;
      if (scale !== undefined) return count * scale;
      if (!nanoseconds || declaredUnit === "ns") return count;
      return undefined;
    }
    const kind = label(raw.kind ?? raw.operation ?? raw.op ?? raw.type) ?? "operation";
    const start = timing(explicitStart, rawStart);
    const end = timing(explicitEnd, rawEnd);
    const duration = timing(explicitDuration, rawDuration) ??
      (start !== undefined && end !== undefined ? Math.max(0, end - start) : undefined);
    const lane = label(raw.channel ?? raw.lane ?? raw.site ?? raw.resource) ??
      (label(raw.line) !== undefined ? `line ${raw.line}` : "program");
    const controller = record(raw.controller);
    const conditions = Array.isArray(controller.conditions) && controller.conditions.length > 0
      ? controller.conditions : Array.isArray(raw.conditions) ? raw.conditions : [];
    return { index, kind, label: label(raw.label ?? raw.name) ?? kind, lane, start, duration,
      unit: nanoseconds ? "ns" : declaredUnit ?? "ticks", conditions, raw };
  });
}

export function buildTimeline(events: ScheduleEvent[], schedule: unknown): RecordedTimeline {
  const unit = events.find(event => event.start !== undefined)?.unit ?? events[0]?.unit ?? "ns";
  const grouped = new Map<string, ScheduleEvent[]>();
  let min = 0;
  const metadata = record(schedule);
  let max = unit === "ns" ? scalar(metadata.duration_ns) ?? 0 : 0;
  let hiddenTiming = 0;
  for (const event of events) {
    if (event.start === undefined || event.unit !== unit) {
      hiddenTiming += 1;
      continue;
    }
    min = Math.min(min, event.start);
    max = Math.max(max, event.start + (event.duration ?? 0));
    const lane = grouped.get(event.lane);
    if (lane) lane.push(event);
    else grouped.set(event.lane, [event]);
  }
  const lanes: TimelineLane[] = [];
  for (const [lane, entries] of grouped) {
    const ends: number[] = [];
    const timed = [...entries].sort((a, b) => a.start! - b.start! || a.index - b.index);
    const trackEvents = timed.map(event => {
      const start = event.start!;
      const duration = Math.max(event.duration ?? 0, (max - min) / 120);
      const free = ends.findIndex(end => end <= start);
      const tier = free === -1 ? ends.length : free;
      ends[tier] = start + duration;
      return { tier, event };
    });
    lanes.push({ label: lane, events: trackEvents, tiers: ends.length });
  }
  return { events, lanes, min, max: max > min ? max : min + 1, unit, hiddenTiming };
}

const shades = {
  readout: "#38bdf8", time: "#a855f7", control: "#f59e0b", pulse: "#76b900",
};

export function operationTone(kind: string) {
  if (/acq|measure|capture|readout/i.test(kind)) return shades.readout;
  if (/wait|sync|barrier|delay/i.test(kind)) return shades.time;
  if (/freq|phase|frame|gain|offset|register|set_/i.test(kind)) return shades.control;
  return shades.pulse;
}

export function formatValue(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Intl.NumberFormat("en-US", { maximumSignificantDigits: 8, useGrouping: false }).format(value);
  }
  if (value === undefined || value === null) return "—";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export function statusLabel(status: string) {
  return status.replace(/_/g, " ").replace(/^./, character => character.toUpperCase());
}

const active = new Set(["queued", "pending", "running", "cancelling", "cancel_requested"]);

export const isActive = (status?: string) => status ? active.has(status) : false;

export function getArtifacts(artifacts: unknown): string[] {
  if (Array.isArray(artifacts)) return artifacts.flatMap(entry => {
    const item = record(entry);
    return label(typeof entry === "string" ? entry : item.name ?? item.id) ?? [];
  });
  return Object.keys(record(artifacts));
}

export function artifactLabel(name: string) {
  switch (name) {
    case "controller": return "Controller program";
    case "measurement_branches": return "Measurement branches";
    case "shot_records": return "Shot records";
    case "iq_samples": return "IQ samples";
    case "schedule": return "Schedule";
    case "scheduled_mlir": return "Scheduled MLIR";
    case "scheduled_bytecode": return "Scheduled bytecode";
    case "generic_mlir": return "Generic MLIR";
    default: return name;
  }
}

export function sourceQuery(run: RecordedRun, point?: RecordedPoint, event?: ScheduleEvent) {
  const raw = event?.raw ?? {};
  const location = record(raw.source ?? raw.location);
  const reference = typeof raw.source === "string" ? raw.source :
    typeof raw.location === "string" ? raw.location : label(location.path ?? location.file);
  const primary = run.visual_source?.source ?? run.recipe?.routine?.source;
  const files = Object.keys(run.files ?? {});
  const recorded = reference ? files.find(path => path === reference) ??
    files.filter(path => reference.endsWith(`/${path}`)).sort((a, b) => b.length - a.length)[0] : undefined;
  const source = recorded ?? primary;
  if (!source || (files.length > 0 && !files.includes(source)) || /\.(?:mlirbc|packed|bin)$/i.test(source)) return undefined;
  const line = number(location.line, raw.source_line);
  const params = new URLSearchParams({ run: run.id, source });
  if (line !== undefined && Number.isInteger(line) && line >= 1 && (recorded || reference === primary || !reference)) {
    params.set("line", String(line));
  }
  if (point) params.set("point", String(point.index));
  return { path: source, href: `/?${params}`, line: params.get("line") };
}

export function graphQuery(run: RecordedRun, point?: RecordedPoint, event?: ScheduleEvent) {
  if (!run.visual_source) return null;
  const params = new URLSearchParams({ run: run.id, source: run.visual_source.source, visual: "recorded" });
  const operation = event?.raw.operation_id;
  if (typeof operation === "string") params.set("operation", operation);
  if (point) params.set("point", String(point.index));
  return `/?${params}`;
}

function numericSamples(value: unknown): number[] {
  return Array.isArray(value) && value.every(item => scalar(item) !== undefined) ? value as number[] : [];
}

function* waveformEvents(events: unknown[], loopBody = false): Generator<{ event: Fields; loopBody: boolean }> {
  for (const raw of events) {
    const event = record(raw);
    if (event.kind === "loop" && Array.isArray(event.body)) {
      yield* waveformEvents(event.body, true);
    } else {
      yield { event, loopBody };
    }
  }
}

export function getWaveforms(payload: unknown): Waveform[] {
  const program = record(payload);
  const events = program.events;
  if (!Array.isArray(events)) return [];
  const library = Array.isArray(program.waveforms) ? program.waveforms : [];
  const sharedSamples = Array.isArray(program.samples) ? program.samples : [];
  const lines = Array.isArray(program.lines) ? program.lines.map(record) : [];
  return [...waveformEvents(events)].flatMap(({ event, loopBody }, index) => {
    if (event.waveform === null || event.waveform === undefined) return [];
    const address = scalar(event.waveform);
    const definition = address !== undefined ? library[address] ?? event.waveform : event.waveform;
    const samples = record(event.samples ?? (address !== undefined ? sharedSamples[address] : undefined));
    if (program.format === "cudaq-pulse.controller/2") {
      const line = lines.find(item => item.line === event.line);
      const qudits = line?.qudits;
      const tone = Array.isArray(event.tones) && event.tones.length === 1 ? record(event.tones[0]) : {};
      event = {
        ...event,
        qudit: event.qudit ?? (Array.isArray(qudits) && qudits.length === 1 ? qudits[0] : undefined),
        frequency_hz: event.frequency_hz ?? tone.frequency_hz,
        phase_rad: event.phase_rad ?? tone.phase_rad,
      };
    }
    return [{ index, event, definition, loopBody, i: numericSamples(samples.re), q: numericSamples(samples.im),
      rate: scalar(program.sample_rate_ghz) }];
  });
}
