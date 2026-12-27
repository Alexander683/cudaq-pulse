/**
 * Qblox Q1ASM Types
 *
 * TypeScript port of the Q1ASM instruction set and hardware constants
 * from pulse-libraries/libs/qblox/include/cudaq/qblox/isa/opcodes.h
 */

// ============================================================================
// Hardware Constants (from opcodes.h hw:: namespace)
// ============================================================================

export const QBLOX_HW = {
  GRID_TIME_NS: 1,
  MIN_RT_INTERVAL_NS: 4,
  SAMPLING_RATE_HZ: 1_000_000_000,
  MAX_WAIT_IMMEDIATE: 65532,
  NUM_REGISTERS: 64,
  MAX_WAVEFORM_SAMPLES: 16384,
  MAX_INSTRUCTIONS_QCM: 16384,
  MAX_INSTRUCTIONS_QRM: 12288,
  MAX_ACQ_BINS: 131072,
  NCO_PHASE_STEPS_PER_DEG: 1e9 / 360,
  NCO_FREQ_STEPS_PER_HZ: 4.0,
  NCO_FREQ_LIMIT_HZ: 500e6,
  GAIN_MAX: 32767,
  GAIN_MIN: -32768,
  SEQUENCERS_PER_QCM: 6,
  SEQUENCERS_PER_QRM: 6,
  CLUSTER_MAX_MODULES: 20,
  DAC_RESOLUTION: 16,
  ADC_RESOLUTION: 12,
  BASEBAND_SAMPLE_RATE_GSPS: 1.0,
  RF_SAMPLE_RATE_GSPS: 6.0,
  NCO_BITS: 32,
  CLUSTER_MODEL: "Cluster QRM/QCM",
} as const;

// ============================================================================
// Q1ASM Instruction Kinds
// ============================================================================

export enum Q1InstrKind {
  Stop = "stop",
  Nop = "nop",
  Jmp = "jmp",
  Jge = "jge",
  Jlt = "jlt",
  Loop = "loop",
  Move = "move",
  Add = "add",
  Sub = "sub",
  And = "and",
  Or = "or",
  Xor = "xor",
  Not = "not",
  Asl = "asl",
  Asr = "asr",
  SetFreq = "set_freq",
  SetPhDelta = "set_ph_delta",
  ResetPh = "reset_ph",
  SetAwgGain = "set_awg_gain",
  SetAwgOffs = "set_awg_offs",
  SetMrk = "set_mrk",
  Play = "play",
  Wait = "wait",
  WaitSync = "wait_sync",
  WaitTrigger = "wait_trigger",
  UpdParam = "upd_param",
  Acquire = "acquire",
  AcquireWeighed = "acquire_weighed",
  SetCond = "set_cond",
  SetLatchEn = "set_latch_en",
  LatchRst = "latch_rst",
}

const RT_INSTRUCTIONS = new Set<Q1InstrKind>([
  Q1InstrKind.Play, Q1InstrKind.Wait, Q1InstrKind.WaitSync,
  Q1InstrKind.WaitTrigger, Q1InstrKind.UpdParam,
  Q1InstrKind.Acquire, Q1InstrKind.AcquireWeighed,
  Q1InstrKind.SetLatchEn, Q1InstrKind.LatchRst,
]);

export function isRtInstruction(kind: Q1InstrKind): boolean {
  return RT_INSTRUCTIONS.has(kind);
}

// ============================================================================
// Parsed Q1ASM Instruction
// ============================================================================

export interface Q1Instruction {
  kind: Q1InstrKind;
  label?: string;
  args: (number | string)[];
  duration?: number;
  comment?: string;
  sourceText: string;
}

// ============================================================================
// Waveform Entry (per-sequencer waveform memory)
// ============================================================================

export interface QbloxWaveformEntry {
  name: string;
  index: number;
  samplesI: number[];
  samplesQ: number[];
}

// ============================================================================
// Sequencer Program
// ============================================================================

export interface QbloxSequencerProgram {
  sequencerId: number;
  label: string;
  q1asm: string;
  instructions: Q1Instruction[];
  waveforms: QbloxWaveformEntry[];
  moduleType: "qcm" | "qrm" | "qcm-rf" | "qrm-rf";
}

// ============================================================================
// Cluster Program (top-level)
// ============================================================================

export interface QbloxClusterProgram {
  name: string;
  description: string;
  numSequencers: number;
  sequencerPrograms: QbloxSequencerProgram[];
  gateAnnotations?: GateAnnotation[][];
}

