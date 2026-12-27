/**
 * QubiC ISA Types
 *
 * TypeScript port of the QubiC instruction set architecture.
 * Source: pulse-libraries/libs/qubic/include/cudaq/qubic/qubic.h
 *         pulse-libraries/libs/qubic/include/cudaq/qubic/isa/opcodes.h
 *
 * The QubiC distributed processor uses 128-bit instructions encoded as
 * two 64-bit halves (lo/hi). Since JS lacks native 128-bit integers,
 * we store decoded fields directly rather than raw bit manipulation.
 */

export { QUBIC_ISA_VERSION } from "./qubicTypes.generated";

// ============================================================================
// Hardware Constants (from qubic.h #defines)
// ============================================================================

export const HW = {
  CLOCK_PERIOD_NS: 2,       // 500 MHz
  ALU_INSTR_CYCLES: 4,
  JUMP_COND_CYCLES: 6,
  INITIAL_TIME_OFFSET: 3,
  FPROC_LATENCY: 10,
  NUM_REGISTERS: 16,
  MAX_INSTRUCTIONS: 65536,
  MAX_ENVELOPE_SAMPLES: 4096,
  MAX_FREQ_ENTRIES: 512,
  MUL_INSTR_CYCLES: 1,
  LUT_INSTR_CYCLES: 2,
  AMPLITUDE_MAX: 32767,
  PHASE_MAX: 0x1FFFF,       // 131071, represents 2*pi
  DAC_SAMPLES_PER_CLK: 4,
  NUM_LUT_TABLES: 8,
  LUT_ENTRIES: 256,

  // ZCU216 Gen3 RFSoC board-level constants
  NUM_DAC_CHANNELS: 16,
  NUM_ADC_CHANNELS: 16,
  NUM_CORES: 8,
  DAC_PER_QUBIT: 2,         // IQ pair
  MAX_QUBITS: 8,            // NUM_DAC / DAC_PER_QUBIT
  DAC_GSPS: 9.85,
  ADC_GSPS: 5.0,
  DAC_BITS: 14,
  ADC_BITS: 14,
  RFSOC_MODEL: "ZCU216" as const,
  RFSOC_GEN: 3,
  RFSOC_PART: "XCZU49DR",
} as const;

// ============================================================================
// Opcodes
// ============================================================================

/**
 * Pulse-space opcodes (5-bit at bit 123).
 * These share the pulse instruction format with cmd_time, amp, phase, etc.
 */
export enum PulseOpcode {
  PULSE_WRITE      = 0x10,
  PULSE_WRITE_TRIG = 0x12,
  DONE             = 0x14,
  PULSE_RESET      = 0x16,
  IDLE             = 0x18,
  MUL_REG          = 0x1A,
  LUT_READ         = 0x1C,
  SYNC             = 0x0E,
}

/**
 * Control-space opcodes (8-bit at bit 120, base_op << 3 | alu_op).
 * These share the control instruction format with registers, immediates, etc.
 */
export enum CtrlOpcode {
  ALU_IMM          = 0x10,
  ALU_REG          = 0x18,
  JUMP             = 0x20,
  JUMP_COND_IMM    = 0x30,
  JUMP_COND_REG    = 0x38,
  ALU_FPROC_IMM    = 0x40,
  ALU_FPROC        = 0x48,
  JUMP_FPROC_IMM   = 0x50,
  JUMP_FPROC       = 0x58,
  INC_QCLK_IMM     = 0x60,
  INC_QCLK_REG     = 0x68,
}

export enum AluOp {
  ID0  = 0,
  ADD  = 1,
  SUB  = 2,
  EQ   = 3,
  LT   = 4,  // strict <
  GT   = 5,  // strict >
  ID1  = 6,
  ZERO = 7,
}

// ============================================================================
// Instruction Types (discriminated union)
// ============================================================================

export enum InstrKind {
  Pulse = "pulse",
  Alu = "alu",
  Jump = "jump",
  Timing = "timing",
  Fproc = "fproc",
  Sync = "sync",
  Done = "done",
  Mul = "mul",
  Lut = "lut",
  Idle = "idle",
  PulseReset = "pulse_reset",
}

