/**
 * Generic controller backend interface.
 *
 * Abstracts over QubiC and Qblox (and future backends) so the UI
 * components can render any controller without ISA-specific coupling.
 */

// ============================================================================
// Backend Capabilities
// ============================================================================

export type BackendType = "qubic" | "qblox";

export interface BackendCapabilities {
  id: BackendType;
  label: string;
  clockPeriodNs: number;
  registerCount: number;
  maxSequencers: number;
  coreLabel: string;
  boardLabel: string;
  hasBlockDiagram: boolean;
  hasMeasurementFeedback: boolean;
}

// ============================================================================
// Shared Trace Types
// ============================================================================

export interface PulseTraceEntry {
  time: number;
  amplitude: number;
  phase: number;
  frequency: number;
  trigger: boolean;
  isMeasurement: boolean;
}

export interface SyncTraceEntry {
  time: number;
  barrierId: number;
}

export interface GenericEnvelopeEntry {
  id: string | number;
  samplesI: number[];
  samplesQ: number[];
}

// ============================================================================
// Sequencer Snapshot (generic core state)
// ============================================================================

export interface SequencerSnapshot {
  id: number;
  label: string;
  pc: number;
  timeRef: number;
  done: boolean;
  stallCycles: number;
  registers: Int32Array;
  activeBlock: string;
  currentInstrText: string;
  instructions: { text: string; kind: string }[];
  pulseTrace: PulseTraceEntry[];
  syncTrace: SyncTraceEntry[];
  envelopes: GenericEnvelopeEntry[];
  lastWrittenReg: number;
  lastReadRegs: number[];
  extraState?: Record<string, unknown>;
}

// ============================================================================
// Controller Backend Interface
// ============================================================================

export interface ControllerBackend {
  readonly capabilities: BackendCapabilities;
  readonly globalCycle: number;
  readonly numSequencers: number;
  cores: readonly { pc: number; done: boolean; syncWaiting: boolean }[];

  loadProgram(program: unknown): void;
  reset(): void;
  step(): boolean;
  allDone(): boolean;
  snapshotAll(): SequencerSnapshot[];

  injectTrigger?(sequencerId?: number): void;
  setAcquisitionResult?(sequencerId: number, binIndex: number, value: number): void;
}

// ============================================================================
// Program Metadata (backend-agnostic)
// ============================================================================

export interface GenericProgram {
  name: string;
  description: string;
  numSequencers: number;
  raw: unknown;
}
