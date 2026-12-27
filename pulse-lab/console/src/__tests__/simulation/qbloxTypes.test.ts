import { describe, expect, it } from "vitest";
import {
  parseQ1ASM,
  mnemonicToKind,
  isRtInstruction,
  Q1InstrKind,
  QBLOX_HW,
  disassembleQ1,
  explainQ1Instruction,
} from "../../simulation/qbloxTypes";

// ============================================================================
// parseQ1ASM
// ============================================================================

describe("parseQ1ASM", () => {
  describe("labels", () => {
    it("extracts a label and maps it to the instruction index", () => {
      const src = `
start: move 42, R0
       stop
`;
      const { instructions, labels } = parseQ1ASM(src);
      expect(labels.get("start")).toBe(0);
      expect(instructions[0].label).toBe("start");
      expect(instructions[0].kind).toBe(Q1InstrKind.Move);
    });

    it("handles multiple labels pointing to different addresses", () => {
      const src = `
first:  nop
second: stop
`;
      const { labels } = parseQ1ASM(src);
      expect(labels.get("first")).toBe(0);
      expect(labels.get("second")).toBe(1);
    });

    it("handles a label on a line by itself (no trailing instruction)", () => {
      const src = `
end:
stop
`;
      const { instructions, labels } = parseQ1ASM(src);
      expect(labels.get("end")).toBe(0);
      expect(instructions[0].kind).toBe(Q1InstrKind.Stop);
    });
  });

  describe("unknown mnemonics", () => {
    it("silently skips lines with unknown mnemonics", () => {
      const src = `
fizzbuzz 1, 2
stop
`;
      const { instructions } = parseQ1ASM(src);
      expect(instructions).toHaveLength(1);
      expect(instructions[0].kind).toBe(Q1InstrKind.Stop);
    });
  });

  describe("malformed arguments", () => {
    it("passes non-numeric, non-register tokens as strings", () => {
      const src = "jmp @loop_top";
      const { instructions } = parseQ1ASM(src);
      expect(instructions[0].args[0]).toBe("@loop_top");
    });

    it("parses a zero-arg instruction with no crash", () => {
      const { instructions } = parseQ1ASM("stop");
      expect(instructions[0].args).toEqual([]);
    });
  });

  describe("register parsing (R0–R63)", () => {
    it("keeps register tokens as strings", () => {
      const { instructions } = parseQ1ASM("move 7, R0");
      expect(instructions[0].args).toEqual([7, "R0"]);
    });

    it("preserves high register names", () => {
      const { instructions } = parseQ1ASM("move 0, R63");
      expect(instructions[0].args[1]).toBe("R63");
    });
  });

  describe("duration extraction", () => {
    it("extracts duration from the last numeric arg of an RT instruction", () => {
      const { instructions } = parseQ1ASM("play 0, 0, 100");
      expect(instructions[0].duration).toBe(100);
    });

    it("clamps duration up to MIN_RT_INTERVAL_NS", () => {
      const { instructions } = parseQ1ASM("wait 1");
      expect(instructions[0].duration).toBe(QBLOX_HW.MIN_RT_INTERVAL_NS);
    });

    it("does not extract duration for classical instructions", () => {
      const { instructions } = parseQ1ASM("move 100, R0");
      expect(instructions[0].duration).toBeUndefined();
    });
  });

  describe("comments", () => {
    it("strips inline comments and stores them", () => {
      const { instructions } = parseQ1ASM("stop # halt execution");
      expect(instructions[0].comment).toBe("halt execution");
      expect(instructions[0].kind).toBe(Q1InstrKind.Stop);
    });

    it("skips full-line comments entirely", () => {
      const src = `
# this is a comment
stop
`;
      const { instructions } = parseQ1ASM(src);
      expect(instructions).toHaveLength(1);
    });
  });

  describe("empty / whitespace lines", () => {
    it("skips blank lines", () => {
      const src = `

stop

`;
      const { instructions } = parseQ1ASM(src);
      expect(instructions).toHaveLength(1);
    });

    it("returns empty instruction list for empty input", () => {
      const { instructions } = parseQ1ASM("");
      expect(instructions).toHaveLength(0);
    });
  });
});

// ============================================================================
// mnemonicToKind
// ============================================================================

