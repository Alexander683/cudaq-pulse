/**
 * QubiC Behavioral Simulator
 *
 * TypeScript implementation of the QubiC distributed processor.
 * Faithfully models the RTL in pulse-libraries/rtl/distributed_processor/
 * at a behavioral (cycle-approximate) level.
 *
 * Each QubicCore mirrors one proc.sv instance:
 *   - Instruction memory + PC
 *   - Register file (16 x 32-bit)
 *   - ALU (add, sub, compare, identity, zero)
 *   - Fixed-point MUL
 *   - LUT BRAM read
 *   - QCLK (quantum timing reference)
 *   - Pulse interface (trace output)
 *   - FPROC interface (measurement feedback stub)
 *   - Sync barrier
 */

import {
  type QubicInstruction,
  type QubicCoreState,
  type QubicPulseEvent,
  type QubicFprocEvent,
  type QubicSyncEvent,
  type QubicProgram,
  type CoreProgram,
  type EnvelopeEntry,
  type ActiveBlock,
  type IdleInstr,
  type PulseResetInstr,
  InstrKind,
  AluOp,
  HW,
  envAddress,
  envDuration,
} from "./qubicTypes";

// ============================================================================
// Single Core
// ============================================================================

export class QubicCore {
  readonly id: number;
  private _pc = 0;
  private _qclk = HW.INITIAL_TIME_OFFSET;
  private _regs = new Int32Array(HW.NUM_REGISTERS);
  private _done = false;
  private _stallCycles = 0;
  private _instructions: QubicInstruction[] = [];
  private _envelopes: EnvelopeEntry[] = [];
  private _freqTable: number[] = [];
  private _lutTables: Int32Array[] = [];
  private _pulseTrace: QubicPulseEvent[] = [];
  private _fprocTrace: QubicFprocEvent[] = [];
  private _syncTrace: QubicSyncEvent[] = [];
  private _fprocValues = new Map<number, number>();
  private _lastWrittenReg = -1;
  private _lastReadRegs: number[] = [];
  private _activeBlock: ActiveBlock = "idle";
  private _currentInstr: QubicInstruction | null = null;
  private _totalCycles = 0;
  private _syncWaiting = false;
  private _syncBarrierId = -1;

  constructor(id: number) {
    this.id = id;
    for (let i = 0; i < HW.NUM_LUT_TABLES; i++) {
      this._lutTables.push(new Int32Array(HW.LUT_ENTRIES));
    }
  }

  // ---- Loading ----

  loadProgram(prog: CoreProgram): void {
    this._instructions = [...prog.instructions];
    this._envelopes = [...prog.envelopes];
    this._freqTable = [...prog.frequencyTable];
    if (prog.initialRegisters) {
      for (let i = 0; i < Math.min(prog.initialRegisters.length, HW.NUM_REGISTERS); i++) {
        this._regs[i] = prog.initialRegisters[i];
      }
    }
  }

  reset(): void {
    this._pc = 0;
    this._qclk = HW.INITIAL_TIME_OFFSET;
    this._regs.fill(0);
    this._done = false;
    this._stallCycles = 0;
    this._pulseTrace = [];
    this._fprocTrace = [];
    this._syncTrace = [];
    this._lastWrittenReg = -1;
    this._lastReadRegs = [];
    this._activeBlock = "idle";
    this._currentInstr = null;
    this._totalCycles = 0;
    this._syncWaiting = false;
    this._syncBarrierId = -1;
  }

  // ---- Execution ----

  step(): boolean {
    if (this._done) return false;

    if (this._syncWaiting) {
      this._activeBlock = "sync";
      this._totalCycles++;
      return true;
    }

    if (this._stallCycles > 0) {
      this._stallCycles--;
      this._totalCycles++;
      return true;
    }

    if (this._pc >= this._instructions.length) {
      this._done = true;
      this._activeBlock = "done";
      return false;
    }

    this._activeBlock = "fetch";
    const instr = this._instructions[this._pc];
    this._currentInstr = instr;
    this._lastWrittenReg = -1;
    this._lastReadRegs = [];

    this._executeInstruction(instr);
    this._totalCycles++;
    return !this._done;
  }

