/**
 * Pre-built QubiC programs for demo mode.
 *
 * Each program mirrors a real calibration or gate sequence that would be
 * compiled from cudaq::pulse through the QubicBinaryEmitter.
 */

import {
  type QubicProgram,
  type CoreProgram,
  type EnvelopeEntry,
  type QubicInstruction,
  type GateAnnotation,
  AluOp,
  HW,
  makeLoad,
  makeAluImm,
  makeAluReg,
  makePulse,
  makeIncQclk,
  makeSync,
  makeDone,
  makeIdle,
  makeMul,
  makeLut,
  makeJumpCondImm,
  makeJumpFproc,
  makeFprocLoad,
  makePulseReset,
  makeIncQclkReg,
  ampFromFloat,
  phaseFromRad,
  envWord,
} from "./qubicTypes";

// ============================================================================
// Build Configuration
// ============================================================================

export interface ProgramBuildConfig {
  qubits?: number[];
}

export interface DemoProgramEntry {
  build: (config?: ProgramBuildConfig) => unknown;
  label: string;
  qubitCount: number;
  defaultQubits: number[];
  description: string;
}

// ============================================================================
// Envelope generation helpers
// ============================================================================

function gaussianEnvelope(nSamples: number, sigma: number): EnvelopeEntry {
  const center = (nSamples - 1) / 2;
  const samplesI: number[] = [];
  const samplesQ: number[] = [];
  for (let i = 0; i < nSamples; i++) {
    const x = (i - center) / sigma;
    samplesI.push(Math.exp(-0.5 * x * x));
    samplesQ.push(0);
  }
  return { address: 0, samplesI, samplesQ };
}

function dragEnvelope(nSamples: number, sigma: number, beta: number): EnvelopeEntry {
  const center = (nSamples - 1) / 2;
  const samplesI: number[] = [];
  const samplesQ: number[] = [];
  for (let i = 0; i < nSamples; i++) {
    const x = (i - center) / sigma;
    const g = Math.exp(-0.5 * x * x);
    samplesI.push(g);
    samplesQ.push(-beta * x * g);
  }
  return { address: 0, samplesI, samplesQ };
}

function flatTopEnvelope(nSamples: number, riseTime: number): EnvelopeEntry {
  const samplesI: number[] = [];
  const samplesQ: number[] = [];
  for (let i = 0; i < nSamples; i++) {
    let val: number;
    if (i < riseTime) {
      val = 0.5 * (1 - Math.cos((Math.PI * i) / riseTime));
    } else if (i >= nSamples - riseTime) {
      val = 0.5 * (1 - Math.cos((Math.PI * (nSamples - 1 - i)) / riseTime));
    } else {
      val = 1.0;
    }
    samplesI.push(val);
    samplesQ.push(0);
  }
  return { address: 0, samplesI, samplesQ };
}

function constantEnvelope(nSamples: number): EnvelopeEntry {
  return {
    address: 0,
    samplesI: Array(nSamples).fill(1.0),
    samplesQ: Array(nSamples).fill(0),
  };
}

// ============================================================================
// Rabi Oscillation Experiment
// ============================================================================

