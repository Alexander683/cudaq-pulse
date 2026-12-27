/**
 * Pre-built Qblox Q1ASM programs for demo mode.
 * Each mirrors a QubiC demo program to demonstrate 1:1 parity.
 */

import {
  type QbloxClusterProgram,
  type QbloxSequencerProgram,
  type QbloxWaveformEntry,
  type GateAnnotation,
  parseQ1ASM,
} from "./qbloxTypes";
import type { ProgramBuildConfig, DemoProgramEntry } from "./qubicMockPrograms";

function gaussianWaveform(n: number, sigma: number): QbloxWaveformEntry {
  const center = (n - 1) / 2;
  const samplesI: number[] = [];
  const samplesQ: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = (i - center) / sigma;
    samplesI.push(Math.exp(-0.5 * x * x));
    samplesQ.push(0);
  }
  return { name: "gaussian", index: 0, samplesI, samplesQ };
}

function flatTopWaveform(n: number, rise: number): QbloxWaveformEntry {
  const samplesI: number[] = [];
  const samplesQ: number[] = [];
  for (let i = 0; i < n; i++) {
    let v: number;
    if (i < rise) v = 0.5 * (1 - Math.cos((Math.PI * i) / rise));
    else if (i >= n - rise) v = 0.5 * (1 - Math.cos((Math.PI * (n - 1 - i)) / rise));
    else v = 1.0;
    samplesI.push(v);
    samplesQ.push(0);
  }
  return { name: "flat_top", index: 1, samplesI, samplesQ };
}

function constantWaveform(n: number): QbloxWaveformEntry {
  return {
    name: "constant",
    index: 2,
    samplesI: Array(n).fill(1.0),
    samplesQ: Array(n).fill(0),
  };
}

function dragWaveform(n: number, sigma: number, dragCoeff: number): QbloxWaveformEntry {
  const center = (n - 1) / 2;
  const samplesI: number[] = [];
  const samplesQ: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = (i - center) / sigma;
    const gauss = Math.exp(-0.5 * x * x);
    samplesI.push(gauss);
    samplesQ.push(-dragCoeff * x * gauss / sigma);
  }
  return { name: "drag", index: 3, samplesI, samplesQ };
}

function buildSeqProg(
  seqId: number,
  label: string,
  q1asm: string,
  waveforms: QbloxWaveformEntry[],
  moduleType: "qcm" | "qrm" = "qcm",
): QbloxSequencerProgram {
  const { instructions } = parseQ1ASM(q1asm);
  return { sequencerId: seqId, label, q1asm, instructions, waveforms, moduleType };
}

// ============================================================================
// Rabi Sweep
// ============================================================================

export function buildQbloxRabiProgram(config?: ProgramBuildConfig): QbloxClusterProgram {
  const qubit = config?.qubits?.[0] ?? 0;
  const q1asm = `
          move      10, R0
loop_start:
          set_awg_gain 16384, 0
          play      0, 0, 32
          wait      200
          set_awg_gain 8192, 0
          play      0, 0, 4
          acquire   0, 0, 4
          wait      500
          loop      R0, @loop_start
          stop
`.trim();

  const ann: GateAnnotation[] = [
    { startAddr: 0, endAddr: 0, label: "Setup", gate: "LOAD" },
    { startAddr: 1, endAddr: 3, label: "Drive", gate: "Xθ" },
    { startAddr: 4, endAddr: 7, label: "Readout", gate: "M" },
    { startAddr: 8, endAddr: 8, label: "Loop", gate: "BRANCH" },
  ];

  return {
    name: "Rabi Sweep",
    description: `Rabi oscillation on Seq${qubit} (10 shots)`,
    numSequencers: 1,
    sequencerPrograms: [
      buildSeqProg(qubit, `Seq${qubit}`, q1asm, [gaussianWaveform(80, 16), constantWaveform(40)], "qrm"),
    ],
    gateAnnotations: [ann],
  };
}

// ============================================================================
// Bell State (2-sequencer)
// ============================================================================

