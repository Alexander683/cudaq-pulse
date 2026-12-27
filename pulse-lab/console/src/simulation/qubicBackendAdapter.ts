/**
 * Wraps the existing QubicController into the generic ControllerBackend interface.
 */

import { QubicController } from "./qubicVM";
import { disassemble, HW, type QubicProgram, type QubicCoreState } from "./qubicTypes";
import type {
  ControllerBackend,
  BackendCapabilities,
  SequencerSnapshot,
} from "./controllerBackend";

export const QUBIC_CAPABILITIES: BackendCapabilities = {
  id: "qubic",
  label: "QubiC RFSoC",
  clockPeriodNs: HW.CLOCK_PERIOD_NS,
  registerCount: HW.NUM_REGISTERS,
  maxSequencers: HW.NUM_CORES,
  coreLabel: "Core",
  boardLabel: HW.RFSOC_MODEL,
  hasBlockDiagram: true,
  hasMeasurementFeedback: true,
};

export class QubicBackendAdapter implements ControllerBackend {
  private _ctrl = new QubicController();

  get capabilities(): BackendCapabilities { return QUBIC_CAPABILITIES; }
  get globalCycle(): number { return this._ctrl.globalCycle; }
  get numSequencers(): number { return this._ctrl.numCores; }
  get cores() { return this._ctrl.cores; }
  get inner(): QubicController { return this._ctrl; }

  loadProgram(program: unknown): void {
    this._ctrl.loadProgram(program as QubicProgram);
  }

  reset(): void { this._ctrl.reset(); }
  step(): boolean { return this._ctrl.step(); }
  allDone(): boolean { return this._ctrl.allDone(); }

  snapshotAll(): SequencerSnapshot[] {
    return this._ctrl.snapshotAll().map((cs) => mapQubicSnapshot(cs));
  }

  setFprocValue(coreId: number, fprocId: number, value: number): void {
    this._ctrl.setFprocValue(coreId, fprocId, value);
  }
}

function mapQubicSnapshot(cs: QubicCoreState): SequencerSnapshot {
  return {
    id: cs.coreId,
    label: `Q${cs.coreId}`,
    pc: cs.pc,
    timeRef: cs.qclk,
    done: cs.done,
    stallCycles: cs.stallCycles,
    registers: cs.registers,
    activeBlock: cs.activeBlock,
    currentInstrText: cs.currentInstr ? disassemble(cs.currentInstr) : "",
    instructions: cs.instructions.map((i) => ({ text: disassemble(i), kind: i.kind })),
    pulseTrace: cs.pulseTrace.map((p) => ({
      time: p.time,
      amplitude: p.amplitude,
      phase: p.phase,
      frequency: p.frequency,
      trigger: p.trigger,
      isMeasurement: p.channel === 1,
    })),
    syncTrace: cs.syncTrace.map((s) => ({ time: s.time, barrierId: s.barrierId })),
    envelopes: cs.envelopes.map((e) => ({
      id: e.address,
      samplesI: e.samplesI,
      samplesQ: e.samplesQ,
    })),
    lastWrittenReg: cs.lastWrittenReg,
    lastReadRegs: cs.lastReadRegs,
    extraState: { fprocValues: cs.fprocValues },
  };
}