export function buildRabiProgram(config?: ProgramBuildConfig): QubicProgram {
  const qubit = config?.qubits?.[0] ?? 0;
  const nShots = 8;
  const pulseDuration = 20;

  const env0 = gaussianEnvelope(80, 16);
  env0.address = 0;

  const instrs: QubicInstruction[] = [
    // r0 = shot counter, r1 = num_shots, r2 = accumulated phase for tracking
    makeLoad(0, 0),
    makeLoad(1, nShots),
    makeLoad(2, 0),
    makeLoad(3, phaseFromRad(Math.PI / 4)),

    // --- loop_start (addr 4) ---
    // Drive pulse at fixed amplitude (Rabi: vary duration or repeat for statistics)
    makePulse({
      trigger: true,
      cmdTime: 10,
      amplitude: ampFromFloat(0.4823),
      phase: phaseFromRad(0),
      frequency: 0,
      envelope: envWord(0, pulseDuration),
      cfg: 0,
    }),
    makeIncQclk(pulseDuration + 10),

    // Readout pulse
    makePulse({
      trigger: true,
      cmdTime: 0,
      amplitude: ampFromFloat(0.5),
      phase: phaseFromRad(0),
      frequency: 1,
      envelope: envWord(0, pulseDuration),
      cfg: 1,
    }),
    makeIncQclk(pulseDuration + 50),

    // Load FPROC result (measurement)
    makeFprocLoad(4, 0),

    // Accumulate phase: r2 = r2 + r3 (tracking register, demonstrates ALU)
    makeAluReg(AluOp.ADD, 2, 3, 2),

    // Increment counter: r0 = r0 + 1
    makeAluImm(AluOp.ADD, 1, 0, 0),

    // if r0 < r1, jump to loop_start (addr 4)
    makeJumpCondImm(AluOp.LT, nShots, 0, 4),

    // Sync and done
    makeSync(0),
    makeDone(),
  ];

  const core0: CoreProgram = {
    coreId: qubit,
    label: `Q${qubit} Drive + Readout`,
    instructions: instrs,
    envelopes: [env0],
    frequencyTable: [4944, 7200],
  };

  const annotations: GateAnnotation[] = [
    { startAddr: 0, endAddr: 3, label: "Setup", gate: "LOAD" },
    { startAddr: 4, endAddr: 5, label: "Drive", gate: "Xθ" },
    { startAddr: 6, endAddr: 8, label: "Readout", gate: "M" },
    { startAddr: 9, endAddr: 11, label: "Loop Control", gate: "BRANCH" },
  ];

  return {
    name: "Rabi Oscillation",
    description: `Sweep drive amplitude to observe Rabi oscillations on Q${qubit}`,
    numCores: 1,
    corePrograms: [core0],
    gateAnnotations: [annotations],
  };
}

// ============================================================================
// Bell State (two-qubit, two cores)
// ============================================================================

export function buildBellStateProgram(config?: ProgramBuildConfig): QubicProgram {
  const qubits = config?.qubits ?? [0, 1];
  const q0 = qubits[0], q1 = qubits[1];
  const x90Duration = 20;
  const crDuration = 40;

  const dragEnv = dragEnvelope(80, 16, 0.92);
  dragEnv.address = 0;

  const flatEnv = flatTopEnvelope(160, 20);
  flatEnv.address = 100;

  const readoutEnv = constantEnvelope(40);
  readoutEnv.address = 260;

  // Core 0: Q0 drive (X90 + cross-resonance sender)
  const core0Instrs: QubicInstruction[] = [
    // X90 on Q0
    makePulse({
      trigger: true,
      cmdTime: 10,
      amplitude: ampFromFloat(0.4823),
      phase: phaseFromRad(0),
      frequency: 0,
      envelope: envWord(0, x90Duration),
      cfg: 0,
    }),
    makeIncQclk(x90Duration + 5),

    // Cross-resonance pulse (at Q1 frequency, driven from Q0 line)
    makePulse({
      trigger: true,
      cmdTime: 0,
      amplitude: ampFromFloat(0.15),
      phase: phaseFromRad(0),
      frequency: 1,
      envelope: envWord(100, crDuration),
      cfg: 0,
    }),
    makeIncQclk(crDuration + 5),

    // Sync with core 1 before readout
    makeSync(0),

    // Readout Q0
    makePulse({
      trigger: true,
      cmdTime: 0,
      amplitude: ampFromFloat(0.5),
      phase: phaseFromRad(0),
      frequency: 2,
      envelope: envWord(260, 20),
      cfg: 1,
    }),
    makeIncQclk(100),

    makeFprocLoad(0, 0),
    makeDone(),
  ];

  // Core 1: Q1 (echo pulse during CR, then readout)
  const core1Instrs: QubicInstruction[] = [
    // Wait for X90 on Q0
    makeIncQclk(x90Duration + 5),

    // X pulse on Q1 midway through CR (echo)
    makeIncQclk(crDuration / 2),
    makePulse({
      trigger: true,
      cmdTime: 0,
      amplitude: ampFromFloat(0.4823),
      phase: phaseFromRad(0),
      frequency: 0,
      envelope: envWord(0, x90Duration),
      cfg: 0,
    }),
    makeIncQclk(x90Duration + crDuration / 2 + 5),

    // Sync with core 0
    makeSync(0),

    // Readout Q1
    makePulse({
      trigger: true,
      cmdTime: 0,
      amplitude: ampFromFloat(0.5),
      phase: phaseFromRad(0),
      frequency: 1,
      envelope: envWord(260, 20),
      cfg: 1,
    }),
    makeIncQclk(100),

    makeFprocLoad(0, 1),
    makeDone(),
  ];

  const core0Ann: GateAnnotation[] = [
    { startAddr: 0, endAddr: 1, label: `X90 on Q${q0}`, gate: "X90" },
    { startAddr: 2, endAddr: 3, label: "Cross-Resonance", gate: "CR" },
    { startAddr: 4, endAddr: 4, label: "Sync", gate: "SYNC" },
    { startAddr: 5, endAddr: 7, label: `Readout Q${q0}`, gate: "M" },
  ];
  const core1Ann: GateAnnotation[] = [
    { startAddr: 0, endAddr: 1, label: "Wait for X90", gate: "IDLE" },
    { startAddr: 2, endAddr: 4, label: `Echo X on Q${q1}`, gate: "X" },
    { startAddr: 5, endAddr: 5, label: "Sync", gate: "SYNC" },
    { startAddr: 6, endAddr: 8, label: `Readout Q${q1}`, gate: "M" },
  ];

  return {
    name: "Bell State Preparation",
    description: `Prepare |Φ+⟩ Bell state using X90 + cross-resonance on Q${q0}-Q${q1}`,
    numCores: 2,
    corePrograms: [
      {
        coreId: q0,
        label: `Q${q0} Drive`,
        instructions: core0Instrs,
        envelopes: [dragEnv, flatEnv, readoutEnv],
        frequencyTable: [4944, 5100, 7200],
      },
      {
        coreId: q1,
        label: `Q${q1} Drive`,
        instructions: core1Instrs,
        envelopes: [dragEnv, readoutEnv],
        frequencyTable: [5100, 7350],
      },
    ],
    gateAnnotations: [core0Ann, core1Ann],
  };
}