export interface QubicInstrMeta {
  sourceSegmentIndex?: number;
  sourceDriveIndex?: number;
}

export interface PulseInstr {
  kind: InstrKind.Pulse;
  trigger: boolean;
  cmdTime: number;
  amplitude: number;    // signed 16-bit
  phase: number;        // 17-bit
  frequency: number;    // 9-bit index
  envelope: number;     // 24-bit (addr:12 | dur:12)
  cfg: number;          // 4-bit element select
  hasAmplitude: boolean;
  hasPhase: boolean;
  hasFrequency: boolean;
  hasEnvelope: boolean;
  hasCfg: boolean;
}

export interface AluInstr {
  kind: InstrKind.Alu;
  op: AluOp;
  isImmediate: boolean;
  regIn0: number;
  regIn1: number;
  regOut: number;
  immediate: number;
}

export interface JumpInstr {
  kind: InstrKind.Jump;
  isConditional: boolean;
  isFproc: boolean;
  isImmediate: boolean;
  condition: AluOp;
  regIn0: number;
  regIn1: number;
  immediate: number;
  targetAddr: number;
  fprocId: number;
}

export interface TimingInstr {
  kind: InstrKind.Timing;
  isImmediate: boolean;
  cycles: number;
  reg: number;
}

export interface FprocInstr {
  kind: InstrKind.Fproc;
  op: AluOp;
  isImmediate: boolean;
  regIn: number;
  regOut: number;
  fprocId: number;
  immediate: number;
}

export interface SyncInstr {
  kind: InstrKind.Sync;
  barrierId: number;
}

export interface DoneInstr {
  kind: InstrKind.Done;
}

export interface MulInstr {
  kind: InstrKind.Mul;
  regIn0: number;
  regIn1: number;
  regOut: number;
}

export interface LutInstr {
  kind: InstrKind.Lut;
  regIn: number;
  regOut: number;
  tableId: number;
}

export interface IdleInstr {
  kind: InstrKind.Idle;
  endTime: number;
}

export interface PulseResetInstr {
  kind: InstrKind.PulseReset;
}

export type QubicInstruction =
  (| PulseInstr
  | AluInstr
  | JumpInstr
  | TimingInstr
  | FprocInstr
  | SyncInstr
  | DoneInstr
  | MulInstr
  | LutInstr
  | IdleInstr
  | PulseResetInstr) & QubicInstrMeta;

// ============================================================================
// Envelope Memory
// ============================================================================

export interface EnvelopeEntry {
  address: number;
  samplesI: number[];
  samplesQ: number[];
}

// ============================================================================
// Pulse Event (emitted by execution trace)
// ============================================================================

export interface QubicPulseEvent {
  time: number;
  amplitude: number;
  phase: number;
  frequency: number;
  envelope: number;
  coreId: number;
  channel: number;
  trigger: boolean;
}

export interface QubicSyncEvent {
  time: number;
  coreMask: number;
  barrierId: number;
}

export interface QubicFprocEvent {
  time: number;
  result: number;
  fprocId: number;
  coreId: number;
}

// ============================================================================
// Core State (snapshot of one distributed processor core)
// ============================================================================

export interface QubicCoreState {
  coreId: number;
  pc: number;
  qclk: number;
  registers: Int32Array;       // 16 x 32-bit
  done: boolean;
  stallCycles: number;         // remaining stall (ALU/MUL/LUT latency)
  instructions: QubicInstruction[];
  envelopes: EnvelopeEntry[];
  frequencyTable: number[];    // up to 512 entries
  lutTables: Int32Array[];     // 8 tables x 256 entries
  pulseTrace: QubicPulseEvent[];
  fprocTrace: QubicFprocEvent[];
  syncTrace: QubicSyncEvent[];
  lastWrittenReg: number;      // for UI highlight (-1 = none)
  lastReadRegs: number[];      // for UI highlight
  activeBlock: ActiveBlock;    // which RTL block is "lit up"
  currentInstr: QubicInstruction | null;
  fprocValues: Record<number, number>;
}

