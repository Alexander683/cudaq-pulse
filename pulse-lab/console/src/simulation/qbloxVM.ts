/**
 * Qblox Q1 Sequencer Behavioral Emulator
 *
 * TypeScript port of the emulator design from
 * pulse-libraries/libs/qblox/src/runtime/backends/emulator_backend.cpp
 *
 * Models the dual pipeline: classical Q1 core dispatches to RT engine.
 */

import {
  type Q1Instruction,
  type QbloxSequencerProgram,
  type QbloxClusterProgram,
  type QbloxSequencerState,
  type QbloxPulseEvent,
  type QbloxAcquisitionEvent,
  type QbloxSyncEvent,
  Q1InstrKind,
  QBLOX_HW,
  isRtInstruction,
  disassembleQ1,
  parseQ1ASM,
} from "./qbloxTypes";
import type {
  ControllerBackend,
  BackendCapabilities,
  SequencerSnapshot,
} from "./controllerBackend";

// ============================================================================
// Single Sequencer Emulator
// ============================================================================

class Q1Sequencer {
  readonly id: number;
  readonly label: string;
  readonly moduleType: "qcm" | "qrm" | "qcm-rf" | "qrm-rf";

  private _pc = 0;
  private _timeNs = 0;
  private _done = false;
  private _regs = new Int32Array(QBLOX_HW.NUM_REGISTERS);
  private _gainI = 0;
  private _gainQ = 0;
  private _ncoFreqSteps = 0;
  private _ncoPhaseSteps = 0;
  private _waitingSync = false;
  private _waitingTrigger = false;
  private _triggerTimeoutNs = 0;
  private _classicalBlock: import("./qbloxTypes").Q1ClassicalBlock = "idle";
  private _rtBlock: import("./qbloxTypes").Q1RtBlock = "idle";

  private _condEnabled = false;
  private _condMask = 0;
  private _condOperator = 0;
  private _condElseNs = 0;
  private _latchEnabled = false;
  private _acqResults = new Map<number, number>();

  private _instructions: Q1Instruction[] = [];
  private _waveforms: QbloxSequencerProgram["waveforms"] = [];
  private _labels = new Map<string, number>();

  private _pulseEvents: QbloxPulseEvent[] = [];
  private _acqEvents: QbloxAcquisitionEvent[] = [];
  private _syncEvents: QbloxSyncEvent[] = [];
  private _syncBarrierId = 0;
  private _lastWrittenReg = -1;
  private _lastReadRegs: number[] = [];
  private _currentInstr: Q1Instruction | null = null;
  private _totalSteps = 0;
  private _rtStallNs = 0;
  private _errorState: string | null = null;
  private _errorCount = 0;

  constructor(prog: QbloxSequencerProgram) {
    this.id = prog.sequencerId;
    this.label = prog.label;
    this.moduleType = prog.moduleType;
    this._instructions = prog.instructions;
    this._waveforms = prog.waveforms;
    const parsed = parseQ1ASM(prog.q1asm);
    if (prog.instructions.length === 0) {
      this._instructions = parsed.instructions;
    }
    this._labels = parsed.labels;
  }

  get pc() { return this._pc; }
  get done() { return this._done; }
  get syncWaiting() { return this._waitingSync; }
  get timeNs() { return this._timeNs; }

  reset(): void {
    this._pc = 0;
    this._timeNs = 0;
    this._done = false;
    this._regs.fill(0);
    this._gainI = 0;
    this._gainQ = 0;
    this._ncoFreqSteps = 0;
    this._ncoPhaseSteps = 0;
    this._waitingSync = false;
    this._waitingTrigger = false;
    this._triggerTimeoutNs = 0;
    this._classicalBlock = "idle";
    this._rtBlock = "idle";
    this._condEnabled = false;
    this._condMask = 0;
    this._condOperator = 0;
    this._condElseNs = 0;
    this._latchEnabled = false;
    this._acqResults.clear();
    this._pulseEvents = [];
    this._acqEvents = [];
    this._syncEvents = [];
    this._syncBarrierId = 0;
    this._lastWrittenReg = -1;
    this._lastReadRegs = [];
    this._currentInstr = null;
    this._totalSteps = 0;
    this._rtStallNs = 0;
    this._errorState = null;
    this._errorCount = 0;
  }