// ============================================================================
// T1 Relaxation Measurement
// ============================================================================

export function buildT1Program(config?: ProgramBuildConfig): QubicProgram {
  const qubit = config?.qubits?.[0] ?? 0;
  const piDuration = 40;
  const nDelays = 6;
  const delayStep = 50;

  const piEnv = dragEnvelope(160, 32, 0.92);
  piEnv.address = 0;

  const readoutEnv = constantEnvelope(40);
  readoutEnv.address = 200;

  const instrs: QubicInstruction[] = [
    // r0 = delay counter, r1 = num delays, r2 = current delay
    makeLoad(0, 0),
    makeLoad(1, nDelays),
    makeLoad(2, 0),
    makeLoad(3, delayStep),

    // --- loop (addr 4) ---
    // Pi pulse (excite to |1⟩)
    makePulse({
      trigger: true,
      cmdTime: 10,
      amplitude: ampFromFloat(0.4823),
      phase: phaseFromRad(0),
      frequency: 0,
      envelope: envWord(0, piDuration),
      cfg: 0,
    }),
    makeIncQclk(piDuration + 5),

    // Variable delay (r2 cycles)
    makeIncQclkReg(2),
    makeIncQclk(10),

    // Readout
    makePulse({
      trigger: true,
      cmdTime: 0,
      amplitude: ampFromFloat(0.5),
      phase: phaseFromRad(0),
      frequency: 1,
      envelope: envWord(200, 20),
      cfg: 1,
    }),
    makeIncQclk(100),

    makeFprocLoad(4, 0),

    // Increment delay: r2 = r2 + r3
    makeAluReg(AluOp.ADD, 2, 3, 2),
    // Increment counter: r0 = r0 + 1
    makeAluImm(AluOp.ADD, 1, 0, 0),
    // Loop
    makeJumpCondImm(AluOp.LT, nDelays, 0, 4),

    makeSync(0),
    makeDone(),
  ];

  const annotations: GateAnnotation[] = [
    { startAddr: 0, endAddr: 3, label: "Setup", gate: "LOAD" },
    { startAddr: 4, endAddr: 5, label: "π Pulse", gate: "X" },
    { startAddr: 6, endAddr: 7, label: "Variable Delay", gate: "DELAY" },
    { startAddr: 8, endAddr: 10, label: "Readout", gate: "M" },
    { startAddr: 11, endAddr: 13, label: "Loop Control", gate: "BRANCH" },
  ];

  return {
    name: "T1 Relaxation",
    description: `Measure T1 by varying delay after pi-pulse excitation on Q${qubit}`,
    numCores: 1,
    corePrograms: [
      {
        coreId: qubit,
        label: `Q${qubit} Drive + Readout`,
        instructions: instrs,
        envelopes: [piEnv, readoutEnv],
        frequencyTable: [4944, 7200],
      },
    ],
    gateAnnotations: [annotations],
  };
}

