/**
 * Static analysis of a QubicProgram into a renderable timeline.
 *
 * Walks each core's instruction list sequentially, tracking qclk to
 * produce time-positioned pulse events and gate annotation spans.
 * No VM execution required -- this is a straight-line analysis suitable
 * for visualization even on programs with conditional branches.
 */

import {
  type QubicProgram,
  type CoreProgram,
  type GateAnnotation,
  type EnvelopeEntry,
  InstrKind,
  HW,
  envAddress,
} from "./qubicTypes";

// ============================================================================
// Timeline Types
// ============================================================================

export interface ProgramTimeline {
  cores: CoreTimeline[];
  totalCycles: number;
  totalNs: number;
  syncBarriers: number[];
  timeUnit: "cycles" | "ns";
}

export interface CoreTimeline {
  coreId: number;
  label: string;
  pulseEvents: TimelinePulseEvent[];
  gateSpans: TimelineGateSpan[];
  totalQclk: number;
}

export interface TimelinePulseEvent {
  qclk: number;
  durationCycles: number;
  amplitude: number;
  isTrigger: boolean;
  isMeasurement: boolean;
  envelopeSamplesI?: number[];
  envelopeSamplesQ?: number[];
}

export interface TimelineGateSpan {
  startQclk: number;
  endQclk: number;
  label: string;
  gate: string;
}

// ============================================================================
// Analyzer
// ============================================================================

export function analyzeProgramTimeline(program: QubicProgram): ProgramTimeline {
  const syncBarrierSet = new Set<number>();
  const cores: CoreTimeline[] = [];

  for (let ci = 0; ci < program.corePrograms.length; ci++) {
    const coreProg = program.corePrograms[ci];
    const annotations = program.gateAnnotations?.[ci] ?? [];
    cores.push(analyzeCore(coreProg, annotations, syncBarrierSet));
  }

  const maxQclk = cores.reduce((m, c) => Math.max(m, c.totalQclk), 0);

  return {
    cores,
    totalCycles: maxQclk,
    totalNs: maxQclk * HW.CLOCK_PERIOD_NS,
    syncBarriers: [...syncBarrierSet].sort((a, b) => a - b),
    timeUnit: "cycles",
  };
}

function analyzeCore(
  coreProg: CoreProgram,
  annotations: GateAnnotation[],
  syncBarrierSet: Set<number>,
): CoreTimeline {
  const pulseEvents: TimelinePulseEvent[] = [];
  let qclk: number = HW.INITIAL_TIME_OFFSET;

  const addrToQclk = new Map<number, number>();

  for (let addr = 0; addr < coreProg.instructions.length; addr++) {
    addrToQclk.set(addr, qclk);
    const instr = coreProg.instructions[addr];

    switch (instr.kind) {
      case InstrKind.Timing:
        if (instr.isImmediate) qclk += instr.cycles;
        break;

      case InstrKind.Idle:
        qclk = Math.max(qclk, instr.endTime);
        break;

      case InstrKind.Pulse: {
        const envAddr = envAddress(instr.envelope);
        const envEntry = coreProg.envelopes.find(
          (e: EnvelopeEntry) => e.address === envAddr,
        );
        const durCycles = instr.envelope ? ((instr.envelope >> 12) & 0xFFF) : 0;

        pulseEvents.push({
          qclk: instr.cmdTime > 0 ? instr.cmdTime : qclk,
          durationCycles: durCycles || 4,
          amplitude: instr.amplitude,
          isTrigger: instr.trigger,
          isMeasurement: instr.hasCfg && instr.cfg === 1,
          envelopeSamplesI: envEntry?.samplesI,
          envelopeSamplesQ: envEntry?.samplesQ,
        });
        break;
      }

      case InstrKind.Sync:
        syncBarrierSet.add(qclk);
        break;

      default:
        break;
    }
  }

  const gateSpans: TimelineGateSpan[] = [];
  for (const ann of annotations) {
    const startQ = addrToQclk.get(ann.startAddr) ?? 0;
    const endQ = addrToQclk.get(ann.endAddr) ?? addrToQclk.get(ann.endAddr - 1) ?? startQ;
    gateSpans.push({
      startQclk: startQ,
      endQclk: Math.max(endQ, startQ + 1),
      label: ann.label,
      gate: ann.gate,
    });
  }

  return {
    coreId: coreProg.coreId,
    label: coreProg.label,
    pulseEvents,
    gateSpans,
    totalQclk: qclk,
  };
}
