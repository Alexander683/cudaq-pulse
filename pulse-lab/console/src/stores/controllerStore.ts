import { create } from "zustand";
import type { BackendType, BackendCapabilities, ControllerBackend, SequencerSnapshot } from "../simulation/controllerBackend";
import { QubicBackendAdapter } from "../simulation/qubicBackendAdapter";
import { QbloxClusterController } from "../simulation/qbloxVM";
import type { PulseSchedule } from "../types/pulse";

export type ControllerPlayback = "stopped" | "playing" | "paused";

const MAX_UNDO_CYCLES = 500;

interface ControllerState {
  backendType: BackendType;
  playback: ControllerPlayback;
  speed: number;
  selectedCore: number;

  program: unknown;
  coreStates: SequencerSnapshot[];
  globalCycle: number;
  programName: string;
  programDescription: string;
  numCores: number;
  allDone: boolean;

  sourceSchedule: PulseSchedule | null;
  breakpoints: Set<number>;

  setBackend: (type: BackendType) => void;
  loadProgram: (program: unknown, sourceSchedule?: PulseSchedule | null) => void;
  reset: () => void;
  step: () => void;
  stepN: (n: number) => void;
  stepBack: () => void;
  play: () => void;
  pause: () => void;
  stop: () => void;
  setSpeed: (speed: number) => void;
  setSelectedCore: (core: number) => void;
  toggleBreakpoint: (addr: number) => void;
}

let backend: ControllerBackend = new QubicBackendAdapter();

type Snapshot = Pick<ControllerState, "coreStates" | "globalCycle" | "allDone">;

function snapshotState(): Snapshot {
  return {
    coreStates: backend.snapshotAll(),
    globalCycle: backend.globalCycle,
    allDone: backend.allDone(),
  };
}

export function getBackend(): ControllerBackend {
  return backend;
}

export function getCapabilities(): BackendCapabilities {
  return backend.capabilities;
}

export const useControllerStore = create<ControllerState>((set, get) => ({
  backendType: "qubic",
  playback: "stopped",
  speed: 0.5,
  selectedCore: 0,
  program: null,
  coreStates: [],
  globalCycle: 0,
  programName: "",
  programDescription: "",
  numCores: 0,
  allDone: true,
  sourceSchedule: null,
  breakpoints: new Set(),

  setBackend: (type) => {
    if (type === "qubic") {
      backend = new QubicBackendAdapter();
    } else {
      backend = new QbloxClusterController();
    }
    set({
      backendType: type,
      program: null,
      programName: "",
      programDescription: "",
      numCores: 0,
      selectedCore: 0,
      playback: "stopped",
      sourceSchedule: null,
      breakpoints: new Set(),
      ...snapshotState(),
    });
  },

  loadProgram: (program, sourceSchedule = null) => {
    backend.loadProgram(program);
    const prog = program as { name?: string; description?: string; numCores?: number; numSequencers?: number };
    set({
      program,
      programName: prog.name ?? "",
      programDescription: prog.description ?? "",
      numCores: prog.numCores ?? prog.numSequencers ?? backend.numSequencers,
      selectedCore: 0,
      playback: "stopped",
      sourceSchedule,
      breakpoints: new Set(),
      ...snapshotState(),
    });
  },

  reset: () => {
    backend.reset();
    set({ playback: "stopped", ...snapshotState() });
  },

  step: () => {
    backend.step();
    const snap = snapshotState();
    const { breakpoints } = get();
    const hitBP = snap.coreStates.some((cs) => breakpoints.has(cs.pc));
    set(snap.allDone || hitBP ? { ...snap, playback: "stopped" } : snap);
  },

  stepN: (n) => {
    const { breakpoints } = get();
    const checkBP = breakpoints.size > 0;
    for (let i = 0; i < n; i++) {
      backend.step();
      if (backend.allDone()) break;
      if (checkBP && backend.cores.some((c) => breakpoints.has(c.pc))) break;
    }
    const snap = snapshotState();
    set(snap.allDone || (checkBP && snap.coreStates.some((cs) => breakpoints.has(cs.pc)))
      ? { ...snap, playback: "stopped" }
      : snap);
  },

  stepBack: () => {
    const cycle = backend.globalCycle;
    if (cycle <= 0) return;
    backend.reset();
    for (let i = 0; i < Math.min(cycle - 1, MAX_UNDO_CYCLES); i++) {
      backend.step();
    }
    set({ ...snapshotState(), playback: "paused" });
  },

  play: () => set({ playback: "playing" }),
  pause: () => set({ playback: "paused" }),
  stop: () => {
    backend.reset();
    set({ playback: "stopped", ...snapshotState() });
  },
  setSpeed: (speed) => set({ speed: Math.max(0.01, Math.min(1, speed)) }),
  setSelectedCore: (core) => set({ selectedCore: core }),
  toggleBreakpoint: (addr) => {
    const bp = new Set(get().breakpoints);
    if (bp.has(addr)) bp.delete(addr);
    else bp.add(addr);
    set({ breakpoints: bp });
  },
}));