  private _executeInstruction(instr: QubicInstruction): void {
    switch (instr.kind) {
      case InstrKind.Pulse:
        this._execPulse(instr);
        break;
      case InstrKind.Alu:
        this._execAlu(instr);
        break;
      case InstrKind.Jump:
        this._execJump(instr);
        break;
      case InstrKind.Timing:
        this._execTiming(instr);
        break;
      case InstrKind.Fproc:
        this._execFproc(instr);
        break;
      case InstrKind.Sync:
        this._execSync(instr);
        break;
      case InstrKind.Done:
        this._done = true;
        this._activeBlock = "done";
        break;
      case InstrKind.Mul:
        this._execMul(instr);
        break;
      case InstrKind.Lut:
        this._execLut(instr);
        break;
      case InstrKind.Idle: {
        this._activeBlock = "idle";
        const stallTime = instr.endTime - this._qclk;
        if (stallTime > 0) this._stallCycles = stallTime;
        this._pc++;
        break;
      }
      case InstrKind.PulseReset:
        this._activeBlock = "pulse_iface";
        this._pulseTrace.push({
          time: this._qclk,
          amplitude: 0,
          phase: 0,
          frequency: 0,
          envelope: 0,
          coreId: this.id,
          channel: 0,
          trigger: false,
        });
        this._pc++;
        break;
    }
  }

  private _execPulse(instr: QubicInstruction & { kind: InstrKind.Pulse }): void {
    this._activeBlock = "pulse_iface";
    const event: QubicPulseEvent = {
      time: instr.cmdTime,
      amplitude: instr.hasAmplitude ? instr.amplitude : 0,
      phase: instr.hasPhase ? instr.phase : 0,
      frequency: instr.hasFrequency ? instr.frequency : 0,
      envelope: instr.hasEnvelope ? instr.envelope : 0,
      coreId: this.id,
      channel: instr.hasCfg ? instr.cfg : 0,
      trigger: instr.trigger,
    };
    this._pulseTrace.push(event);
    this._pc++;
  }

  private _execAlu(instr: QubicInstruction & { kind: InstrKind.Alu }): void {
    this._activeBlock = "alu";
    const a = instr.isImmediate ? instr.immediate : this._readReg(instr.regIn0);
    const b = this._readReg(instr.regIn1);

    if (!instr.isImmediate) this._lastReadRegs.push(instr.regIn0);
    this._lastReadRegs.push(instr.regIn1);

    const result = this._aluCompute(instr.op, a, b);
    this._writeReg(instr.regOut, result);
    this._stallCycles = HW.ALU_INSTR_CYCLES - 1;
    this._pc++;
  }

  private _execJump(instr: QubicInstruction & { kind: InstrKind.Jump }): void {
    this._activeBlock = "jump";

    if (!instr.isConditional) {
      this._pc = instr.targetAddr;
      return;
    }

    let take = false;

    if (instr.isFproc) {
      const fprocVal = this._fprocValues.get(instr.fprocId) ?? 0;
      take = this._aluCondition(instr.condition, fprocVal, instr.immediate);
    } else if (instr.isImmediate) {
      const regVal = this._readReg(instr.regIn1);
      this._lastReadRegs.push(instr.regIn1);
      take = this._aluCondition(instr.condition, regVal, instr.immediate);
    } else {
      const r0 = this._readReg(instr.regIn0);
      const r1 = this._readReg(instr.regIn1);
      this._lastReadRegs.push(instr.regIn0, instr.regIn1);
      take = this._aluCondition(instr.condition, r0, r1);
    }

    this._stallCycles = HW.JUMP_COND_CYCLES - 1;
    this._pc = take ? instr.targetAddr : this._pc + 1;
  }