// ============================================================================
// Calibration Routine (MUL, LUT_READ, FPROC ALU)
// ============================================================================

export function buildCalibrationProgram(config?: ProgramBuildConfig): QubicProgram {
  const qubit = config?.qubits?.[0] ?? 0;
  const nIterations = 4;
  const pulseDuration = 20;

  const env0 = gaussianEnvelope(80, 16);
  env0.address = 0;

  const instrs: QubicInstruction[] = [
    // r0 = iteration counter, r1 = limit, r2 = correction factor, r3 = scratch
    makeLoad(0, 0),
    makeLoad(1, nIterations),
    makeLoad(2, 8192),           // 0.25 in Q15 fixed-point
    makeLoad(3, 0),

    // --- loop (addr 4) ---
    // Drive pulse
    makePulse({
      trigger: true,
      cmdTime: 10,
      amplitude: ampFromFloat(0.5),
      phase: phaseFromRad(0),
      frequency: 0,
      envelope: envWord(0, pulseDuration),
      cfg: 0,
    }),
    makeIncQclk(pulseDuration + 10),

    // Readout
    makePulse({
      trigger: true,
      cmdTime: 0,
      amplitude: ampFromFloat(0.5),
      phase: phaseFromRad(0),
      frequency: 1,
      envelope: envWord(0, pulseDuration),
      cfg: 1,
    }),
    makeIncQclk(pulseDuration + 50),

    // Load measurement into r3
    makeFprocLoad(3, 0),

    // LUT lookup: r4 = lut[r3] (calibration correction table)
    makeLut(4, 3, 0),

    // Multiply measurement by correction: r5 = r3 * r2
    makeMul(5, 3, 2),

    // Accumulate: r6 = r6 + r5
    makeAluReg(AluOp.ADD, 6, 5, 6),

    // Increment counter
    makeAluImm(AluOp.ADD, 1, 0, 0),

    // Loop
    makeJumpCondImm(AluOp.LT, nIterations, 0, 4),

    makeSync(0),
    makeDone(),
  ];

  const annotations: GateAnnotation[] = [
    { startAddr: 0, endAddr: 3, label: "Setup", gate: "LOAD" },
    { startAddr: 4, endAddr: 5, label: "Drive", gate: "Xθ" },
    { startAddr: 6, endAddr: 7, label: "Readout", gate: "M" },
    { startAddr: 8, endAddr: 8, label: "FPROC Read", gate: "FPROC" },
    { startAddr: 9, endAddr: 11, label: "Cal Compute", gate: "ALU" },
    { startAddr: 12, endAddr: 13, label: "Loop Control", gate: "BRANCH" },
  ];

  return {
    name: "Calibration Routine",
    description: `LUT-based calibration with MUL correction on Q${qubit}`,
    numCores: 1,
    corePrograms: [
      {
        coreId: qubit,
        label: `Q${qubit} Cal Core`,
        instructions: instrs,
        envelopes: [env0],
        frequencyTable: [4944, 7200],
      },
    ],
    gateAnnotations: [annotations],
  };
}

// ============================================================================
// Conditional Feedback (mid-circuit measurement + JUMP_FPROC)
// ============================================================================