  step(): boolean {
    if (this._done) return false;
    if (this._waitingSync) {
      this._totalSteps++;
      return true;
    }
    if (this._waitingTrigger) {
      this._triggerTimeoutNs -= QBLOX_HW.MIN_RT_INTERVAL_NS;
      if (this._triggerTimeoutNs <= 0) {
        this._waitingTrigger = false;
        this._pc++;
      }
      this._totalSteps++;
      return true;
    }

    if (this._rtStallNs > 0) {
      const advance = Math.min(this._rtStallNs, QBLOX_HW.MIN_RT_INTERVAL_NS);
      this._rtStallNs -= advance;
      this._timeNs += advance;
      this._advanceNco(advance);
      this._totalSteps++;
      return true;
    }

    if (this._pc >= this._instructions.length) {
      this._done = true;
      this._classicalBlock = "done";
      this._rtBlock = "done";
      return false;
    }

    const instr = this._instructions[this._pc];
    this._currentInstr = instr;
    this._lastWrittenReg = -1;
    this._lastReadRegs = [];

    if (this._condEnabled && isRtInstruction(instr.kind)) {
      const condResult = this._evaluateCondition();
      if (!condResult) {
        const skipDur = this._condElseNs > 0 ? this._condElseNs : (instr.duration ?? QBLOX_HW.MIN_RT_INTERVAL_NS);
        this._rtStallNs = skipDur;
        this._pc++;
        this._totalSteps++;
        return true;
      }
    }

    this._execute(instr);
    this._totalSteps++;
    return !this._done;
  }

  releaseSync(): void {
    this._waitingSync = false;
    this._pc++;
  }

  releaseTrigger(): void {
    this._waitingTrigger = false;
    this._triggerTimeoutNs = 0;
    this._pc++;
  }

  setAcquisitionResult(binIndex: number, value: number): void {
    this._acqResults.set(binIndex, value);
  }

  snapshot(): QbloxSequencerState {
    return {
      sequencerId: this.id,
      label: this.label,
      pc: this._pc,
      timeNs: this._timeNs,
      done: this._done,
      registers: new Int32Array(this._regs),
      gainI: this._gainI,
      gainQ: this._gainQ,
      ncoFreqSteps: this._ncoFreqSteps,
      ncoPhaseSteps: this._ncoPhaseSteps,
      classicalBlock: this._classicalBlock,
      rtBlock: this._rtBlock,
      waitingSync: this._waitingSync,
      waitingTrigger: this._waitingTrigger,
      instructions: this._instructions,
      waveforms: this._waveforms,
      pulseEvents: [...this._pulseEvents],
      acquisitionEvents: [...this._acqEvents],
      syncEvents: [...this._syncEvents],
      lastWrittenReg: this._lastWrittenReg,
      lastReadRegs: [...this._lastReadRegs],
      currentInstr: this._currentInstr,
      moduleType: this.moduleType,
      errorState: this._errorState,
      errorCount: this._errorCount,
      condEnabled: this._condEnabled,
      condMask: this._condMask,
      condOperator: this._condOperator,
      latchEnabled: this._latchEnabled,
    };
  }

  private _evaluateCondition(): boolean {
    let result = 0;
    for (const [, val] of this._acqResults) {
      result |= val;
    }
    const masked = result & this._condMask;
    switch (this._condOperator) {
      case 0: return masked !== 0;
      case 1: return masked === 0;
      default: return masked !== 0;
    }
  }

  private _setError(msg: string): void {
    this._errorState = msg;
    this._errorCount++;
  }

  private _validateDuration(dur: number | undefined): number {
    const d = dur ?? QBLOX_HW.MIN_RT_INTERVAL_NS;
    if (d < QBLOX_HW.MIN_RT_INTERVAL_NS) {
      this._setError(`Duration ${d}ns < MIN_RT_INTERVAL (${QBLOX_HW.MIN_RT_INTERVAL_NS}ns)`);
      return QBLOX_HW.MIN_RT_INTERVAL_NS;
    }
    if (d > QBLOX_HW.MAX_WAIT_IMMEDIATE) {
      this._setError(`Duration ${d}ns > MAX_WAIT_IMMEDIATE (${QBLOX_HW.MAX_WAIT_IMMEDIATE}ns)`);
      return QBLOX_HW.MAX_WAIT_IMMEDIATE;
    }
    return d;
  }

  private _validateWaveform(idx: number): boolean {
    if (idx < 0 || !this._waveforms.some((w) => w.index === idx)) {
      this._setError(`Invalid waveform index ${idx}`);
      return false;
    }
    return true;
  }