  private _execTiming(instr: QubicInstruction & { kind: InstrKind.Timing }): void {
    this._activeBlock = "qclk";
    const cycles = instr.isImmediate ? instr.cycles : this._readReg(instr.reg);
    if (!instr.isImmediate) this._lastReadRegs.push(instr.reg);
    this._qclk += cycles;
    this._pc++;
  }

  private _execFproc(instr: QubicInstruction & { kind: InstrKind.Fproc }): void {
    this._activeBlock = "fproc";
    const fprocVal = this._fprocValues.get(instr.fprocId) ?? 0;
    this._fprocTrace.push({
      time: this._qclk,
      result: fprocVal,
      fprocId: instr.fprocId,
      coreId: this.id,
    });

    if (instr.isImmediate) {
      const result = this._aluCompute(instr.op, instr.immediate, fprocVal);
      this._writeReg(instr.regOut, result);
    } else {
      const regVal = this._readReg(instr.regIn);
      this._lastReadRegs.push(instr.regIn);
      const result = this._aluCompute(instr.op, regVal, fprocVal);
      this._writeReg(instr.regOut, result);
    }
    this._stallCycles = HW.FPROC_LATENCY - 1;
    this._pc++;
  }

  private _execSync(instr: QubicInstruction & { kind: InstrKind.Sync }): void {
    this._activeBlock = "sync";
    this._syncTrace.push({
      time: this._qclk,
      coreMask: 0xFFFF,
      barrierId: instr.barrierId,
    });
    this._syncWaiting = true;
    this._syncBarrierId = instr.barrierId;
  }

  private _execMul(instr: QubicInstruction & { kind: InstrKind.Mul }): void {
    this._activeBlock = "mul";
    const a = this._readReg(instr.regIn0);
    const b = this._readReg(instr.regIn1);
    this._lastReadRegs.push(instr.regIn0, instr.regIn1);
    // Q16.16 fixed-point multiply
    const result = Math.trunc((a * b) / 65536) | 0;
    this._writeReg(instr.regOut, result);
    this._stallCycles = HW.MUL_INSTR_CYCLES - 1;
    this._pc++;
  }

  private _execLut(instr: QubicInstruction & { kind: InstrKind.Lut }): void {
    this._activeBlock = "lut";
    const addr = this._readReg(instr.regIn) & 0xFF;
    this._lastReadRegs.push(instr.regIn);
    const tableId = instr.tableId & 0x7;
    const value = this._lutTables[tableId][addr];
    this._writeReg(instr.regOut, value);
    this._stallCycles = HW.LUT_INSTR_CYCLES - 1;
    this._pc++;
  }

  // ---- ALU helpers ----

  private _aluCompute(op: AluOp, a: number, b: number): number {
    switch (op) {
      case AluOp.ID0:  return a;
      case AluOp.ADD:  return (a + b) | 0;
      case AluOp.SUB:  return (a - b) | 0;
      case AluOp.EQ:   return a === b ? 1 : 0;
      case AluOp.LT:   return a < b ? 1 : 0;
      case AluOp.GT:   return a > b ? 1 : 0;
      case AluOp.ID1:  return b;
      case AluOp.ZERO: return 0;
    }
  }

  private _aluCondition(op: AluOp, a: number, b: number): boolean {
    return this._aluCompute(op, a, b) !== 0;
  }

  // ---- Register access ----

  private _readReg(index: number): number {
    return this._regs[index & 0xF];
  }

  private _writeReg(index: number, value: number): void {
    const idx = index & 0xF;
    this._regs[idx] = value;
    this._lastWrittenReg = idx;
  }

  // ---- FPROC stubs ----

  setFprocValue(id: number, value: number): void {
    this._fprocValues.set(id, value);
  }

  // ---- State snapshot ----