export function buildConditionalFeedbackProgram(config?: ProgramBuildConfig): QubicProgram {
  const qubit = config?.qubits?.[0] ?? 0;
  const pulseDuration = 20;

  const env0 = dragEnvelope(80, 16, 0.92);
  env0.address = 0;

  const readoutEnv = constantEnvelope(40);
  readoutEnv.address = 100;

  const instrs: QubicInstruction[] = [
    // Drive pulse (put qubit in superposition)
    makePulse({
      trigger: true,
      cmdTime: 10,
      amplitude: ampFromFloat(0.4823),
      phase: phaseFromRad(Math.PI / 2),
      frequency: 0,
      envelope: envWord(0, pulseDuration),
      cfg: 0,
    }),
    makeIncQclk(pulseDuration + 5),

    // Mid-circuit measurement
    makePulse({
      trigger: true,
      cmdTime: 0,
      amplitude: ampFromFloat(0.5),
      phase: phaseFromRad(0),
      frequency: 1,
      envelope: envWord(100, 20),
      cfg: 1,
    }),
    makeIncQclk(100),

    // Check FPROC result: if measurement == 0 (ground state), skip correction
    // addr 4: jump to addr 8 if fproc[0] == 0
    makeJumpFproc(AluOp.EQ, 0, 8, 0),

    // Correction pulse (X gate to flip back to |0>)
    makePulse({
      trigger: true,
      cmdTime: 0,
      amplitude: ampFromFloat(0.4823),
      phase: phaseFromRad(0),
      frequency: 0,
      envelope: envWord(0, pulseDuration),
      cfg: 0,
    }),
    makeIncQclk(pulseDuration + 5),

    // Reset pulse state for clean continuation
    makePulseReset(),

    // addr 8: Final readout to verify
    makePulse({
      trigger: true,
      cmdTime: 0,
      amplitude: ampFromFloat(0.5),
      phase: phaseFromRad(0),
      frequency: 1,
      envelope: envWord(100, 20),
      cfg: 1,
    }),
    makeIncQclk(100),

    makeFprocLoad(0, 0),

    makeSync(0),
    makeDone(),
  ];

  const annotations: GateAnnotation[] = [
    { startAddr: 0, endAddr: 1, label: "Y90 Superposition", gate: "Y90" },
    { startAddr: 2, endAddr: 3, label: "Mid-circuit Meas", gate: "M" },
    { startAddr: 4, endAddr: 4, label: "Branch on |1⟩", gate: "JUMP_FPROC" },
    { startAddr: 5, endAddr: 7, label: "Correction X", gate: "X" },
    { startAddr: 8, endAddr: 10, label: "Final Readout", gate: "M" },
  ];

  return {
    name: "Conditional Feedback",
    description: `Mid-circuit measurement with conditional X correction on Q${qubit}`,
    numCores: 1,
    corePrograms: [
      {
        coreId: qubit,
        label: `Q${qubit} Feedback Core`,
        instructions: instrs,
        envelopes: [env0, readoutEnv],
        frequencyTable: [4944, 7200],
      },
    ],
    gateAnnotations: [annotations],
  };
}

// ============================================================================
// Multi-Core Sync (3-qubit barrier demonstration)
// ============================================================================

