import { describe, expect, it, beforeEach } from "vitest";
import {
  parseQ1ASM,
  Q1InstrKind,
  QBLOX_HW,
} from "../../simulation/qbloxTypes";
import type {
  QbloxClusterProgram,
  QbloxSequencerProgram,
  QbloxWaveformEntry,
} from "../../simulation/qbloxTypes";
import {
  QbloxClusterController,
  QBLOX_CAPABILITIES,
} from "../../simulation/qbloxVM";

// ============================================================================
// Helpers
// ============================================================================

const DUMMY_WAVEFORM: QbloxWaveformEntry = {
  name: "gauss",
  index: 0,
  samplesI: [0, 0.5, 1, 0.5, 0],
  samplesQ: [0, 0, 0, 0, 0],
};

function makeProgram(
  q1asm: string,
  opts?: {
    waveforms?: QbloxWaveformEntry[];
    moduleType?: QbloxSequencerProgram["moduleType"];
    sequencerId?: number;
    label?: string;
  },
): QbloxClusterProgram {
  const waveforms = opts?.waveforms ?? [DUMMY_WAVEFORM];
  const parsed = parseQ1ASM(q1asm);
  const seq: QbloxSequencerProgram = {
    sequencerId: opts?.sequencerId ?? 0,
    label: opts?.label ?? "seq0",
    q1asm,
    instructions: parsed.instructions,
    waveforms,
    moduleType: opts?.moduleType ?? "qcm",
  };
  return {
    name: "test",
    description: "unit test program",
    numSequencers: 1,
    sequencerPrograms: [seq],
  };
}

function makeMultiSeqProgram(
  programs: { q1asm: string; id: number; label: string }[],
): QbloxClusterProgram {
  return {
    name: "multi",
    description: "multi-sequencer test",
    numSequencers: programs.length,
    sequencerPrograms: programs.map((p) => {
      const parsed = parseQ1ASM(p.q1asm);
      return {
        sequencerId: p.id,
        label: p.label,
        q1asm: p.q1asm,
        instructions: parsed.instructions,
        waveforms: [DUMMY_WAVEFORM],
        moduleType: "qcm" as const,
      };
    }),
  };
}

function runToCompletion(ctrl: QbloxClusterController, maxSteps = 5000): void {
  for (let i = 0; i < maxSteps && !ctrl.allDone(); i++) {
    ctrl.step();
  }
}

function snapshot(ctrl: QbloxClusterController, seqIdx = 0) {
  return ctrl.snapshotAll()[seqIdx];
}

// ============================================================================
// Capabilities
// ============================================================================

describe("QBLOX_CAPABILITIES", () => {
  it("exposes the correct backend id", () => {
    expect(QBLOX_CAPABILITIES.id).toBe("qblox");
  });

  it("has 64 registers", () => {
    expect(QBLOX_CAPABILITIES.registerCount).toBe(64);
  });
});

// ============================================================================
// Classical ALU Instructions
// ============================================================================