export function buildQbloxBellProgram(config?: ProgramBuildConfig): QbloxClusterProgram {
  const qubits = config?.qubits ?? [0, 1];
  const [q0, q1] = qubits;

  const seq0asm = `
          set_awg_gain 16384, 0
          play      0, 0, 32
          wait      4
          set_awg_gain 4915, 0
          play      1, 1, 160
          wait_sync 4
          set_awg_gain 16384, 0
          play      0, 0, 4
          acquire   0, 0, 4
          wait      500
          stop
`.trim();

  const seq1asm = `
          wait      36
          wait      80
          set_awg_gain 16384, 0
          play      0, 0, 32
          wait      84
          wait_sync 4
          set_awg_gain 16384, 0
          play      0, 0, 4
          acquire   0, 0, 4
          wait      500
          stop
`.trim();

  const ann0: GateAnnotation[] = [
    { startAddr: 0, endAddr: 2, label: `X90 on Seq${q0}`, gate: "X90" },
    { startAddr: 3, endAddr: 4, label: "CR pulse", gate: "CR" },
    { startAddr: 5, endAddr: 5, label: "Sync", gate: "SYNC" },
    { startAddr: 6, endAddr: 9, label: "Readout", gate: "M" },
  ];
  const ann1: GateAnnotation[] = [
    { startAddr: 0, endAddr: 1, label: "Wait", gate: "IDLE" },
    { startAddr: 2, endAddr: 4, label: `Echo on Seq${q1}`, gate: "X" },
    { startAddr: 5, endAddr: 5, label: "Sync", gate: "SYNC" },
    { startAddr: 6, endAddr: 9, label: "Readout", gate: "M" },
  ];

  return {
    name: "Bell State",
    description: `Bell state Seq${q0}-Seq${q1}`,
    numSequencers: 2,
    sequencerPrograms: [
      buildSeqProg(q0, `Seq${q0}`, seq0asm, [dragWaveform(80, 16, 0.5), flatTopWaveform(160, 20), constantWaveform(40), gaussianWaveform(80, 16)], "qrm"),
      buildSeqProg(q1, `Seq${q1}`, seq1asm, [dragWaveform(80, 16, 0.5), constantWaveform(40), gaussianWaveform(80, 16)], "qrm"),
    ],
    gateAnnotations: [ann0, ann1],
  };
}

// ============================================================================
// T1 Measurement
// ============================================================================

export function buildQbloxT1Program(config?: ProgramBuildConfig): QbloxClusterProgram {
  const qubit = config?.qubits?.[0] ?? 0;
  const q1asm = `
          move      6, R0
          move      0, R2
          move      50, R3
loop_start:
          set_awg_gain 16384, 0
          play      0, 0, 64
          wait      R2
          wait      10
          set_awg_gain 8192, 0
          play      0, 0, 4
          acquire   0, 0, 4
          wait      500
          add       R2, R3, R2
          loop      R0, @loop_start
          stop
`.trim();

  const ann: GateAnnotation[] = [
    { startAddr: 0, endAddr: 2, label: "Setup", gate: "LOAD" },
    { startAddr: 3, endAddr: 4, label: "π Pulse", gate: "X" },
    { startAddr: 5, endAddr: 6, label: "Variable Delay", gate: "DELAY" },
    { startAddr: 7, endAddr: 10, label: "Readout", gate: "M" },
    { startAddr: 11, endAddr: 12, label: "Loop", gate: "BRANCH" },
  ];

  return {
    name: "T1 Relaxation",
    description: `T1 measurement on Seq${qubit}`,
    numSequencers: 1,
    sequencerPrograms: [
      buildSeqProg(qubit, `Seq${qubit}`, q1asm, [dragWaveform(160, 32, 0.5), constantWaveform(40)], "qrm"),
    ],
    gateAnnotations: [ann],
  };
}

// ============================================================================
// AllXY Calibration
// ============================================================================

export function buildQbloxCalXYProgram(config?: ProgramBuildConfig): QbloxClusterProgram {
  const qubit = config?.qubits?.[0] ?? 0;
  const q1asm = `
          move      4, R0
          move      0, R1
          move      8192, R2
loop_outer:
          move      4, R3
loop_inner:
          set_ph_delta 125000000
          set_awg_gain R2, 0
          play      0, 0, 40
          loop      R3, @loop_inner
          set_freq  4000000
          upd_param 4
          add       R1, R2, R1
          loop      R0, @loop_outer
          stop
`.trim();

  const ann: GateAnnotation[] = [
    { startAddr: 0, endAddr: 2, label: "Setup", gate: "LOAD" },
    { startAddr: 3, endAddr: 6, label: "Inner Loop", gate: "XY" },
    { startAddr: 7, endAddr: 10, label: "Outer Update", gate: "ALU" },
  ];

  return {
    name: "AllXY Calibration",
    description: `Nested calibration on Seq${qubit}`,
    numSequencers: 1,
    sequencerPrograms: [
      buildSeqProg(qubit, `Seq${qubit}`, q1asm, [gaussianWaveform(80, 16)], "qcm"),
    ],
    gateAnnotations: [ann],
  };
}