export function buildMultiCoreSyncProgram(config?: ProgramBuildConfig): QubicProgram {
  const qubits = config?.qubits ?? [0, 1, 2];
  const pulseDuration = 20;

  const env0 = gaussianEnvelope(80, 16);
  env0.address = 0;
  const readoutEnv = constantEnvelope(40);
  readoutEnv.address = 100;

  const defaultFreqs = [
    [4944, 7200], [5100, 7350], [5256, 7500], [5412, 7650],
    [5568, 7800], [5724, 7950], [5880, 8100], [6036, 8250],
  ];

  function buildCoreInstrs(idx: number): QubicInstruction[] {
    return [
      makePulse({
        trigger: true,
        cmdTime: 10,
        amplitude: ampFromFloat(0.4823),
        phase: phaseFromRad((Math.PI / 3) * idx),
        frequency: 0,
        envelope: envWord(0, pulseDuration),
        cfg: 0,
      }),
      makeIncQclk(pulseDuration + 10),
      makeSync(0),
      makeIdle(200),
      makePulse({
        trigger: true,
        cmdTime: 0,
        amplitude: ampFromFloat(0.5),
        phase: phaseFromRad(0),
        frequency: 1,
        envelope: envWord(100, 20),
        cfg: 1,
      }),
      makeIncQclk(100),
      makeFprocLoad(0, qubits[idx]),
      makeSync(1),
      makeDone(),
    ];
  }

  const corePrograms: CoreProgram[] = qubits.map((q, i) => ({
    coreId: q,
    label: `Q${q} Drive`,
    instructions: buildCoreInstrs(i),
    envelopes: [{ ...env0 }, { ...readoutEnv }],
    frequencyTable: defaultFreqs[q % defaultFreqs.length],
  }));

  const perCoreAnnotations: GateAnnotation[] = [
    { startAddr: 0, endAddr: 1, label: "Drive", gate: "Rθ" },
    { startAddr: 2, endAddr: 2, label: "Barrier", gate: "SYNC" },
    { startAddr: 3, endAddr: 3, label: "Idle Gap", gate: "IDLE" },
    { startAddr: 4, endAddr: 6, label: "Readout", gate: "M" },
    { startAddr: 7, endAddr: 7, label: "Final Barrier", gate: "SYNC" },
  ];

  return {
    name: "Multi-Core Sync",
    description: `${qubits.length}-qubit synchronized drive + readout with barrier coordination`,
    numCores: qubits.length,
    corePrograms,
    gateAnnotations: qubits.map(() => perCoreAnnotations),
  };
}

// ============================================================================
// 8-Qubit GHZ State (full ZCU216 capacity)
// ============================================================================

