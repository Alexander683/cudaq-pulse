/**
 * PulseSchedule -> Qblox Q1ASM Compiler
 *
 * Mirrors the Q1ASMEmitter logic from
 * pulse-libraries/libs/qblox/mlir/Q1ASMEmitter.cpp
 */

import type { PulseSchedule, DriveEvent } from "../types/pulse";
import {
  type QbloxClusterProgram,
  type QbloxSequencerProgram,
  type QbloxWaveformEntry,
  type GateAnnotation,
  QBLOX_HW,
  parseQ1ASM,
} from "./qbloxTypes";

interface SeqBuilder {
  seqId: number;
  label: string;
  lines: string[];
  waveforms: QbloxWaveformEntry[];
  wfNextIndex: number;
  timeNs: number;
  instrCount: number;
  annotations: GateAnnotation[];
  syncBarrierId: number;
}

export function compileScheduleToQblox(
  schedule: PulseSchedule,
  sampleRateGhz?: number,
): QbloxClusterProgram {
  const rate = sampleRateGhz ?? 1.0;

  const qubitSet = new Set<number>();
  for (const seg of schedule.segments) {
    for (const q of seg.affected_qubits) qubitSet.add(q);
    for (const d of seg.drives) qubitSet.add(d.qubit);
  }
  const qubits = [...qubitSet].sort((a, b) => a - b);

  if (qubits.length === 0) {
    return {
      name: "Empty Schedule",
      description: "No segments",
      numSequencers: 0,
      sequencerPrograms: [],
    };
  }

  const builders = new Map<number, SeqBuilder>();
  for (const q of qubits) {
    builders.set(q, {
      seqId: q,
      label: `Seq${q}`,
      lines: [],
      waveforms: [],
      wfNextIndex: 0,
      timeNs: 0,
      instrCount: 0,
      annotations: [],
      syncBarrierId: 0,
    });
  }

  for (let si = 0; si < schedule.segments.length; si++) {
    const seg = schedule.segments[si];
    const segBarrierId = si & 0xFF;

    for (const drive of seg.drives) {
      const b = builders.get(drive.qubit);
      if (!b) continue;
      const startAddr = b.instrCount;
      compileDrive(drive, b, rate);
      b.annotations.push({
        startAddr,
        endAddr: b.instrCount,
        label: `Seg ${si}: Drive`,
        gate: drive.frequency_ghz > 0 ? "Rθ" : "IDLE",
      });
    }

    if (seg.is_measurement) {
      const b = builders.get(seg.measurement_qubit);
      if (b) {
        const startAddr = b.instrCount;
        const roWfIdx = b.wfNextIndex++;
        const roSamples = 200;
        b.waveforms.push({
          name: `readout_${si}`,
          index: roWfIdx,
          samplesI: Array(roSamples).fill(1.0),
          samplesQ: Array(roSamples).fill(0),
        });
        b.lines.push(`          set_awg_gain 16384, 0`);
        b.lines.push(`          play      ${roWfIdx}, ${roWfIdx}, 4`);
        b.lines.push(`          acquire   0, ${si}, 4`);
        b.instrCount += 3;
        b.annotations.push({
          startAddr,
          endAddr: b.instrCount,
          label: `Seg ${si}: Meas`,
          gate: "M",
        });
      }
    }

    const durNs = rate !== 1.0 ? Math.round(seg.duration_samples / rate) : seg.duration_samples;
    for (const [, b] of builders) {
      if (durNs > 0) {
        b.lines.push(`          wait      ${durNs}`);
        b.timeNs += durNs;
        b.instrCount++;
      }
    }

    if (builders.size > 1) {
      for (const [, b] of builders) {
        b.lines.push(`          wait_sync ${QBLOX_HW.MIN_RT_INTERVAL_NS}`);
        b.instrCount++;
        b.syncBarrierId = segBarrierId;
      }
    }
  }

  for (const [, b] of builders) {
    b.lines.push(`          stop`);
    b.instrCount++;
  }

  const seqProgs: QbloxSequencerProgram[] = [];
  const allAnnotations: GateAnnotation[][] = [];
  for (const [, b] of builders) {
    const q1asm = b.lines.join("\n");
    const { instructions } = parseQ1ASM(q1asm);
    seqProgs.push({
      sequencerId: b.seqId,
      label: b.label,
      q1asm,
      instructions,
      waveforms: b.waveforms,
      moduleType: "qrm",
    });
    allAnnotations.push(b.annotations);
  }

  return {
    name: "Compiled Schedule",
    description: `${schedule.segments.length} segments, ${qubits.length} sequencers`,
    numSequencers: qubits.length,
    sequencerPrograms: seqProgs,
    gateAnnotations: allAnnotations,
  };
}

function compileDrive(drive: DriveEvent, builder: SeqBuilder, sampleRateGhz: number): void {
  const gain = Math.round(Math.max(-1, Math.min(1, drive.amplitude_ghz)) * QBLOX_HW.GAIN_MAX);
  const gainQ = Math.round(Math.max(-1, Math.min(1, drive.amplitude_q_ghz || 0)) * QBLOX_HW.GAIN_MAX);
  const freqSteps = Math.round(drive.frequency_ghz * 1e9 * QBLOX_HW.NCO_FREQ_STEPS_PER_HZ);

  builder.lines.push(`          set_freq  ${freqSteps}`);
  builder.lines.push(`          set_awg_gain ${gain}, ${gainQ}`);
  builder.instrCount += 2;

  let wfIdx = 0;
  if (drive.envelope_i && drive.envelope_i.length > 0) {
    wfIdx = builder.wfNextIndex++;
    builder.waveforms.push({
      name: `wf_${wfIdx}`,
      index: wfIdx,
      samplesI: [...drive.envelope_i],
      samplesQ: drive.envelope_q ? [...drive.envelope_q] : Array(drive.envelope_i.length).fill(0),
    });
  }

  const durNs = sampleRateGhz !== 1.0
    ? Math.max(Math.round(drive.duration_samples / sampleRateGhz), QBLOX_HW.MIN_RT_INTERVAL_NS)
    : Math.max(drive.duration_samples, QBLOX_HW.MIN_RT_INTERVAL_NS);
  builder.lines.push(`          play      ${wfIdx}, ${wfIdx}, ${durNs}`);
  builder.instrCount++;
}