  private _execute(instr: Q1Instruction): void {
    const kind = instr.kind;

    if (!isRtInstruction(kind)) {
      this._classicalBlock = "fetch";
    }

    switch (kind) {
      case Q1InstrKind.Stop:
        this._done = true;
        this._classicalBlock = "done";
        this._rtBlock = "done";
        break;

      case Q1InstrKind.Nop:
        this._classicalBlock = "fetch";
        this._pc++;
        break;

      case Q1InstrKind.Move: {
        this._classicalBlock = "alu";
        const val = this._resolveArg(instr.args[0]);
        this._writeReg(instr.args[1] as string, val);
        this._pc++;
        break;
      }

      case Q1InstrKind.Add:
      case Q1InstrKind.Sub:
      case Q1InstrKind.And:
      case Q1InstrKind.Or:
      case Q1InstrKind.Xor: {
        this._classicalBlock = "alu";
        const a = this._resolveArg(instr.args[0]);
        const b = this._resolveArg(instr.args[1]);
        let result = 0;
        if (kind === Q1InstrKind.Add) result = (a + b) | 0;
        else if (kind === Q1InstrKind.Sub) result = (a - b) | 0;
        else if (kind === Q1InstrKind.And) result = a & b;
        else if (kind === Q1InstrKind.Or) result = a | b;
        else if (kind === Q1InstrKind.Xor) result = a ^ b;
        this._writeReg(instr.args[2] as string, result);
        this._pc++;
        break;
      }

      case Q1InstrKind.Not: {
        this._classicalBlock = "alu";
        const reg = instr.args[0] as string;
        const val = this._readReg(reg);
        this._writeReg(reg, ~val);
        this._pc++;
        break;
      }

      case Q1InstrKind.Asl:
      case Q1InstrKind.Asr: {
        this._classicalBlock = "alu";
        const src = this._resolveArg(instr.args[0]);
        const shift = this._resolveArg(instr.args[1]);
        const result = kind === Q1InstrKind.Asl ? (src << shift) | 0 : (src >> shift) | 0;
        this._writeReg(instr.args[2] as string, result);
        this._pc++;
        break;
      }

      case Q1InstrKind.Jmp: {
        this._classicalBlock = "jump";
        const target = this._resolveLabel(instr.args[0]);
        this._pc = target;
        break;
      }

      case Q1InstrKind.Jge:
      case Q1InstrKind.Jlt: {
        this._classicalBlock = "jump";
        const lhs = this._resolveArg(instr.args[0]);
        const rhs = this._resolveArg(instr.args[1]);
        const target = this._resolveLabel(instr.args[2]);
        const take = kind === Q1InstrKind.Jge ? lhs >= rhs : lhs < rhs;
        this._pc = take ? target : this._pc + 1;
        break;
      }

      case Q1InstrKind.Loop: {
        this._classicalBlock = "jump";
        const reg = instr.args[0] as string;
        const val = this._readReg(reg) - 1;
        this._writeReg(reg, val);
        const target = this._resolveLabel(instr.args[1]);
        this._pc = val > 0 ? target : this._pc + 1;
        break;
      }

      case Q1InstrKind.SetFreq:
        this._classicalBlock = "latch_param";
        this._ncoFreqSteps = this._resolveArg(instr.args[0]);
        this._pc++;
        break;

      case Q1InstrKind.SetPhDelta:
        this._classicalBlock = "latch_param";
        this._ncoPhaseSteps = (this._ncoPhaseSteps + this._resolveArg(instr.args[0])) | 0;
        this._pc++;
        break;

      case Q1InstrKind.ResetPh:
        this._classicalBlock = "latch_param";
        this._ncoPhaseSteps = 0;
        this._pc++;
        break;

      case Q1InstrKind.SetAwgGain:
        this._classicalBlock = "latch_param";
        this._gainI = this._resolveArg(instr.args[0]);
        this._gainQ = this._resolveArg(instr.args[1]);
        this._pc++;
        break;

      case Q1InstrKind.SetAwgOffs:
      case Q1InstrKind.SetMrk:
        this._classicalBlock = "latch_param";
        this._pc++;
        break;

      case Q1InstrKind.Play: {
        this._rtBlock = "play";
        const dur = this._validateDuration(instr.duration);
        const wfIdxI = typeof instr.args[0] === "number" ? instr.args[0] : 0;
        const wfIdxQ = typeof instr.args[1] === "number" ? instr.args[1] : 0;
        this._validateWaveform(wfIdxI);
        this._pulseEvents.push({
          timeNs: this._timeNs,
          gainI: this._gainI,
          gainQ: this._gainQ,
          waveformIndexI: wfIdxI,
          waveformIndexQ: wfIdxQ,
          durationNs: dur,
          ncoFreqSteps: this._ncoFreqSteps,
          ncoPhaseSteps: this._ncoPhaseSteps,
        });
        this._rtStallNs = dur;
        this._pc++;
        break;
      }

      case Q1InstrKind.Wait: {
        this._rtBlock = "wait";
        const dur = this._validateDuration(instr.duration);
        this._rtStallNs = dur;
        this._pc++;
        break;
      }

      case Q1InstrKind.WaitSync: {
        this._rtBlock = "wait_sync";
        const dur = this._validateDuration(instr.duration);
        this._syncEvents.push({
          timeNs: this._timeNs,
          durationNs: dur,
          barrierId: this._syncBarrierId++,
        });
        this._waitingSync = true;
        break;
      }

      case Q1InstrKind.WaitTrigger: {
        this._rtBlock = "trigger";
        const mask = typeof instr.args[0] === "number" ? instr.args[0] : 1;
        const timeout = typeof instr.args[1] === "number" ? instr.args[1] : 10000;
        this._waitingTrigger = true;
        this._triggerTimeoutNs = timeout;
        void mask;
        break;
      }

      case Q1InstrKind.UpdParam: {
        this._rtBlock = "upd_param";
        const dur = this._validateDuration(instr.duration);
        this._rtStallNs = dur;
        this._pc++;
        break;
      }

      case Q1InstrKind.Acquire:
      case Q1InstrKind.AcquireWeighed: {
        this._rtBlock = "acquire";
        const dur = this._validateDuration(instr.duration);
        const acqIdx = typeof instr.args[0] === "number" ? instr.args[0] : 0;
        const binIdx = instr.args.length > 2 && typeof instr.args[1] === "number" ? instr.args[1] : 0;
        this._acqEvents.push({
          timeNs: this._timeNs,
          acqIndex: acqIdx,
          binIndex: binIdx,
          durationNs: dur,
        });
        this._rtStallNs = dur;
        this._pc++;
        break;
      }

      case Q1InstrKind.SetCond: {
        this._classicalBlock = "latch_param";
        const enable = typeof instr.args[0] === "number" ? instr.args[0] : 0;
        const mask = typeof instr.args[1] === "number" ? instr.args[1] : 0;
        const op = typeof instr.args[2] === "number" ? instr.args[2] : 0;
        const elseNs = typeof instr.args[3] === "number" ? instr.args[3] : 0;
        this._condEnabled = enable !== 0;
        this._condMask = mask;
        this._condOperator = op;
        this._condElseNs = elseNs;
        const dur = instr.duration ?? 0;
        if (dur > 0) this._rtStallNs = dur;
        this._pc++;
        break;
      }

      case Q1InstrKind.SetLatchEn: {
        this._classicalBlock = "latch_param";
        const enable = typeof instr.args[0] === "number" ? instr.args[0] : 0;
        this._latchEnabled = enable !== 0;
        const dur = instr.duration ?? 0;
        if (dur > 0) this._rtStallNs = dur;
        this._pc++;
        break;
      }

      case Q1InstrKind.LatchRst: {
        this._classicalBlock = "latch_param";
        this._acqResults.clear();
        const dur = instr.duration ?? 0;
        if (dur > 0) this._rtStallNs = dur;
        this._pc++;
        break;
      }

      default:
        this._setError(`Unknown instruction kind: ${kind}`);
        this._pc++;
        break;
    }
  }