// ============================================================================
// Active Reset (Conditional Feedback)
// ============================================================================

export function buildQbloxActiveResetProgram(config?: ProgramBuildConfig): QbloxClusterProgram {
  const qubit = config?.qubits?.[0] ?? 0;
  const q1asm = `
          set_awg_gain 16384, 0
          play      0, 0, 32
          wait      4
          set_awg_gain 8192, 0
          play      0, 0, 4
          acquire   0, 0, 4
          wait      100
          set_cond  1, 0, 0, 4
          play      0, 0, 32
          set_cond  0, 0, 0, 0
          wait      4
          set_awg_gain 8192, 0
          play      0, 0, 4
          acquire   1, 0, 4
          wait      500
          stop
`.trim();

  const ann: GateAnnotation[] = [
    { startAddr: 0, endAddr: 2, label: "Y90", gate: "Y90" },
    { startAddr: 3, endAddr: 6, label: "Mid-circuit Meas", gate: "M" },
    { startAddr: 7, endAddr: 9, label: "Cond. X correction", gate: "X" },
    { startAddr: 10, endAddr: 14, label: "Final Readout", gate: "M" },
  ];

  return {
    name: "Active Reset",
    description: `Conditional feedback on Seq${qubit}`,
    numSequencers: 1,
    sequencerPrograms: [
      buildSeqProg(qubit, `Seq${qubit}`, q1asm, [gaussianWaveform(80, 16), constantWaveform(40)], "qrm"),
    ],
    gateAnnotations: [ann],
  };
}

// ============================================================================
// 3-Sequencer Sync
// ============================================================================

export function buildQblox3SeqSyncProgram(config?: ProgramBuildConfig): QbloxClusterProgram {
  const qubits = config?.qubits ?? [0, 1, 2];

  function makeSeq(idx: number): string {
    const phaseDelta = Math.round((idx * 120) * (1e9 / 360));
    return `
          set_ph_delta ${phaseDelta}
          set_awg_gain 16384, 0
          play      0, 0, 32
          wait_sync 4
          wait      200
          set_awg_gain 8192, 0
          play      0, 0, 4
          acquire   0, 0, 4
          wait      500
          wait_sync 4
          stop
`.trim();
  }

  const ann: GateAnnotation[] = [
    { startAddr: 0, endAddr: 2, label: "Drive", gate: "Rθ" },
    { startAddr: 3, endAddr: 3, label: "Barrier", gate: "SYNC" },
    { startAddr: 4, endAddr: 4, label: "Idle", gate: "IDLE" },
    { startAddr: 5, endAddr: 8, label: "Readout", gate: "M" },
    { startAddr: 9, endAddr: 9, label: "Final Sync", gate: "SYNC" },
  ];

  return {
    name: "3-Seq Sync",
    description: `${qubits.length}-sequencer synchronized drive + readout`,
    numSequencers: qubits.length,
    sequencerPrograms: qubits.map((q, i) =>
      buildSeqProg(q, `Seq${q}`, makeSeq(i), [gaussianWaveform(80, 16), constantWaveform(40)], "qrm"),
    ),
    gateAnnotations: qubits.map(() => ann),
  };
}

// ============================================================================
// GHZ State (N-sequencer)
// ============================================================================

