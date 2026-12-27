/**
 * Qblox Q1ASM -> ProgramTimeline adapter.
 *
 * Produces the generic ProgramTimeline consumed by PulseTimelineCanvas
 * from a QbloxClusterProgram.
 */

import type { ProgramTimeline, CoreTimeline, TimelinePulseEvent, TimelineGateSpan } from "./programTimeline";
import {
  type QbloxClusterProgram,
  type QbloxSequencerProgram,
  type GateAnnotation,
  Q1InstrKind,
  QBLOX_HW,
} from "./qbloxTypes";

export function analyzeQbloxTimeline(program: QbloxClusterProgram): ProgramTimeline {
  const syncBarrierSet = new Set<number>();
  const cores: CoreTimeline[] = [];

  for (let si = 0; si < program.sequencerPrograms.length; si++) {
    const seqProg = program.sequencerPrograms[si];
    const annotations = program.gateAnnotations?.[si] ?? [];
    cores.push(analyzeSequencer(seqProg, annotations, syncBarrierSet));
  }

  const maxTime = cores.reduce((m, c) => Math.max(m, c.totalQclk), 0);

  return {
    cores,
    totalCycles: maxTime,
    totalNs: maxTime,
    syncBarriers: [...syncBarrierSet].sort((a, b) => a - b),
    timeUnit: "ns",
  };
}

function analyzeSequencer(
  seqProg: QbloxSequencerProgram,
  annotations: GateAnnotation[],
  syncBarrierSet: Set<number>,
): CoreTimeline {
  const pulseEvents: TimelinePulseEvent[] = [];
  let timeNs = 0;
  const addrToTime = new Map<number, number>();

  for (let addr = 0; addr < seqProg.instructions.length; addr++) {
    addrToTime.set(addr, timeNs);
    const instr = seqProg.instructions[addr];

    switch (instr.kind) {
      case Q1InstrKind.Wait:
      case Q1InstrKind.UpdParam: {
        const dur = instr.duration ?? QBLOX_HW.MIN_RT_INTERVAL_NS;
        timeNs += dur;
        break;
      }

      case Q1InstrKind.WaitSync: {
        const dur = instr.duration ?? QBLOX_HW.MIN_RT_INTERVAL_NS;
        syncBarrierSet.add(timeNs);
        timeNs += dur;
        break;
      }

      case Q1InstrKind.Play: {
        const dur = instr.duration ?? QBLOX_HW.MIN_RT_INTERVAL_NS;
        const wfIdx = typeof instr.args[0] === "number" ? instr.args[0] : 0;
        const wf = seqProg.waveforms.find((w) => w.index === wfIdx);
        pulseEvents.push({
          qclk: timeNs,
          durationCycles: dur,
          amplitude: QBLOX_HW.GAIN_MAX,
          isTrigger: true,
          isMeasurement: false,
          envelopeSamplesI: wf?.samplesI,
          envelopeSamplesQ: wf?.samplesQ,
        });
        timeNs += dur;
        break;
      }

      case Q1InstrKind.Acquire:
      case Q1InstrKind.AcquireWeighed: {
        const dur = instr.duration ?? QBLOX_HW.MIN_RT_INTERVAL_NS;
        pulseEvents.push({
          qclk: timeNs,
          durationCycles: dur,
          amplitude: QBLOX_HW.GAIN_MAX / 2,
          isTrigger: true,
          isMeasurement: true,
        });
        timeNs += dur;
        break;
      }

      default:
        break;
    }
  }

  const gateSpans: TimelineGateSpan[] = [];
  for (const ann of annotations) {
    const startT = addrToTime.get(ann.startAddr) ?? 0;
    const endT = addrToTime.get(ann.endAddr) ?? addrToTime.get(ann.endAddr - 1) ?? startT;
    gateSpans.push({
      startQclk: startT,
      endQclk: Math.max(endT, startT + 1),
      label: ann.label,
      gate: ann.gate,
    });
  }

  return {
    coreId: seqProg.sequencerId,
    label: seqProg.label,
    pulseEvents,
    gateSpans,
    totalQclk: timeNs,
  };
}