export type ActiveBlock =
  | "idle"
  | "fetch"
  | "decode"
  | "alu"
  | "mul"
  | "lut"
  | "regfile"
  | "pulse_iface"
  | "fproc"
  | "qclk"
  | "sync"
  | "jump"
  | "done";

// ============================================================================
// Compiled Program (ready to load into VM)
// ============================================================================

export interface GateAnnotation {
  startAddr: number;
  endAddr: number;
  label: string;
  gate: string;
}

export interface QubicProgram {
  name: string;
  description: string;
  numCores: number;
  corePrograms: CoreProgram[];
  gateAnnotations?: GateAnnotation[][];
}

export interface CoreProgram {
  coreId: number;
  label: string;          // e.g. "Q0 Drive", "Q1 Readout"
  instructions: QubicInstruction[];
  envelopes: EnvelopeEntry[];
  frequencyTable: number[];
  initialRegisters?: number[];
}

// ============================================================================
// Backend Interface (for Verilator / WebSocket swap)
// ============================================================================

export interface QubicBackend {
  loadProgram(program: QubicProgram): void;
  reset(): void;
  step(): boolean;
  stepN(n: number): number;
  allDone(): boolean;
  snapshotAll(): QubicCoreState[];
  setFprocValue(coreId: number, fprocId: number, value: number): void;
  readonly globalCycle: number;
  readonly numCores: number;
}

// ============================================================================
// Instruction Builders (convenience constructors)
// ============================================================================

export function makePulse(opts: {
  trigger?: boolean;
  cmdTime: number;
  amplitude?: number;
  phase?: number;
  frequency?: number;
  envelope?: number;
  cfg?: number;
}): PulseInstr {
  return {
    kind: InstrKind.Pulse,
    trigger: opts.trigger ?? true,
    cmdTime: opts.cmdTime,
    amplitude: opts.amplitude ?? 0,
    phase: opts.phase ?? 0,
    frequency: opts.frequency ?? 0,
    envelope: opts.envelope ?? 0,
    cfg: opts.cfg ?? 0,
    hasAmplitude: opts.amplitude !== undefined,
    hasPhase: opts.phase !== undefined,
    hasFrequency: opts.frequency !== undefined,
    hasEnvelope: opts.envelope !== undefined,
    hasCfg: opts.cfg !== undefined,
  };
}

export function makeAluImm(op: AluOp, imm: number, regIn: number, regOut: number): AluInstr {
  return {
    kind: InstrKind.Alu,
    op,
    isImmediate: true,
    regIn0: 0,
    regIn1: regIn,
    regOut,
    immediate: imm,
  };
}

export function makeAluReg(op: AluOp, r0: number, r1: number, rOut: number): AluInstr {
  return {
    kind: InstrKind.Alu,
    op,
    isImmediate: false,
    regIn0: r0,
    regIn1: r1,
    regOut: rOut,
    immediate: 0,
  };
}

export function makeLoad(reg: number, value: number): AluInstr {
  return makeAluImm(AluOp.ID0, value, 0, reg);
}

export function makeJump(target: number): JumpInstr {
  return {
    kind: InstrKind.Jump,
    isConditional: false,
    isFproc: false,
    isImmediate: false,
    condition: AluOp.ID0,
    regIn0: 0,
    regIn1: 0,
    immediate: 0,
    targetAddr: target,
    fprocId: 0,
  };
}

export function makeJumpCondImm(
  cond: AluOp, imm: number, reg: number, target: number,
): JumpInstr {
  return {
    kind: InstrKind.Jump,
    isConditional: true,
    isFproc: false,
    isImmediate: true,
    condition: cond,
    regIn0: 0,
    regIn1: reg,
    immediate: imm,
    targetAddr: target,
    fprocId: 0,
  };
}

export function makeIncQclk(cycles: number): TimingInstr {
  return { kind: InstrKind.Timing, isImmediate: true, cycles, reg: 0 };
}

export function makeIncQclkReg(reg: number): TimingInstr {
  return { kind: InstrKind.Timing, isImmediate: false, cycles: 0, reg };
}