export function buildQbloxGHZProgram(config?: ProgramBuildConfig): QbloxClusterProgram {
  const qubits = config?.qubits ?? [0, 1, 2, 3, 4, 5, 6, 7];
  const n = qubits.length;

  function makeSeq(qi: number): string {
    const lines: string[] = [];
    if (qi === 0) {
      lines.push("          set_awg_gain 16384, 0");
      lines.push("          play      0, 0, 32");
      lines.push("          wait      4");
    } else {
      lines.push("          wait      36");
    }

    for (let layer = 0; layer < n - 1; layer++) {
      lines.push("          wait_sync 4");
      if (layer === qi) {
        lines.push("          set_awg_gain 4915, 0");
        lines.push("          play      1, 1, 160");
        lines.push("          wait      4");
      } else if (layer === qi - 1) {
        lines.push("          wait      80");
        lines.push("          set_awg_gain 16384, 0");
        lines.push("          play      0, 0, 32");
        lines.push("          wait      84");
      } else {
        lines.push("          wait      164");
      }
    }

    lines.push("          wait_sync 4");
    lines.push("          set_awg_gain 8192, 0");
    lines.push("          play      0, 0, 4");
    lines.push("          acquire   0, 0, 4");
    lines.push("          wait      500");
    lines.push("          stop");
    return lines.join("\n");
  }

  const seqs = qubits.map((q, qi) =>
    buildSeqProg(q, `Seq${q}`, makeSeq(qi),
      [dragWaveform(80, 16, 0.5), flatTopWaveform(160, 20), constantWaveform(40), gaussianWaveform(80, 16)], "qrm"),
  );

  const annotations: GateAnnotation[][] = qubits.map((_, qi) => {
    const ann: GateAnnotation[] = [];
    let addr = 0;
    if (qi === 0) {
      ann.push({ startAddr: 0, endAddr: 2, label: `X90 Seq${qubits[qi]}`, gate: "H" });
      addr = 3;
    } else {
      ann.push({ startAddr: 0, endAddr: 0, label: "Wait", gate: "IDLE" });
      addr = 1;
    }
    for (let layer = 0; layer < n - 1; layer++) {
      ann.push({ startAddr: addr, endAddr: addr, label: `Sync ${layer}`, gate: "SYNC" });
      addr++;
      if (layer === qi) {
        ann.push({ startAddr: addr, endAddr: addr + 2, label: `CR Seq${qubits[qi]}→${qubits[qi + 1]}`, gate: "CR" });
        addr += 3;
      } else if (layer === qi - 1) {
        ann.push({ startAddr: addr, endAddr: addr + 3, label: `Echo Seq${qubits[qi]}`, gate: "X" });
        addr += 4;
      } else {
        ann.push({ startAddr: addr, endAddr: addr, label: "Idle", gate: "IDLE" });
        addr += 1;
      }
    }
    ann.push({ startAddr: addr, endAddr: addr, label: "Final Sync", gate: "SYNC" });
    ann.push({ startAddr: addr + 1, endAddr: addr + 4, label: `Readout Seq${qubits[qi]}`, gate: "M" });
    return ann;
  });

  return {
    name: `${n}-Seq GHZ`,
    description: `${n}-sequencer GHZ state via CNOT chain`,
    numSequencers: n,
    sequencerPrograms: seqs,
    gateAnnotations: annotations,
  };
}

// ============================================================================
// Demo Programs Array
// ============================================================================

export const QBLOX_DEMO_PROGRAMS: DemoProgramEntry[] = [
  { build: buildQbloxRabiProgram, label: "Rabi Sweep", qubitCount: 1, defaultQubits: [0], description: "Rabi oscillation" },
  { build: buildQbloxBellProgram, label: "Bell State", qubitCount: 2, defaultQubits: [0, 1], description: "Bell state preparation" },
  { build: buildQbloxT1Program, label: "T1 Relaxation", qubitCount: 1, defaultQubits: [0], description: "T1 measurement" },
  { build: buildQbloxCalXYProgram, label: "AllXY Calibration", qubitCount: 1, defaultQubits: [0], description: "Nested calibration" },
  { build: buildQbloxActiveResetProgram, label: "Active Reset", qubitCount: 1, defaultQubits: [0], description: "Conditional feedback" },
  { build: buildQblox3SeqSyncProgram, label: "3-Seq Sync", qubitCount: 3, defaultQubits: [0, 1, 2], description: "Multi-sequencer sync" },
  { build: buildQbloxGHZProgram, label: "GHZ State", qubitCount: 8, defaultQubits: [0, 1, 2, 3, 4, 5, 6, 7], description: "N-sequencer GHZ" },
];

export function getDefaultQbloxProgram(): QbloxClusterProgram {
  return buildQbloxRabiProgram();
}