  private _advanceNco(durationNs: number): void {
    this._ncoPhaseSteps = (this._ncoPhaseSteps + this._ncoFreqSteps * durationNs / 4) | 0;
  }

  private _resolveArg(arg: number | string): number {
    if (typeof arg === "number") return arg;
    if (typeof arg === "string" && arg.startsWith("R")) {
      return this._readReg(arg);
    }
    return 0;
  }

  private _readReg(name: string): number {
    const idx = parseInt(name.slice(1), 10);
    if (idx >= 0 && idx < QBLOX_HW.NUM_REGISTERS) {
      this._lastReadRegs.push(idx);
      return this._regs[idx];
    }
    return 0;
  }

  private _writeReg(name: string, value: number): void {
    const idx = typeof name === "string" ? parseInt(name.slice(1), 10) : -1;
    if (idx >= 0 && idx < QBLOX_HW.NUM_REGISTERS) {
      this._regs[idx] = value;
      this._lastWrittenReg = idx;
    }
  }

  private _resolveLabel(arg: number | string): number {
    if (typeof arg === "number") return arg;
    const label = (arg as string).replace(/^@/, "");
    return this._labels.get(label) ?? this._pc + 1;
  }
}

// ============================================================================
// Multi-Sequencer Cluster Controller
// ============================================================================