export function makeSync(barrierId = 0): SyncInstr {
  return { kind: InstrKind.Sync, barrierId };
}

export function makeDone(): DoneInstr {
  return { kind: InstrKind.Done };
}

export function makeMul(dst: number, src0: number, src1: number): MulInstr {
  return { kind: InstrKind.Mul, regIn0: src0, regIn1: src1, regOut: dst };
}

export function makeLut(dst: number, src: number, tableId: number): LutInstr {
  return { kind: InstrKind.Lut, regIn: src, regOut: dst, tableId };
}

export function makeFprocLoad(reg: number, fprocId: number): FprocInstr {
  return {
    kind: InstrKind.Fproc,
    op: AluOp.ID0,
    isImmediate: false,
    regIn: 0,
    regOut: reg,
    fprocId,
    immediate: 0,
  };
}

export function makeJumpFproc(
  cond: AluOp, imm: number, target: number, fprocId: number,
): JumpInstr {
  return {
    kind: InstrKind.Jump,
    isConditional: true,
    isFproc: true,
    isImmediate: true,
    condition: cond,
    regIn0: 0,
    regIn1: 0,
    immediate: imm,
    targetAddr: target,
    fprocId,
  };
}

export function makeIdle(endTime: number): IdleInstr {
  return { kind: InstrKind.Idle, endTime };
}

export function makePulseReset(): PulseResetInstr {
  return { kind: InstrKind.PulseReset };
}

// ============================================================================
// Encoding Helpers (match qubic.h conversion functions)
// ============================================================================

export function ampFromFloat(amp: number): number {
  return Math.round(Math.max(-1, Math.min(1, amp)) * HW.AMPLITUDE_MAX);
}

export function phaseFromRad(rad: number): number {
  const TWO_PI = 2 * Math.PI;
  let norm = rad % TWO_PI;
  if (norm < 0) norm += TWO_PI;
  return Math.round((norm / TWO_PI) * HW.PHASE_MAX) & HW.PHASE_MAX;
}

export function envWord(address: number, duration: number): number {
  return ((duration & 0xFFF) << 12) | (address & 0xFFF);
}

export function envAddress(word: number): number {
  return word & 0xFFF;
}

export function envDuration(word: number): number {
  return (word >> 12) & 0xFFF;
}

// ============================================================================
// Binary Decoder (Phase 11.2)
// ============================================================================