describe("mnemonicToKind", () => {
  it.each([
    ["stop", Q1InstrKind.Stop],
    ["nop", Q1InstrKind.Nop],
    ["jmp", Q1InstrKind.Jmp],
    ["jge", Q1InstrKind.Jge],
    ["jlt", Q1InstrKind.Jlt],
    ["loop", Q1InstrKind.Loop],
    ["move", Q1InstrKind.Move],
    ["add", Q1InstrKind.Add],
    ["sub", Q1InstrKind.Sub],
    ["and", Q1InstrKind.And],
    ["or", Q1InstrKind.Or],
    ["xor", Q1InstrKind.Xor],
    ["not", Q1InstrKind.Not],
    ["asl", Q1InstrKind.Asl],
    ["asr", Q1InstrKind.Asr],
    ["set_freq", Q1InstrKind.SetFreq],
    ["set_ph_delta", Q1InstrKind.SetPhDelta],
    ["reset_ph", Q1InstrKind.ResetPh],
    ["set_awg_gain", Q1InstrKind.SetAwgGain],
    ["set_awg_offs", Q1InstrKind.SetAwgOffs],
    ["set_mrk", Q1InstrKind.SetMrk],
    ["play", Q1InstrKind.Play],
    ["wait", Q1InstrKind.Wait],
    ["wait_sync", Q1InstrKind.WaitSync],
    ["wait_trigger", Q1InstrKind.WaitTrigger],
    ["upd_param", Q1InstrKind.UpdParam],
    ["acquire", Q1InstrKind.Acquire],
    ["acquire_weighed", Q1InstrKind.AcquireWeighed],
    ["set_cond", Q1InstrKind.SetCond],
    ["set_latch_en", Q1InstrKind.SetLatchEn],
    ["latch_rst", Q1InstrKind.LatchRst],
  ] as const)("maps '%s' → %s", (mnemonic, expected) => {
    expect(mnemonicToKind(mnemonic)).toBe(expected);
  });

  it("returns null for unknown mnemonics", () => {
    expect(mnemonicToKind("banana")).toBeNull();
    expect(mnemonicToKind("")).toBeNull();
  });
});

// ============================================================================
// isRtInstruction
// ============================================================================

describe("isRtInstruction", () => {
  const rtKinds: Q1InstrKind[] = [
    Q1InstrKind.Play,
    Q1InstrKind.Wait,
    Q1InstrKind.WaitSync,
    Q1InstrKind.WaitTrigger,
    Q1InstrKind.UpdParam,
    Q1InstrKind.Acquire,
    Q1InstrKind.AcquireWeighed,
    Q1InstrKind.SetLatchEn,
    Q1InstrKind.LatchRst,
  ];

  const classicalKinds: Q1InstrKind[] = [
    Q1InstrKind.Stop,
    Q1InstrKind.Nop,
    Q1InstrKind.Move,
    Q1InstrKind.Add,
    Q1InstrKind.Sub,
    Q1InstrKind.And,
    Q1InstrKind.Or,
    Q1InstrKind.Xor,
    Q1InstrKind.Not,
    Q1InstrKind.Asl,
    Q1InstrKind.Asr,
    Q1InstrKind.Jmp,
    Q1InstrKind.Jge,
    Q1InstrKind.Jlt,
    Q1InstrKind.Loop,
    Q1InstrKind.SetFreq,
    Q1InstrKind.SetPhDelta,
    Q1InstrKind.ResetPh,
    Q1InstrKind.SetAwgGain,
    Q1InstrKind.SetAwgOffs,
    Q1InstrKind.SetMrk,
    Q1InstrKind.SetCond,
  ];

  it.each(rtKinds)("classifies %s as RT", (kind) => {
    expect(isRtInstruction(kind)).toBe(true);
  });

  it.each(classicalKinds)("classifies %s as classical", (kind) => {
    expect(isRtInstruction(kind)).toBe(false);
  });
});

// ============================================================================
// disassembleQ1 / explainQ1Instruction
// ============================================================================

describe("disassembleQ1", () => {
  it("returns the original sourceText unchanged", () => {
    const { instructions } = parseQ1ASM("play 0, 1, 200");
    expect(disassembleQ1(instructions[0])).toBe("play 0, 1, 200");
  });
});