  snapshot(): QubicCoreState {
    return {
      coreId: this.id,
      pc: this._pc,
      qclk: this._qclk,
      registers: new Int32Array(this._regs),
      done: this._done,
      stallCycles: this._stallCycles,
      instructions: this._instructions,
      envelopes: this._envelopes,
      frequencyTable: this._freqTable,
      lutTables: this._lutTables.map((t) => new Int32Array(t)),
      pulseTrace: [...this._pulseTrace],
      fprocTrace: [...this._fprocTrace],
      syncTrace: [...this._syncTrace],
      lastWrittenReg: this._lastWrittenReg,
      lastReadRegs: [...this._lastReadRegs],
      activeBlock: this._activeBlock,
      currentInstr: this._currentInstr,
      fprocValues: Object.fromEntries(this._fprocValues),
    };
  }

  get pc(): number { return this._pc; }
  get qclk(): number { return this._qclk; }
  get done(): boolean { return this._done; }
  get totalCycles(): number { return this._totalCycles; }
  get syncWaiting(): boolean { return this._syncWaiting; }
  get syncBarrierId(): number { return this._syncBarrierId; }

  releaseSyncBarrier(): void {
    this._syncWaiting = false;
    this._syncBarrierId = -1;
    this._pc++;
  }
  get pulseTrace(): readonly QubicPulseEvent[] { return this._pulseTrace; }
  get instructions(): readonly QubicInstruction[] { return this._instructions; }
  get envelopes(): readonly EnvelopeEntry[] { return this._envelopes; }

  getReg(index: number): number { return this._regs[index & 0xF]; }

  getEnvelopeSamples(address: number): { i: number[]; q: number[] } | null {
    const entry = this._envelopes.find((e) => e.address === address);
    if (!entry) return null;
    return { i: entry.samplesI, q: entry.samplesQ };
  }
}

// ============================================================================
// Multi-Core Controller (the full QubiC system)
// ============================================================================

export class QubicController {
  private _cores: QubicCore[] = [];
  private _program: QubicProgram | null = null;
  private _globalCycle = 0;

  get cores(): readonly QubicCore[] { return this._cores; }
  get numCores(): number { return this._cores.length; }
  get globalCycle(): number { return this._globalCycle; }
  get program(): QubicProgram | null { return this._program; }

  loadProgram(program: QubicProgram): void {
    this._program = program;
    this._cores = [];
    for (const coreProg of program.corePrograms) {
      const core = new QubicCore(coreProg.coreId);
      core.loadProgram(coreProg);
      this._cores.push(core);
    }
    this._globalCycle = 0;
  }

  reset(): void {
    this._globalCycle = 0;
    if (this._program) {
      for (let i = 0; i < this._cores.length; i++) {
        this._cores[i].reset();
        this._cores[i].loadProgram(this._program.corePrograms[i]);
      }
    } else {
      for (const core of this._cores) core.reset();
    }
  }

  step(): boolean {
    let anyActive = false;
    for (const core of this._cores) {
      if (core.step()) anyActive = true;
    }

    const activeCores = this._cores.filter((c) => !c.done);
    if (activeCores.length > 0 && activeCores.every((c) => c.syncWaiting)) {
      const barrierId = activeCores[0].syncBarrierId;
      if (activeCores.every((c) => c.syncBarrierId === barrierId)) {
        for (const core of activeCores) {
          core.releaseSyncBarrier();
        }
      }
    }

    this._globalCycle++;
    return anyActive;
  }

  stepN(n: number): number {
    let executed = 0;
    for (let i = 0; i < n; i++) {
      if (!this.step()) break;
      executed++;
    }
    return executed;
  }

  allDone(): boolean {
    return this._cores.every((c) => c.done);
  }

  snapshotAll(): QubicCoreState[] {
    return this._cores.map((c) => c.snapshot());
  }

  setFprocValue(coreId: number, fprocId: number, value: number): void {
    const core = this._cores.find((c) => c.id === coreId);
    core?.setFprocValue(fprocId, value);
  }
}