export function decodeInstruction(lo: bigint, hi: bigint): QubicInstruction {
  const bit = (val: bigint, pos: number) => Number((val >> BigInt(pos)) & 1n);
  const field = (val: bigint, pos: number, width: number) =>
    Number((val >> BigInt(pos)) & ((1n << BigInt(width)) - 1n));

  const opHi = field(hi, 59, 5);
  const isPulseSpace = (opHi & 0x10) !== 0;

  if (isPulseSpace) {
    const trigger = bit(hi, 57) === 1;
    const cmdTime = field(lo, 0, 32);
    const amplitude = field(lo, 32, 16);
    const phase = field(lo, 48, 17);
    const frequency = field(hi, 0, 9);
    const envelope = field(hi, 9, 24);
    const cfg = field(hi, 33, 4);
    const hasAmplitude = bit(hi, 37) === 1;
    const hasPhase = bit(hi, 38) === 1;
    const hasFrequency = bit(hi, 39) === 1;
    const hasEnvelope = bit(hi, 40) === 1;
    const hasCfg = bit(hi, 41) === 1;

    switch (opHi) {
      case 0x14: return { kind: InstrKind.Done };
      case 0x16: return { kind: InstrKind.PulseReset };
      case 0x18: return { kind: InstrKind.Idle, endTime: cmdTime };
      case 0x0E: return { kind: InstrKind.Sync, barrierId: field(lo, 0, 8) };
      case 0x1A: return { kind: InstrKind.Mul, regIn0: field(lo, 0, 4), regIn1: field(lo, 4, 4), regOut: field(lo, 8, 4) };
      case 0x1C: return { kind: InstrKind.Lut, regIn: field(lo, 0, 4), regOut: field(lo, 4, 4), tableId: field(lo, 8, 3) };
      default:
        return {
          kind: InstrKind.Pulse, trigger, cmdTime, amplitude, phase, frequency,
          envelope, cfg, hasAmplitude, hasPhase, hasFrequency, hasEnvelope, hasCfg,
        };
    }
  }

  const opFull = field(hi, 56, 8);
  const baseOp = (opFull >> 3) & 0x1F;
  const aluOp = opFull & 0x7;
  const regOut = field(hi, 48, 4);
  const regIn0 = field(hi, 44, 4);
  const regIn1 = field(hi, 40, 4);
  const immediate = field(lo, 0, 32);
  const targetAddr = field(lo, 32, 16);

  if (baseOp === 0x02 || baseOp === 0x03) {
    return { kind: InstrKind.Alu, op: aluOp as AluOp, isImmediate: baseOp === 0x02, regIn0, regIn1, regOut, immediate };
  }
  if (baseOp === 0x04) {
    return { kind: InstrKind.Jump, isConditional: false, isFproc: false, isImmediate: false, condition: AluOp.ID0, regIn0: 0, regIn1: 0, immediate: 0, targetAddr, fprocId: 0 };
  }
  if (baseOp === 0x06 || baseOp === 0x07) {
    return { kind: InstrKind.Jump, isConditional: true, isFproc: false, isImmediate: baseOp === 0x06, condition: aluOp as AluOp, regIn0, regIn1, immediate, targetAddr, fprocId: 0 };
  }
  if (baseOp === 0x08 || baseOp === 0x09) {
    return { kind: InstrKind.Fproc, op: aluOp as AluOp, isImmediate: baseOp === 0x08, regIn: regIn1, regOut, fprocId: field(hi, 36, 4), immediate };
  }
  if (baseOp === 0x0A || baseOp === 0x0B) {
    return { kind: InstrKind.Jump, isConditional: true, isFproc: true, isImmediate: baseOp === 0x0A, condition: aluOp as AluOp, regIn0, regIn1, immediate, targetAddr, fprocId: field(hi, 36, 4) };
  }
  if (baseOp === 0x0C || baseOp === 0x0D) {
    return { kind: InstrKind.Timing, isImmediate: baseOp === 0x0C, cycles: immediate, reg: regIn1 };
  }

  return { kind: InstrKind.Done };
}

// ============================================================================
// Disassembly (human-readable instruction mnemonic)
// ============================================================================

const ALU_OP_NAMES: Record<number, string> = {
  [AluOp.ID0]: "id0",
  [AluOp.ADD]: "add",
  [AluOp.SUB]: "sub",
  [AluOp.EQ]: "eq",
  [AluOp.LT]: "lt",
  [AluOp.GT]: "gt",
  [AluOp.ID1]: "id1",
  [AluOp.ZERO]: "zero",
};