export function buildGHZ8Program(config?: ProgramBuildConfig): QubicProgram {
  const qubits = config?.qubits ?? Array.from({ length: HW.MAX_QUBITS }, (_, i) => i);
  const nQubits = qubits.length;
  const x90Duration = 20;
  const crDuration = 40;

  const dragEnv = dragEnvelope(80, 16, 0.92);
  dragEnv.address = 0;

  const flatEnv = flatTopEnvelope(160, 20);
  flatEnv.address = 100;

  const readoutEnv = constantEnvelope(40);
  readoutEnv.address = 260;

  const qubitFreqs = [4944, 5100, 5256, 5412, 5568, 5724, 5880, 6036];
  const readoutFreqs = [7200, 7350, 7500, 7650, 7800, 7950, 8100, 8250];

  const corePrograms: CoreProgram[] = [];
  const gateAnnotations: GateAnnotation[][] = [];

  for (let qi = 0; qi < nQubits; qi++) {
    const q = qubits[qi];
    const instrs: QubicInstruction[] = [];
    const annotations: GateAnnotation[] = [];
    let addr = 0;

    if (qi === 0) {
      instrs.push(
        makePulse({
          trigger: true,
          cmdTime: 10,
          amplitude: ampFromFloat(0.4823),
          phase: phaseFromRad(0),
          frequency: 0,
          envelope: envWord(0, x90Duration),
          cfg: 0,
        }),
        makeIncQclk(x90Duration + 5),
      );
      annotations.push({ startAddr: addr, endAddr: addr + 1, label: `X90 on Q${q}`, gate: "H" });
      addr += 2;
    } else {
      instrs.push(makeIncQclk(x90Duration + 5));
      annotations.push({ startAddr: addr, endAddr: addr, label: "Wait", gate: "IDLE" });
      addr += 1;
    }

    for (let layer = 0; layer < nQubits - 1; layer++) {
      const syncAddr = instrs.length;
      instrs.push(makeSync(layer));
      annotations.push({ startAddr: syncAddr, endAddr: syncAddr, label: `Barrier ${layer}`, gate: "SYNC" });

      if (layer === qi - 1) {
        instrs.push(makeIncQclk(crDuration / 2));
        instrs.push(
          makePulse({
            trigger: true,
            cmdTime: 0,
            amplitude: ampFromFloat(0.4823),
            phase: phaseFromRad(0),
            frequency: 0,
            envelope: envWord(0, x90Duration),
            cfg: 0,
          }),
        );
        instrs.push(makeIncQclk(x90Duration + crDuration / 2 + 5));
        const echoStart = syncAddr + 1;
        annotations.push({
          startAddr: echoStart, endAddr: echoStart + 2,
          label: `Echo X on Q${q}`, gate: "X",
        });
      } else if (layer === qi) {
        instrs.push(
          makePulse({
            trigger: true,
            cmdTime: 0,
            amplitude: ampFromFloat(0.15),
            phase: phaseFromRad(0),
            frequency: 1,
            envelope: envWord(100, crDuration),
            cfg: 0,
          }),
        );
        instrs.push(makeIncQclk(crDuration + 5));
        const crStart = syncAddr + 1;
        annotations.push({
          startAddr: crStart, endAddr: crStart + 1,
          label: `CR Q${q}→Q${q + 1}`, gate: "CR",
        });
      } else {
        instrs.push(makeIncQclk(crDuration + 5));
        annotations.push({
          startAddr: syncAddr + 1, endAddr: syncAddr + 1,
          label: "Idle", gate: "IDLE",
        });
      }
    }

    const finalSyncAddr = instrs.length;
    instrs.push(makeSync(nQubits));

    // Readout
    instrs.push(
      makePulse({
        trigger: true,
        cmdTime: 0,
        amplitude: ampFromFloat(0.5),
        phase: phaseFromRad(0),
        frequency: 2,
        envelope: envWord(260, 20),
        cfg: 1,
      }),
    );
    instrs.push(makeIncQclk(100));
    instrs.push(makeFprocLoad(0, q));

    const roStart = finalSyncAddr;
    annotations.push({
      startAddr: roStart, endAddr: roStart, label: "Final Sync", gate: "SYNC",
    });
    annotations.push({
      startAddr: roStart + 1, endAddr: roStart + 3, label: `Readout Q${q}`, gate: "M",
    });

    instrs.push(makeDone());

    corePrograms.push({
      coreId: q,
      label: `Q${q} Drive`,
      instructions: instrs,
      envelopes: [
        { ...dragEnv },
        { ...flatEnv },
        { ...readoutEnv },
      ],
      frequencyTable: [qubitFreqs[q], qubitFreqs[Math.min(q + 1, 7)], readoutFreqs[q]],
    });
    gateAnnotations.push(annotations);
  }

  return {
    name: `${nQubits}-Qubit GHZ State`,
    description: `Prepare ${nQubits}-qubit GHZ state using CNOT chain across Q${qubits.join(",")}`,
    numCores: nQubits,
    corePrograms,
    gateAnnotations,
  };
}

// ============================================================================
// All demo programs
// ============================================================================

export const DEMO_PROGRAMS: DemoProgramEntry[] = [
  { build: buildRabiProgram, label: "Rabi Oscillation", qubitCount: 1, defaultQubits: [0], description: "Rabi oscillation sweep" },
  { build: buildBellStateProgram, label: "Bell State", qubitCount: 2, defaultQubits: [0, 1], description: "Bell state preparation" },
  { build: buildT1Program, label: "T1 Relaxation", qubitCount: 1, defaultQubits: [0], description: "T1 relaxation measurement" },
  { build: buildCalibrationProgram, label: "Calibration Routine", qubitCount: 1, defaultQubits: [0], description: "LUT-based calibration" },
  { build: buildConditionalFeedbackProgram, label: "Conditional Feedback", qubitCount: 1, defaultQubits: [0], description: "Mid-circuit measurement feedback" },
  { build: buildMultiCoreSyncProgram, label: "Multi-Core Sync", qubitCount: 3, defaultQubits: [0, 1, 2], description: "Multi-core barrier coordination" },
  { build: buildGHZ8Program, label: "GHZ State", qubitCount: 8, defaultQubits: [0, 1, 2, 3, 4, 5, 6, 7], description: "N-qubit GHZ state" },
];

export function getDefaultProgram(): QubicProgram {
  return buildRabiProgram();
}