export interface GateAnnotation {
  startAddr: number;
  endAddr: number;
  label: string;
  gate: string;
}

// ============================================================================
// Active Block Types (dual pipeline)
// ============================================================================

export type Q1ClassicalBlock =
  | "idle" | "fetch" | "decode" | "alu" | "jump" | "latch_param" | "done";

export type Q1RtBlock =
  | "idle" | "play" | "wait" | "wait_sync" | "acquire" | "trigger" | "upd_param" | "done";

// ============================================================================
// Sequencer State Snapshot (for UI)
// ============================================================================

export interface QbloxSequencerState {
  sequencerId: number;
  label: string;
  pc: number;
  timeNs: number;
  done: boolean;
  registers: Int32Array;
  gainI: number;
  gainQ: number;
  ncoFreqSteps: number;
  ncoPhaseSteps: number;
  classicalBlock: Q1ClassicalBlock;
  rtBlock: Q1RtBlock;
  waitingSync: boolean;
  waitingTrigger: boolean;
  instructions: Q1Instruction[];
  waveforms: QbloxWaveformEntry[];
  pulseEvents: QbloxPulseEvent[];
  acquisitionEvents: QbloxAcquisitionEvent[];
  syncEvents: QbloxSyncEvent[];
  lastWrittenReg: number;
  lastReadRegs: number[];
  currentInstr: Q1Instruction | null;
  moduleType: "qcm" | "qrm" | "qcm-rf" | "qrm-rf";
  errorState: string | null;
  errorCount: number;
  condEnabled: boolean;
  condMask: number;
  condOperator: number;
  latchEnabled: boolean;
}

export interface QbloxPulseEvent {
  timeNs: number;
  gainI: number;
  gainQ: number;
  waveformIndexI: number;
  waveformIndexQ: number;
  durationNs: number;
  ncoFreqSteps: number;
  ncoPhaseSteps: number;
}

export interface QbloxAcquisitionEvent {
  timeNs: number;
  acqIndex: number;
  binIndex: number;
  durationNs: number;
}

export interface QbloxSyncEvent {
  timeNs: number;
  durationNs: number;
  barrierId: number;
}

// ============================================================================
// Disassembly and Explanation
// ============================================================================

export function disassembleQ1(instr: Q1Instruction): string {
  return instr.sourceText;
}

export function explainQ1Instruction(instr: Q1Instruction): string {
  switch (instr.kind) {
    case Q1InstrKind.Play:
      return `Play waveform ${instr.args[0]} (I) and ${instr.args[1]} (Q) for ${instr.args[2]}ns`;
    case Q1InstrKind.Wait:
      return `Wait for ${instr.args[0]}ns`;
    case Q1InstrKind.WaitSync:
      return `Synchronize with other sequencers, then wait ${instr.args[0]}ns`;
    case Q1InstrKind.WaitTrigger:
      return `Wait for external trigger (mask=${instr.args[0]}, timeout=${instr.args[1]}ns)`;
    case Q1InstrKind.Acquire:
      return `Acquire data for ${instr.args[instr.args.length - 1]}ns (bin ${instr.args.length > 2 ? instr.args[1] : 0})`;
    case Q1InstrKind.Move:
      return `Load ${instr.args[0]} into ${instr.args[1]}`;
    case Q1InstrKind.Add:
      return `${instr.args[2]} = ${instr.args[0]} + ${instr.args[1]}`;
    case Q1InstrKind.Sub:
      return `${instr.args[2]} = ${instr.args[0]} - ${instr.args[1]}`;
    case Q1InstrKind.Loop:
      return `Decrement ${instr.args[0]}; jump to ${instr.args[1]} if > 0`;
    case Q1InstrKind.Jmp:
      return `Jump to ${instr.args[0]}`;
    case Q1InstrKind.Jge:
      return `Jump to ${instr.args[2]} if ${instr.args[0]} >= ${instr.args[1]}`;
    case Q1InstrKind.Jlt:
      return `Jump to ${instr.args[2]} if ${instr.args[0]} < ${instr.args[1]}`;
    case Q1InstrKind.SetFreq:
      return `Set NCO frequency to ${instr.args[0]} steps (${(instr.args[0] as number) / QBLOX_HW.NCO_FREQ_STEPS_PER_HZ / 1e6}MHz)`;
    case Q1InstrKind.SetPhDelta:
      return `Accumulate NCO phase delta ${instr.args[0]} steps`;
    case Q1InstrKind.ResetPh:
      return `Reset NCO phase accumulator to zero`;
    case Q1InstrKind.SetAwgGain:
      return `Set AWG gain I=${instr.args[0]}, Q=${instr.args[1]}`;
    case Q1InstrKind.UpdParam:
      return `Apply latched parameters and wait ${instr.args[0]}ns`;
    case Q1InstrKind.SetCond:
      return `Set conditional mode: enable=${instr.args[0]}, mask=${instr.args[1]}, op=${instr.args[2]}, else=${instr.args[3]}ns`;
    case Q1InstrKind.Stop:
      return `Stop sequencer execution`;
    default:
      return instr.sourceText;
  }
}