export function disassemble(instr: QubicInstruction): string {
  switch (instr.kind) {
    case InstrKind.Pulse: {
      const parts = [`pulse${instr.trigger ? "_trig" : ""} t=${instr.cmdTime}`];
      if (instr.hasAmplitude) parts.push(`amp=${instr.amplitude}`);
      if (instr.hasPhase) parts.push(`ph=${instr.phase}`);
      if (instr.hasFrequency) parts.push(`freq=${instr.frequency}`);
      if (instr.hasEnvelope) parts.push(`env=${envAddress(instr.envelope)}:${envDuration(instr.envelope)}`);
      if (instr.hasCfg) parts.push(`cfg=${instr.cfg}`);
      return parts.join(" ");
    }
    case InstrKind.Alu: {
      const op = ALU_OP_NAMES[instr.op] ?? `op${instr.op}`;
      if (instr.op === AluOp.ID0 && instr.isImmediate)
        return `load r${instr.regOut}, ${instr.immediate}`;
      if (instr.isImmediate)
        return `${op} r${instr.regOut}, r${instr.regIn1}, ${instr.immediate}`;
      return `${op} r${instr.regOut}, r${instr.regIn0}, r${instr.regIn1}`;
    }
    case InstrKind.Jump: {
      if (!instr.isConditional) return `jump @${instr.targetAddr}`;
      const cond = ALU_OP_NAMES[instr.condition] ?? `c${instr.condition}`;
      if (instr.isFproc)
        return `jump_fproc ${cond} fproc[${instr.fprocId}], ${instr.immediate}, @${instr.targetAddr}`;
      if (instr.isImmediate)
        return `jump_cond ${cond} r${instr.regIn1}, ${instr.immediate}, @${instr.targetAddr}`;
      return `jump_cond ${cond} r${instr.regIn0}, r${instr.regIn1}, @${instr.targetAddr}`;
    }
    case InstrKind.Timing:
      return instr.isImmediate
        ? `inc_qclk ${instr.cycles}`
        : `inc_qclk r${instr.reg}`;
    case InstrKind.Fproc:
      return `fproc_load r${instr.regOut}, fproc[${instr.fprocId}]`;
    case InstrKind.Sync:
      return `sync barrier=${instr.barrierId}`;
    case InstrKind.Done:
      return "done";
    case InstrKind.Mul:
      return `mul r${instr.regOut}, r${instr.regIn0}, r${instr.regIn1}`;
    case InstrKind.Lut:
      return `lut_read r${instr.regOut}, r${instr.regIn}, table=${instr.tableId}`;
    case InstrKind.Idle:
      return `idle until=${instr.endTime}`;
    case InstrKind.PulseReset:
      return "pulse_reset";
  }
}

export function explainInstruction(instr: QubicInstruction): string {
  switch (instr.kind) {
    case InstrKind.Pulse:
      return instr.trigger
        ? `Fire pulse: amplitude ${instr.amplitude}, phase ${instr.phase} at t=${instr.cmdTime}`
        : `Configure pulse parameters (no trigger)`;
    case InstrKind.Alu:
      if (instr.op === AluOp.ID0 && instr.isImmediate)
        return `Load value ${instr.immediate} into register r${instr.regOut}`;
      if (instr.op === AluOp.ADD)
        return instr.isImmediate
          ? `Add ${instr.immediate} to r${instr.regIn1}, store in r${instr.regOut}`
          : `Add r${instr.regIn0} + r${instr.regIn1}, store in r${instr.regOut}`;
      if (instr.op === AluOp.SUB)
        return instr.isImmediate
          ? `Subtract: ${instr.immediate} - r${instr.regIn1} → r${instr.regOut}`
          : `Subtract: r${instr.regIn0} - r${instr.regIn1} → r${instr.regOut}`;
      return `ALU operation ${AluOp[instr.op]} → r${instr.regOut}`;
    case InstrKind.Jump:
      if (!instr.isConditional) return `Unconditional jump to address ${instr.targetAddr}`;
      if (instr.isFproc)
        return `Jump to @${instr.targetAddr} if fproc[${instr.fprocId}] ${AluOp[instr.condition]} ${instr.immediate}`;
      return `Conditional jump to @${instr.targetAddr} (${AluOp[instr.condition]})`;
    case InstrKind.Timing:
      return instr.isImmediate
        ? `Advance quantum clock by ${instr.cycles} cycles (${instr.cycles * HW.CLOCK_PERIOD_NS}ns)`
        : `Advance quantum clock by r${instr.reg} cycles`;
    case InstrKind.Fproc:
      return `Load feedback processor result fproc[${instr.fprocId}] into r${instr.regOut}`;
    case InstrKind.Sync:
      return `Synchronization barrier ${instr.barrierId} — wait for all cores`;
    case InstrKind.Done:
      return "Program complete — core halted";
    case InstrKind.Mul:
      return `Fixed-point multiply: r${instr.regIn0} × r${instr.regIn1} → r${instr.regOut}`;
    case InstrKind.Lut:
      return `Lookup table ${instr.tableId} read at address r${instr.regIn} → r${instr.regOut}`;
    case InstrKind.Idle:
      return `Idle until QCLK reaches ${instr.endTime}`;
    case InstrKind.PulseReset:
      return "Reset pulse output on this channel";
  }
}