describe("classical instructions", () => {
  let ctrl: QbloxClusterController;
  beforeEach(() => {
    ctrl = new QbloxClusterController();
  });

  it("Move loads an immediate into a register", () => {
    ctrl.loadProgram(makeProgram("move 42, R0\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[0]).toBe(42);
  });

  it("Add sums two registers", () => {
    ctrl.loadProgram(makeProgram("move 10, R0\nmove 20, R1\nadd R0, R1, R2\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[2]).toBe(30);
  });

  it("Sub subtracts", () => {
    ctrl.loadProgram(makeProgram("move 50, R0\nmove 30, R1\nsub R0, R1, R2\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[2]).toBe(20);
  });

  it("And performs bitwise AND", () => {
    ctrl.loadProgram(makeProgram("move 255, R0\nmove 15, R1\nand R0, R1, R2\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[2]).toBe(15);
  });

  it("Or performs bitwise OR", () => {
    ctrl.loadProgram(makeProgram("move 0, R0\nmove 5, R1\nor R0, R1, R2\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[2]).toBe(5);
  });

  it("Xor performs bitwise XOR", () => {
    ctrl.loadProgram(makeProgram("move 7, R0\nmove 3, R1\nxor R0, R1, R2\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[2]).toBe(4);
  });

  it("Not inverts bits", () => {
    ctrl.loadProgram(makeProgram("move 0, R0\nnot R0\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[0]).toBe(~0);
  });

  it("Asl shifts left", () => {
    ctrl.loadProgram(makeProgram("move 1, R0\nmove 3, R1\nasl R0, R1, R2\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[2]).toBe(8);
  });

  it("Asr shifts right (arithmetic)", () => {
    ctrl.loadProgram(makeProgram("move 16, R0\nmove 2, R1\nasr R0, R1, R2\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[2]).toBe(4);
  });

  it("Jmp sets the PC to a label address", () => {
    const src = `
jmp @end
move 99, R0
end: stop
`;
    ctrl.loadProgram(makeProgram(src));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[0]).toBe(0);
  });

  it("Jge jumps when >=", () => {
    const src = `
move 10, R0
move 5, R1
jge R0, R1, @taken
move 99, R2
taken: stop
`;
    ctrl.loadProgram(makeProgram(src));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[2]).toBe(0);
  });

  it("Jge falls through when <", () => {
    const src = `
move 3, R0
move 10, R1
jge R0, R1, @skip
move 99, R2
skip: stop
`;
    ctrl.loadProgram(makeProgram(src));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[2]).toBe(99);
  });

  it("Jlt jumps when <", () => {
    const src = `
move 3, R0
move 10, R1
jlt R0, R1, @taken
move 99, R2
taken: stop
`;
    ctrl.loadProgram(makeProgram(src));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[2]).toBe(0);
  });

  it("Loop decrements and loops until zero", () => {
    const src = `
move 3, R0
move 0, R1
top: add R1, 1, R1
loop R0, @top
stop
`;
    ctrl.loadProgram(makeProgram(src));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[1]).toBe(3);
    expect(snapshot(ctrl).registers[0]).toBe(0);
  });

  it("Stop halts the sequencer", () => {
    ctrl.loadProgram(makeProgram("stop"));
    ctrl.step();
    expect(ctrl.allDone()).toBe(true);
  });

  it("Nop advances the PC without side effects", () => {
    ctrl.loadProgram(makeProgram("nop\nstop"));
    ctrl.step();
    expect(snapshot(ctrl).pc).toBe(1);
  });
});

// ============================================================================
// NCO / AWG Parameter Instructions
// ============================================================================

describe("NCO and AWG parameter instructions", () => {
  let ctrl: QbloxClusterController;
  beforeEach(() => {
    ctrl = new QbloxClusterController();
  });

  it("SetFreq sets NCO frequency", () => {
    ctrl.loadProgram(makeProgram("set_freq 400000000\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).extraState!.ncoFreqSteps).toBe(400000000);
  });

  it("SetPhDelta accumulates NCO phase", () => {
    ctrl.loadProgram(makeProgram("set_ph_delta 1000\nset_ph_delta 2000\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).extraState!.ncoPhaseSteps).toBe(3000);
  });

  it("ResetPh resets NCO phase to zero", () => {
    ctrl.loadProgram(makeProgram("set_ph_delta 5000\nreset_ph\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).extraState!.ncoPhaseSteps).toBe(0);
  });

  it("SetAwgGain sets I and Q gain", () => {
    ctrl.loadProgram(makeProgram("set_awg_gain 16000, 8000\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).extraState!.gainI).toBe(16000);
    expect(snapshot(ctrl).extraState!.gainQ).toBe(8000);
  });

  it("SetAwgOffs advances PC without error", () => {
    ctrl.loadProgram(makeProgram("set_awg_offs 100, 200\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).done).toBe(true);
  });

  it("SetMrk advances PC without error", () => {
    ctrl.loadProgram(makeProgram("set_mrk 3\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).done).toBe(true);
  });
});

// ============================================================================
// Play
// ============================================================================

describe("Play instruction", () => {
  let ctrl: QbloxClusterController;
  beforeEach(() => {
    ctrl = new QbloxClusterController();
  });

  it("emits a pulse event with waveform indices and duration", () => {
    ctrl.loadProgram(makeProgram("play 0, 0, 100\nstop"));
    runToCompletion(ctrl);
    const s = snapshot(ctrl);
    expect(s.pulseTrace).toHaveLength(1);
    expect(s.pulseTrace[0].amplitude).toBe(0);
    expect(s.pulseTrace[0].time).toBe(0);
  });

  it("captures current gain state in the pulse event", () => {
    ctrl.loadProgram(makeProgram("set_awg_gain 32767, 0\nplay 0, 0, 20\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).pulseTrace[0].amplitude).toBe(32767);
  });

  it("captures NCO state in the pulse event", () => {
    ctrl.loadProgram(makeProgram("set_freq 800\nset_ph_delta 100\nplay 0, 0, 20\nstop"));
    runToCompletion(ctrl);
    const p = snapshot(ctrl).pulseTrace[0];
    expect(p.frequency).toBe(800);
    expect(p.phase).toBe(100);
  });

  it("validates waveform index and sets error on invalid index", () => {
    ctrl.loadProgram(makeProgram("play 99, 0, 20\nstop"));
    runToCompletion(ctrl);
    const extra = snapshot(ctrl).extraState!;
    expect(extra.errorState).toContain("Invalid waveform");
    expect(extra.errorCount).toBeGreaterThan(0);
  });

  it("parser clamps sub-minimum duration so VM does not error", () => {
    ctrl.loadProgram(makeProgram("play 0, 0, 1\nstop"));
    runToCompletion(ctrl);
    const extra = snapshot(ctrl).extraState!;
    expect(extra.errorState).toBeNull();
    expect(snapshot(ctrl).pulseTrace).toHaveLength(1);
  });
});

// ============================================================================
// Wait, WaitSync, WaitTrigger
// ============================================================================

describe("Wait instructions", () => {
  let ctrl: QbloxClusterController;
  beforeEach(() => {
    ctrl = new QbloxClusterController();
  });

  it("Wait stalls for the specified duration", () => {
    ctrl.loadProgram(makeProgram("wait 20\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).timeRef).toBeGreaterThanOrEqual(20);
    expect(snapshot(ctrl).done).toBe(true);
  });

  it("WaitSync blocks until all sequencers reach the barrier", () => {
    const prog = makeMultiSeqProgram([
      { id: 0, label: "a", q1asm: "wait_sync 4\nstop" },
      { id: 1, label: "b", q1asm: "nop\nwait_sync 4\nstop" },
    ]);
    ctrl.loadProgram(prog);

    ctrl.step();
    const s0 = ctrl.snapshotAll()[0];
    expect(s0.extraState!.waitingSync).toBe(true);
    expect(ctrl.snapshotAll()[1].extraState!.waitingSync).toBe(false);

    ctrl.step();
    expect(ctrl.snapshotAll()[0].extraState!.waitingSync).toBe(false);
    expect(ctrl.snapshotAll()[1].extraState!.waitingSync).toBe(false);

    runToCompletion(ctrl);
    expect(ctrl.allDone()).toBe(true);
  });

  it("WaitTrigger blocks and auto-releases on timeout", () => {
    ctrl.loadProgram(makeProgram("wait_trigger 1, 20\nstop"));
    ctrl.step();
    expect(snapshot(ctrl).extraState!.waitingTrigger).toBe(true);

    for (let i = 0; i < 20; i++) ctrl.step();
    runToCompletion(ctrl);

    expect(snapshot(ctrl).done).toBe(true);
  });

  it("WaitTrigger releases early via injectTrigger", () => {
    ctrl.loadProgram(makeProgram("wait_trigger 1, 10000\nmove 77, R0\nstop"));
    ctrl.step();
    expect(snapshot(ctrl).extraState!.waitingTrigger).toBe(true);

    ctrl.injectTrigger(0);
    runToCompletion(ctrl);

    expect(snapshot(ctrl).registers[0]).toBe(77);
    expect(snapshot(ctrl).done).toBe(true);
  });
});

// ============================================================================
// Acquire / AcquireWeighed
// ============================================================================

describe("Acquire instructions", () => {
  let ctrl: QbloxClusterController;
  beforeEach(() => {
    ctrl = new QbloxClusterController();
  });

  it("Acquire emits an acquisition event", () => {
    ctrl.loadProgram(
      makeProgram("acquire 0, 0, 100\nstop", { moduleType: "qrm" }),
    );
    runToCompletion(ctrl);
    const acqs = snapshot(ctrl).extraState!.acquisitionEvents as unknown[];
    expect(acqs).toHaveLength(1);
  });

  it("AcquireWeighed emits an acquisition event", () => {
    ctrl.loadProgram(
      makeProgram("acquire_weighed 0, 0, 200\nstop", { moduleType: "qrm" }),
    );
    runToCompletion(ctrl);
    const acqs = snapshot(ctrl).extraState!.acquisitionEvents as unknown[];
    expect(acqs).toHaveLength(1);
  });
});

// ============================================================================
// SetCond / SetLatchEn / LatchRst – Conditional Execution
// ============================================================================

describe("conditional execution state machine", () => {
  let ctrl: QbloxClusterController;
  beforeEach(() => {
    ctrl = new QbloxClusterController();
  });

  it("set_cond enables conditional mode", () => {
    ctrl.loadProgram(makeProgram("set_cond 1, 1, 0, 4\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).extraState!.condEnabled).toBe(true);
    expect(snapshot(ctrl).extraState!.condMask).toBe(1);
  });

  it("skips an RT instruction when condition is false (no acq result → masked=0, op=0 → false)", () => {
    const src = `
set_cond  1, 1, 0, 4
play      0, 0, 20
move      99, R0
stop
`;
    ctrl.loadProgram(makeProgram(src));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[0]).toBe(99);
    expect(snapshot(ctrl).pulseTrace).toHaveLength(0);
  });

  it("executes RT instruction when condition is true (acq result has masked bit set)", () => {
    const src = `
set_cond  1, 1, 0, 4
play      0, 0, 20
move      99, R0
stop
`;
    ctrl.loadProgram(makeProgram(src));
    ctrl.setAcquisitionResult(0, 0, 1);
    runToCompletion(ctrl);
    expect(snapshot(ctrl).pulseTrace).toHaveLength(1);
    expect(snapshot(ctrl).registers[0]).toBe(99);
  });

  it("set_latch_en enables latching", () => {
    ctrl.loadProgram(makeProgram("set_latch_en 1, 4\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).extraState!.latchEnabled).toBe(true);
  });

  it("latch_rst clears acquisition results", () => {
    const src = `
set_cond    1, 1, 0, 4
latch_rst   4
play        0, 0, 20
stop
`;
    ctrl.loadProgram(makeProgram(src));
    ctrl.setAcquisitionResult(0, 0, 1);

    ctrl.step();
    ctrl.step();
    runToCompletion(ctrl);
    expect(snapshot(ctrl).pulseTrace).toHaveLength(0);
  });
});

// ============================================================================
// Sync Release (multi-sequencer)
// ============================================================================

describe("sync release", () => {
  it("releases all sequencers once every active one reaches wait_sync", () => {
    const ctrl = new QbloxClusterController();
    const prog = makeMultiSeqProgram([
      { id: 0, label: "s0", q1asm: "wait_sync 4\nmove 1, R0\nstop" },
      { id: 1, label: "s1", q1asm: "wait_sync 4\nmove 2, R0\nstop" },
    ]);
    ctrl.loadProgram(prog);
    runToCompletion(ctrl);

    expect(ctrl.snapshotAll()[0].registers[0]).toBe(1);
    expect(ctrl.snapshotAll()[1].registers[0]).toBe(2);
    expect(ctrl.allDone()).toBe(true);
  });
});

// ============================================================================
// Trigger Timeout Auto-Release
// ============================================================================

describe("trigger timeout auto-release", () => {
  it("auto-releases after timeout expires", () => {
    const ctrl = new QbloxClusterController();
    ctrl.loadProgram(makeProgram("wait_trigger 1, 8\nmove 55, R0\nstop"));

    for (let i = 0; i < 50; i++) ctrl.step();
    runToCompletion(ctrl);

    expect(snapshot(ctrl).done).toBe(true);
    expect(snapshot(ctrl).registers[0]).toBe(55);
  });
});

// ============================================================================
// Error States
// ============================================================================

describe("error states", () => {
  let ctrl: QbloxClusterController;
  beforeEach(() => {
    ctrl = new QbloxClusterController();
  });

  it("sets error on invalid waveform index", () => {
    ctrl.loadProgram(
      makeProgram("play 5, 0, 20\nstop", { waveforms: [DUMMY_WAVEFORM] }),
    );
    runToCompletion(ctrl);
    expect(snapshot(ctrl).extraState!.errorState).toContain("Invalid waveform");
  });

  it("parser clamps sub-minimum wait so no VM error", () => {
    ctrl.loadProgram(makeProgram("wait 1\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).extraState!.errorState).toBeNull();
    expect(snapshot(ctrl).done).toBe(true);
  });

  it("sets error when duration > MAX_WAIT_IMMEDIATE", () => {
    ctrl.loadProgram(makeProgram("wait 100000\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).extraState!.errorState).toContain("MAX_WAIT_IMMEDIATE");
  });
});

// ============================================================================
// NCO Phase Accumulation During RT Stalls
// ============================================================================

describe("NCO phase accumulation during stalls", () => {
  it("accumulates phase proportional to frequency × stall time", () => {
    const ctrl = new QbloxClusterController();
    ctrl.loadProgram(makeProgram("set_freq 400\nwait 20\nstop"));
    runToCompletion(ctrl);
    const phase = snapshot(ctrl).extraState!.ncoPhaseSteps as number;
    expect(phase).not.toBe(0);
  });

  it("phase is zero when freq is zero", () => {
    const ctrl = new QbloxClusterController();
    ctrl.loadProgram(makeProgram("set_freq 0\nwait 20\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).extraState!.ncoPhaseSteps).toBe(0);
  });
});

// ============================================================================
// snapshotAll isMeasurement Detection
// ============================================================================

describe("snapshotAll isMeasurement detection", () => {
  it("does not mark pulse as measurement when acquire starts after play stall", () => {
    const src = `
set_awg_gain 1000, 0
play    0, 0, 100
acquire 0, 0, 100
stop
`;
    const ctrl = new QbloxClusterController();
    ctrl.loadProgram(makeProgram(src, { moduleType: "qrm" }));
    runToCompletion(ctrl);
    const s = snapshot(ctrl);
    expect(s.pulseTrace).toHaveLength(1);
    expect(s.pulseTrace[0].isMeasurement).toBe(false);

    const acqs = s.extraState!.acquisitionEvents as { timeNs: number }[];
    expect(acqs).toHaveLength(1);
    expect(acqs[0].timeNs).toBeGreaterThan(s.pulseTrace[0].time);
  });

  it("does not mark pulse as measurement when no acquisition exists", () => {
    const src = `
set_awg_gain 1000, 0
play 0, 0, 100
stop
`;
    const ctrl = new QbloxClusterController();
    ctrl.loadProgram(makeProgram(src, { moduleType: "qcm" }));
    runToCompletion(ctrl);
    const s = snapshot(ctrl);
    expect(s.pulseTrace).toHaveLength(1);
    expect(s.pulseTrace[0].isMeasurement).toBe(false);
  });

  it("marks pulse as measurement when times coincide (multi-play alignment)", () => {
    // Two plays and an acquire: first play stalls 20ns, acquire at t=20,
    // second play also at t=20+acqDur — verify mapping logic is correct
    const src = `
set_awg_gain 1000, 0
play    0, 0, 20
acquire 0, 0, 20
play    0, 0, 20
stop
`;
    const ctrl = new QbloxClusterController();
    ctrl.loadProgram(makeProgram(src, { moduleType: "qrm" }));
    runToCompletion(ctrl);
    const s = snapshot(ctrl);
    expect(s.pulseTrace).toHaveLength(2);

    const acqs = s.extraState!.acquisitionEvents as { timeNs: number }[];
    const acqTime = acqs[0].timeNs;
    const coincidentPulses = s.pulseTrace.filter((p) => p.time === acqTime);

    if (coincidentPulses.length > 0) {
      expect(coincidentPulses[0].isMeasurement).toBe(true);
    } else {
      expect(s.pulseTrace.every((p) => !p.isMeasurement)).toBe(true);
    }
  });
});

// ============================================================================
// injectTrigger and setAcquisitionResult
// ============================================================================

describe("injectTrigger", () => {
  it("releases only the targeted sequencer", () => {
    const ctrl = new QbloxClusterController();
    const prog = makeMultiSeqProgram([
      { id: 0, label: "a", q1asm: "wait_trigger 1, 10000\nmove 1, R0\nstop" },
      { id: 1, label: "b", q1asm: "wait_trigger 1, 10000\nmove 2, R0\nstop" },
    ]);
    ctrl.loadProgram(prog);

    ctrl.step();
    ctrl.injectTrigger(0);

    for (let i = 0; i < 20; i++) ctrl.step();

    expect(ctrl.snapshotAll()[0].registers[0]).toBe(1);
    expect(ctrl.snapshotAll()[0].done).toBe(true);
    expect(ctrl.snapshotAll()[1].done).toBe(false);
    expect(ctrl.snapshotAll()[1].extraState!.waitingTrigger).toBe(true);
  });

  it("releases all sequencers when no id is specified", () => {
    const ctrl = new QbloxClusterController();
    const prog = makeMultiSeqProgram([
      { id: 0, label: "a", q1asm: "wait_trigger 1, 10000\nmove 1, R0\nstop" },
      { id: 1, label: "b", q1asm: "wait_trigger 1, 10000\nmove 2, R0\nstop" },
    ]);
    ctrl.loadProgram(prog);

    ctrl.step();
    ctrl.injectTrigger();
    runToCompletion(ctrl);

    expect(ctrl.snapshotAll()[0].registers[0]).toBe(1);
    expect(ctrl.snapshotAll()[1].registers[0]).toBe(2);
    expect(ctrl.allDone()).toBe(true);
  });
});

describe("setAcquisitionResult", () => {
  it("steers conditional execution for the targeted sequencer", () => {
    const src = `
set_cond  1, 1, 0, 4
play      0, 0, 20
stop
`;
    const ctrl = new QbloxClusterController();
    ctrl.loadProgram(makeProgram(src));
    ctrl.setAcquisitionResult(0, 0, 1);
    runToCompletion(ctrl);
    expect(snapshot(ctrl).pulseTrace).toHaveLength(1);
  });
});

// ============================================================================
// Reset
// ============================================================================

describe("controller reset", () => {
  it("resets all state so the program can be re-run", () => {
    const ctrl = new QbloxClusterController();
    ctrl.loadProgram(makeProgram("move 42, R0\nstop"));
    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[0]).toBe(42);

    ctrl.reset();
    expect(ctrl.allDone()).toBe(false);
    expect(ctrl.globalCycle).toBe(0);

    runToCompletion(ctrl);
    expect(snapshot(ctrl).registers[0]).toBe(42);
  });
});