// ============================================================================
// Q1ASM Parser
// ============================================================================

export function parseQ1ASM(source: string): { instructions: Q1Instruction[]; labels: Map<string, number> } {
  const lines = source.split("\n");
  const instructions: Q1Instruction[] = [];
  const labels = new Map<string, number>();

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    let line = trimmed;
    let comment: string | undefined;
    const commentIdx = line.indexOf("#");
    if (commentIdx >= 0) {
      comment = line.slice(commentIdx + 1).trim();
      line = line.slice(0, commentIdx).trim();
    }

    let label: string | undefined;
    const colonIdx = line.indexOf(":");
    if (colonIdx >= 0 && !line.startsWith(" ") && !line.startsWith("\t")) {
      const potentialLabel = line.slice(0, colonIdx).trim();
      if (/^[a-zA-Z_]\w*$/.test(potentialLabel)) {
        label = potentialLabel;
        labels.set(label, instructions.length);
        line = line.slice(colonIdx + 1).trim();
        if (!line) continue;
      }
    }

    const parts = line.split(/\s+/);
    const mnemonic = parts[0].toLowerCase();
    const argStr = parts.slice(1).join(" ");
    const argTokens = argStr ? argStr.split(",").map((a) => a.trim()) : [];

    const kind = mnemonicToKind(mnemonic);
    if (!kind) continue;

    const args: (number | string)[] = argTokens.map((tok) => {
      if (tok.startsWith("@")) return tok;
      if (tok.startsWith("R") && /^R\d+$/.test(tok)) return tok;
      const n = parseInt(tok, 10);
      return isNaN(n) ? tok : n;
    });

    let duration: number | undefined;
    if (isRtInstruction(kind) && args.length > 0) {
      const lastArg = args[args.length - 1];
      if (typeof lastArg === "number") duration = Math.max(lastArg, QBLOX_HW.MIN_RT_INTERVAL_NS);
    }

    instructions.push({ kind, label, args, duration, comment, sourceText: trimmed });
  }

  return { instructions, labels };
}

export function mnemonicToKind(m: string): Q1InstrKind | null {
  const map: Record<string, Q1InstrKind> = {
    stop: Q1InstrKind.Stop, nop: Q1InstrKind.Nop,
    jmp: Q1InstrKind.Jmp, jge: Q1InstrKind.Jge, jlt: Q1InstrKind.Jlt, loop: Q1InstrKind.Loop,
    move: Q1InstrKind.Move, add: Q1InstrKind.Add, sub: Q1InstrKind.Sub,
    and: Q1InstrKind.And, or: Q1InstrKind.Or, xor: Q1InstrKind.Xor,
    not: Q1InstrKind.Not, asl: Q1InstrKind.Asl, asr: Q1InstrKind.Asr,
    set_freq: Q1InstrKind.SetFreq, set_ph_delta: Q1InstrKind.SetPhDelta,
    reset_ph: Q1InstrKind.ResetPh, set_awg_gain: Q1InstrKind.SetAwgGain,
    set_awg_offs: Q1InstrKind.SetAwgOffs, set_mrk: Q1InstrKind.SetMrk,
    play: Q1InstrKind.Play, wait: Q1InstrKind.Wait,
    wait_sync: Q1InstrKind.WaitSync, wait_trigger: Q1InstrKind.WaitTrigger,
    upd_param: Q1InstrKind.UpdParam,
    acquire: Q1InstrKind.Acquire, acquire_weighed: Q1InstrKind.AcquireWeighed,
    set_cond: Q1InstrKind.SetCond, set_latch_en: Q1InstrKind.SetLatchEn,
    latch_rst: Q1InstrKind.LatchRst,
  };
  return map[m] ?? null;
}
