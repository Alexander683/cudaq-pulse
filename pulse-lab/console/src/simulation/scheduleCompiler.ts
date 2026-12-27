/**
 * PulseSchedule -> QubiC Instruction Compiler
 *
 * Mirrors the QubicBinaryEmitter MLIR pass in
 * pulse-libraries/libs/qubic/mlir/QubicBinaryEmitter.cpp
 *
 * Converts the high-level PulseSchedule (cudaq::pulse IR representation)
 * into per-core QubiC instruction programs that the VM can execute.
 */

import type { PulseSchedule, PulseSegment, DriveEvent } from "../types/pulse";
import {
  type QubicProgram,
  type CoreProgram,
  type QubicInstruction,
  type EnvelopeEntry,
  HW,
  makePulse,
  makeIncQclk,
  makeSync,
  makeDone,
  makeIdle,
  makeFprocLoad,
  ampFromFloat,
  phaseFromRad,
  envWord,
} from "./qubicTypes";

interface CoreBuilder {
  coreId: number;
  label: string;
  instructions: QubicInstruction[];
  envelopes: EnvelopeEntry[];
  envelopeNextAddr: number;
  frequencySet: Map<number, number>; // freq_ghz -> index
  qclk: number;
}

/**
 * Compile a PulseSchedule into a QubiC program.
 *
 * Strategy (matching QubicBinaryEmitter):
 * - One core per qubit (drive events grouped by qubit)
 * - DriveEvent -> PULSE_WRITE_TRIG with envelope loaded into memory
 * - Gaps between segments -> INC_QCLK
 * - Measurement segments -> PULSE + FPROC load
 * - Segment boundaries -> SYNC barriers for multi-qubit coordination
 * - End of schedule -> DONE
 */
export function compileSchedule(schedule: PulseSchedule): QubicProgram {
  const qubitSet = new Set<number>();
  for (const seg of schedule.segments) {
    for (const q of seg.affected_qubits) qubitSet.add(q);
    for (const d of seg.drives) qubitSet.add(d.qubit);
  }
  const qubits = [...qubitSet].sort((a, b) => a - b);
  if (qubits.length === 0) {
    return {
      name: "Empty Schedule",
      description: "No segments to compile",
      numCores: 0,
      corePrograms: [],
    };
  }

  const builders = new Map<number, CoreBuilder>();
  for (const q of qubits) {
    builders.set(q, {
      coreId: q,
      label: `Q${q} Drive`,
      instructions: [],
      envelopes: [],
      envelopeNextAddr: 0,
      frequencySet: new Map(),
      qclk: HW.INITIAL_TIME_OFFSET,
    });
  }

  for (let segIdx = 0; segIdx < schedule.segments.length; segIdx++) {
    const seg = schedule.segments[segIdx];
    compileSegment(seg, segIdx, builders);
  }

  const corePrograms: CoreProgram[] = [];
  for (const [, builder] of builders) {
    builder.instructions.push(makeDone());
    corePrograms.push({
      coreId: builder.coreId,
      label: builder.label,
      instructions: builder.instructions,
      envelopes: builder.envelopes,
      frequencyTable: [...builder.frequencySet.keys()].map((f) =>
        Math.round(f * 1000),
      ),
    });
  }

  return {
    name: "Compiled Schedule",
    description: `${schedule.segments.length} segments, ${qubits.length} qubits`,
    numCores: qubits.length,
    corePrograms,
  };
}

function compileSegment(
  seg: PulseSegment,
  segIdx: number,
  builders: Map<number, CoreBuilder>,
): void {
  const affectedCores = new Set<number>();

  for (const drive of seg.drives) {
    const builder = builders.get(drive.qubit);
    if (!builder) continue;
    affectedCores.add(drive.qubit);
    compileDriveEvent(drive, builder, segIdx);
  }

  if (seg.is_measurement) {
    const builder = builders.get(seg.measurement_qubit);
    if (builder) {
      affectedCores.add(seg.measurement_qubit);
      compileMeasurement(seg, builder, segIdx);
    }
  }

  const IDLE_THRESHOLD = 1000;

  for (const [, builder] of builders) {
    const advance = seg.duration_samples;
    if (advance > 0) {
      const instr = advance > IDLE_THRESHOLD
        ? makeIdle(builder.qclk + advance)
        : makeIncQclk(advance);
      Object.assign(instr, { sourceSegmentIndex: segIdx });
      builder.instructions.push(instr);
      builder.qclk += advance;
    }
  }

  // SYNC barrier between segments when multiple cores are active
  if (builders.size > 1) {
    for (const [, builder] of builders) {
      builder.instructions.push(makeSync(segIdx & 0xFF));
    }
  }
}

function compileDriveEvent(drive: DriveEvent, builder: CoreBuilder, segIdx: number): void {
  let freqIdx = builder.frequencySet.get(drive.frequency_ghz);
  if (freqIdx === undefined) {
    freqIdx = builder.frequencySet.size;
    builder.frequencySet.set(drive.frequency_ghz, freqIdx);
  }

  let envWordVal = 0;
  if (drive.envelope_i && drive.envelope_i.length > 0) {
    const addr = builder.envelopeNextAddr;
    const samplesQ = drive.amplitude_q_ghz
      ? drive.envelope_i.map((v) => v * (drive.amplitude_q_ghz / drive.amplitude_ghz))
      : drive.envelope_q ? [...drive.envelope_q] : Array(drive.envelope_i.length).fill(0);
    const entry: EnvelopeEntry = {
      address: addr,
      samplesI: [...drive.envelope_i],
      samplesQ,
    };
    builder.envelopes.push(entry);
    const durationCycles = Math.ceil(drive.duration_samples / HW.DAC_SAMPLES_PER_CLK);
    envWordVal = envWord(addr, durationCycles);
    builder.envelopeNextAddr = addr + drive.envelope_i.length;
  }

  const amplitude = ampFromFloat(drive.amplitude_ghz);
  const phase = phaseFromRad(drive.phase_offset);

  const instr = makePulse({
    trigger: true,
    cmdTime: drive.start_sample,
    amplitude,
    phase,
    frequency: freqIdx,
    envelope: envWordVal || undefined,
    cfg: 0,
  });
  Object.assign(instr, { sourceSegmentIndex: segIdx });
  builder.instructions.push(instr);
}

function compileMeasurement(seg: PulseSegment, builder: CoreBuilder, segIdx: number): void {
  const readoutDuration = Math.ceil(seg.duration_samples / HW.DAC_SAMPLES_PER_CLK);
  const addr = builder.envelopeNextAddr;
  const readoutEnv: EnvelopeEntry = {
    address: addr,
    samplesI: Array(readoutDuration * HW.DAC_SAMPLES_PER_CLK).fill(1.0),
    samplesQ: Array(readoutDuration * HW.DAC_SAMPLES_PER_CLK).fill(0),
  };
  builder.envelopes.push(readoutEnv);
  builder.envelopeNextAddr = addr + readoutEnv.samplesI.length;

  const pulseInstr = makePulse({
    trigger: true,
    cmdTime: 0,
    amplitude: ampFromFloat(0.5),
    phase: phaseFromRad(0),
    frequency: builder.frequencySet.size,
    envelope: envWord(addr, readoutDuration),
    cfg: 1,
  });
  Object.assign(pulseInstr, { sourceSegmentIndex: segIdx });
  builder.instructions.push(pulseInstr);

  const fprocInstr = makeFprocLoad(15, seg.measurement_qubit);
  Object.assign(fprocInstr, { sourceSegmentIndex: segIdx });
  builder.instructions.push(fprocInstr);
}