export const QBLOX_CAPABILITIES: BackendCapabilities = {
  id: "qblox",
  label: "Qblox Cluster",
  clockPeriodNs: QBLOX_HW.GRID_TIME_NS,
  registerCount: QBLOX_HW.NUM_REGISTERS,
  maxSequencers: QBLOX_HW.CLUSTER_MAX_MODULES * QBLOX_HW.SEQUENCERS_PER_QCM,
  coreLabel: "Sequencer",
  boardLabel: QBLOX_HW.CLUSTER_MODEL,
  hasBlockDiagram: true,
  hasMeasurementFeedback: true,
};

export class QbloxClusterController implements ControllerBackend {
  private _sequencers: Q1Sequencer[] = [];
  private _program: QbloxClusterProgram | null = null;
  private _globalCycle = 0;

  get capabilities() { return QBLOX_CAPABILITIES; }
  get globalCycle() { return this._globalCycle; }
  get numSequencers() { return this._sequencers.length; }
  get cores(): readonly { pc: number; done: boolean; syncWaiting: boolean }[] {
    return this._sequencers.map((s) => ({
      pc: s.pc,
      done: s.done,
      syncWaiting: s.syncWaiting,
    }));
  }
  get program() { return this._program; }

  loadProgram(program: unknown): void {
    const prog = program as QbloxClusterProgram;
    this._program = prog;
    this._sequencers = prog.sequencerPrograms.map((sp) => new Q1Sequencer(sp));
    this._globalCycle = 0;
  }

  reset(): void {
    this._globalCycle = 0;
    if (this._program) {
      this._sequencers = this._program.sequencerPrograms.map((sp) => new Q1Sequencer(sp));
    }
  }

  step(): boolean {
    let anyActive = false;
    for (const seq of this._sequencers) {
      if (seq.step()) anyActive = true;
    }

    const active = this._sequencers.filter((s) => !s.done);
    if (active.length > 0 && active.every((s) => s.syncWaiting)) {
      for (const s of active) s.releaseSync();
    }

    this._globalCycle++;
    return anyActive;
  }

  allDone(): boolean {
    return this._sequencers.every((s) => s.done);
  }

  injectTrigger(sequencerId?: number): void {
    for (const seq of this._sequencers) {
      if (sequencerId !== undefined && seq.id !== sequencerId) continue;
      seq.releaseTrigger();
    }
  }

  setAcquisitionResult(sequencerId: number, binIndex: number, value: number): void {
    for (const seq of this._sequencers) {
      if (seq.id === sequencerId) {
        seq.setAcquisitionResult(binIndex, value);
        return;
      }
    }
  }

  snapshotAll(): SequencerSnapshot[] {
    return this._sequencers.map((seq) => {
      const st = seq.snapshot();

      const acqTimes = new Set(st.acquisitionEvents.map((a) => a.timeNs));

      return {
        id: st.sequencerId,
        label: st.label,
        pc: st.pc,
        timeRef: st.timeNs,
        done: st.done,
        stallCycles: 0,
        registers: st.registers,
        activeBlock: st.classicalBlock !== "idle" ? st.classicalBlock : st.rtBlock,
        currentInstrText: st.currentInstr ? disassembleQ1(st.currentInstr) : "",
        instructions: st.instructions.map((i) => ({ text: disassembleQ1(i), kind: i.kind })),
        pulseTrace: st.pulseEvents.map((p) => ({
          time: p.timeNs,
          amplitude: p.gainI,
          phase: p.ncoPhaseSteps,
          frequency: p.ncoFreqSteps,
          trigger: true,
          isMeasurement: acqTimes.has(p.timeNs),
        })),
        syncTrace: st.syncEvents.map((s) => ({ time: s.timeNs, barrierId: s.barrierId })),
        envelopes: st.waveforms.map((w) => ({
          id: w.name || w.index,
          samplesI: w.samplesI,
          samplesQ: w.samplesQ,
        })),
        lastWrittenReg: st.lastWrittenReg,
        lastReadRegs: st.lastReadRegs,
        extraState: {
          gainI: st.gainI,
          gainQ: st.gainQ,
          ncoFreqSteps: st.ncoFreqSteps,
          ncoPhaseSteps: st.ncoPhaseSteps,
          classicalBlock: st.classicalBlock,
          rtBlock: st.rtBlock,
          waitingSync: st.waitingSync,
          waitingTrigger: st.waitingTrigger,
          moduleType: st.moduleType,
          acquisitionEvents: st.acquisitionEvents,
          errorState: st.errorState,
          errorCount: st.errorCount,
          condEnabled: st.condEnabled,
          condMask: st.condMask,
          condOperator: st.condOperator,
          latchEnabled: st.latchEnabled,
        },
      };
    });
  }
}