describe("explainQ1Instruction", () => {
  it("explains Play with waveform indices and duration", () => {
    const { instructions } = parseQ1ASM("play 0, 1, 200");
    expect(explainQ1Instruction(instructions[0])).toContain("Play waveform 0");
    expect(explainQ1Instruction(instructions[0])).toContain("200ns");
  });

  it("explains Wait", () => {
    const { instructions } = parseQ1ASM("wait 100");
    expect(explainQ1Instruction(instructions[0])).toContain("Wait for 100ns");
  });

  it("explains WaitSync", () => {
    const { instructions } = parseQ1ASM("wait_sync 4");
    expect(explainQ1Instruction(instructions[0])).toContain("Synchronize");
  });

  it("explains WaitTrigger", () => {
    const { instructions } = parseQ1ASM("wait_trigger 1, 5000");
    const text = explainQ1Instruction(instructions[0]);
    expect(text).toContain("trigger");
    expect(text).toContain("mask=1");
  });

  it("explains Acquire", () => {
    const { instructions } = parseQ1ASM("acquire 0, 0, 1000");
    expect(explainQ1Instruction(instructions[0])).toContain("Acquire");
  });

  it("explains Move", () => {
    const { instructions } = parseQ1ASM("move 42, R0");
    expect(explainQ1Instruction(instructions[0])).toContain("Load 42");
  });

  it("explains Add", () => {
    const { instructions } = parseQ1ASM("add R0, R1, R2");
    const text = explainQ1Instruction(instructions[0]);
    expect(text).toContain("R0");
    expect(text).toContain("+");
  });

  it("explains Sub", () => {
    const { instructions } = parseQ1ASM("sub R0, R1, R2");
    expect(explainQ1Instruction(instructions[0])).toContain("-");
  });

  it("explains Loop", () => {
    const { instructions } = parseQ1ASM("loop R0, @start");
    expect(explainQ1Instruction(instructions[0])).toContain("Decrement");
  });

  it("explains Jmp", () => {
    const { instructions } = parseQ1ASM("jmp @end");
    expect(explainQ1Instruction(instructions[0])).toContain("Jump");
  });

  it("explains Jge", () => {
    const { instructions } = parseQ1ASM("jge R0, R1, @label");
    expect(explainQ1Instruction(instructions[0])).toContain(">=");
  });

  it("explains Jlt", () => {
    const { instructions } = parseQ1ASM("jlt R0, R1, @label");
    expect(explainQ1Instruction(instructions[0])).toContain("<");
  });

  it("explains SetFreq with MHz conversion", () => {
    const stepsFor100MHz = 100e6 * QBLOX_HW.NCO_FREQ_STEPS_PER_HZ;
    const { instructions } = parseQ1ASM(`set_freq ${stepsFor100MHz}`);
    expect(explainQ1Instruction(instructions[0])).toContain("100MHz");
  });

  it("explains SetPhDelta", () => {
    const { instructions } = parseQ1ASM("set_ph_delta 500000");
    expect(explainQ1Instruction(instructions[0])).toContain("phase delta");
  });

  it("explains ResetPh", () => {
    const { instructions } = parseQ1ASM("reset_ph");
    expect(explainQ1Instruction(instructions[0])).toContain("Reset");
  });

  it("explains SetAwgGain", () => {
    const { instructions } = parseQ1ASM("set_awg_gain 16000, 8000");
    expect(explainQ1Instruction(instructions[0])).toContain("I=16000");
  });

  it("explains UpdParam", () => {
    const { instructions } = parseQ1ASM("upd_param 4");
    expect(explainQ1Instruction(instructions[0])).toContain("Apply latched");
  });

  it("explains SetCond", () => {
    const { instructions } = parseQ1ASM("set_cond 1, 1, 0, 4");
    expect(explainQ1Instruction(instructions[0])).toContain("conditional");
  });

  it("explains Stop", () => {
    const { instructions } = parseQ1ASM("stop");
    expect(explainQ1Instruction(instructions[0])).toContain("Stop");
  });

  it("falls through to sourceText for unhandled kinds", () => {
    const { instructions } = parseQ1ASM("set_mrk 1");
    expect(explainQ1Instruction(instructions[0])).toBe("set_mrk 1");
  });
});
