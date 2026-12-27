import { describe, expect, it } from "vitest";
import { analyzeQbloxTimeline } from "../../simulation/qbloxTimeline";
import type { ProgramTimeline } from "../../simulation/programTimeline";
import {
  type QbloxClusterProgram,
  type GateAnnotation,
  parseQ1ASM,
  QBLOX_HW,
} from "../../simulation/qbloxTypes";

function buildProgram(
  sequencers: { id: number; q1asm: string; annotations?: GateAnnotation[] }[],
): QbloxClusterProgram {
  const sequencerPrograms = sequencers.map((s) => {
    const { instructions } = parseQ1ASM(s.q1asm);
    return {
      sequencerId: s.id,
      label: `Seq${s.id}`,
      q1asm: s.q1asm,
      instructions,
      waveforms: [],
      moduleType: "qrm" as const,
    };
  });
  const gateAnnotations = sequencers.map((s) => s.annotations ?? []);
  return {
    name: "Test Program",
    description: "test",
    numSequencers: sequencers.length,
    sequencerPrograms,
    gateAnnotations,
  };
}

describe("analyzeQbloxTimeline", () => {
  it("returns timeUnit 'ns'", () => {
    const prog = buildProgram([{ id: 0, q1asm: "stop" }]);
    const timeline = analyzeQbloxTimeline(prog);
    expect(timeline.timeUnit).toBe("ns");
  });

  it("returns empty cores list for program with no sequencers", () => {
    const prog: QbloxClusterProgram = {
      name: "Empty",
      description: "",
      numSequencers: 0,
      sequencerPrograms: [],
    };
    const timeline = analyzeQbloxTimeline(prog);
    expect(timeline.cores).toHaveLength(0);
    expect(timeline.totalCycles).toBe(0);
    expect(timeline.totalNs).toBe(0);
  });

  describe("wait_sync barrier placement", () => {
    it("records barrier time at the wait_sync instruction", () => {
      const q1asm = `
          wait      100
          wait_sync 4
          stop
      `.trim();

      const prog = buildProgram([{ id: 0, q1asm }]);
      const timeline = analyzeQbloxTimeline(prog);

      expect(timeline.syncBarriers.length).toBeGreaterThanOrEqual(1);
      expect(timeline.syncBarriers[0]).toBe(100);
    });

    it("records multiple barriers in chronological order", () => {
      const q1asm = `
          wait      50
          wait_sync 4
          wait      100
          wait_sync 4
          stop
      `.trim();

      const prog = buildProgram([{ id: 0, q1asm }]);
      const timeline = analyzeQbloxTimeline(prog);

      expect(timeline.syncBarriers.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < timeline.syncBarriers.length; i++) {
        expect(timeline.syncBarriers[i]).toBeGreaterThan(timeline.syncBarriers[i - 1]);
      }
    });

    it("deduplicates barriers at the same time across sequencers", () => {
      const q1asm = `
          wait      50
          wait_sync 4
          stop
      `.trim();

      const prog = buildProgram([
        { id: 0, q1asm },
        { id: 1, q1asm },
      ]);
      const timeline = analyzeQbloxTimeline(prog);

      const barrierAt50 = timeline.syncBarriers.filter((b) => b === 50);
      expect(barrierAt50).toHaveLength(1);
    });
  });

  describe("play events in timeline", () => {
    it("records play events with correct time and duration", () => {
      const q1asm = `
          wait      20
          set_awg_gain 16384, 0
          play      0, 0, 32
          stop
      `.trim();

      const prog = buildProgram([{ id: 0, q1asm }]);
      const timeline = analyzeQbloxTimeline(prog);

      const core = timeline.cores[0];
      expect(core.pulseEvents.length).toBeGreaterThanOrEqual(1);

      const playEvt = core.pulseEvents[0];
      expect(playEvt.qclk).toBe(20);
      expect(playEvt.durationCycles).toBe(32);
      expect(playEvt.isTrigger).toBe(true);
      expect(playEvt.isMeasurement).toBe(false);
    });

    it("stacks play events sequentially in time", () => {
      const q1asm = `
          set_awg_gain 16384, 0
          play      0, 0, 20
          play      0, 0, 30
          stop
      `.trim();

      const prog = buildProgram([{ id: 0, q1asm }]);
      const timeline = analyzeQbloxTimeline(prog);

      const core = timeline.cores[0];
      expect(core.pulseEvents).toHaveLength(2);
      expect(core.pulseEvents[1].qclk).toBe(core.pulseEvents[0].qclk + 20);
    });
  });

  describe("acquire events in timeline", () => {
    it("records acquire as measurement event", () => {
      const q1asm = `
          set_awg_gain 8192, 0
          play      0, 0, 4
          acquire   0, 0, 4
          stop
      `.trim();

      const prog = buildProgram([{ id: 0, q1asm }]);
      const timeline = analyzeQbloxTimeline(prog);

      const core = timeline.cores[0];
      const measEvents = core.pulseEvents.filter((e) => e.isMeasurement);
      expect(measEvents.length).toBeGreaterThanOrEqual(1);
      expect(measEvents[0].isMeasurement).toBe(true);
    });

    it("places acquire after preceding play in time", () => {
      const q1asm = `
          set_awg_gain 16384, 0
          play      0, 0, 32
          acquire   0, 0, 4
          stop
      `.trim();

      const prog = buildProgram([{ id: 0, q1asm }]);
      const timeline = analyzeQbloxTimeline(prog);

      const core = timeline.cores[0];
      const playEvts = core.pulseEvents.filter((e) => !e.isMeasurement);
      const acqEvts = core.pulseEvents.filter((e) => e.isMeasurement);
      expect(acqEvts.length).toBeGreaterThanOrEqual(1);
      expect(acqEvts[0].qclk).toBeGreaterThanOrEqual(
        playEvts[0].qclk + playEvts[0].durationCycles,
      );
    });
  });

  describe("gate span alignment from annotations", () => {
    it("maps annotation address ranges to timeline time spans", () => {
      const q1asm = `
          set_awg_gain 16384, 0
          play      0, 0, 32
          wait      100
          stop
      `.trim();

      const annotations: GateAnnotation[] = [
        { startAddr: 0, endAddr: 2, label: "Drive", gate: "X" },
      ];

      const prog = buildProgram([{ id: 0, q1asm, annotations }]);
      const timeline = analyzeQbloxTimeline(prog);

      const core = timeline.cores[0];
      expect(core.gateSpans).toHaveLength(1);

      const span = core.gateSpans[0];
      expect(span.label).toBe("Drive");
      expect(span.gate).toBe("X");
      expect(span.startQclk).toBeLessThan(span.endQclk);
    });

    it("preserves annotation ordering", () => {
      const q1asm = `
          set_awg_gain 16384, 0
          play      0, 0, 32
          wait      50
          set_awg_gain 8192, 0
          play      0, 0, 4
          acquire   0, 0, 4
          stop
      `.trim();

      const annotations: GateAnnotation[] = [
        { startAddr: 0, endAddr: 2, label: "Drive", gate: "Rθ" },
        { startAddr: 3, endAddr: 5, label: "Readout", gate: "M" },
      ];

      const prog = buildProgram([{ id: 0, q1asm, annotations }]);
      const timeline = analyzeQbloxTimeline(prog);
      const spans = timeline.cores[0].gateSpans;

      expect(spans).toHaveLength(2);
      expect(spans[0].label).toBe("Drive");
      expect(spans[1].label).toBe("Readout");
      expect(spans[0].endQclk).toBeLessThanOrEqual(spans[1].startQclk);
    });

    it("ensures endQclk > startQclk for every span", () => {
      const q1asm = `
          set_awg_gain 16384, 0
          play      0, 0, 32
          stop
      `.trim();

      const annotations: GateAnnotation[] = [
        { startAddr: 0, endAddr: 1, label: "Pulse", gate: "X" },
      ];

      const prog = buildProgram([{ id: 0, q1asm, annotations }]);
      const timeline = analyzeQbloxTimeline(prog);

      for (const span of timeline.cores[0].gateSpans) {
        expect(span.endQclk).toBeGreaterThan(span.startQclk);
      }
    });
  });

  describe("multi-sequencer timeline", () => {
    it("produces one CoreTimeline per sequencer", () => {
      const q1asm = `
          wait      50
          wait_sync 4
          stop
      `.trim();

      const prog = buildProgram([
        { id: 0, q1asm },
        { id: 1, q1asm },
        { id: 2, q1asm },
      ]);
      const timeline = analyzeQbloxTimeline(prog);

      expect(timeline.cores).toHaveLength(3);
      expect(timeline.cores[0].coreId).toBe(0);
      expect(timeline.cores[1].coreId).toBe(1);
      expect(timeline.cores[2].coreId).toBe(2);
    });

    it("totalCycles equals the max across all cores", () => {
      const short = `
          wait      50
          stop
      `.trim();
      const long = `
          wait      200
          stop
      `.trim();

      const prog = buildProgram([
        { id: 0, q1asm: short },
        { id: 1, q1asm: long },
      ]);
      const timeline = analyzeQbloxTimeline(prog);

      expect(timeline.totalCycles).toBe(
        Math.max(timeline.cores[0].totalQclk, timeline.cores[1].totalQclk),
      );
      expect(timeline.totalCycles).toBeGreaterThanOrEqual(200);
    });
  });

  describe("ProgramTimeline type shape", () => {
    it("satisfies the ProgramTimeline interface", () => {
      const q1asm = `
          set_awg_gain 16384, 0
          play      0, 0, 32
          stop
      `.trim();

      const prog = buildProgram([{ id: 0, q1asm }]);
      const timeline: ProgramTimeline = analyzeQbloxTimeline(prog);

      expect(timeline).toHaveProperty("cores");
      expect(timeline).toHaveProperty("totalCycles");
      expect(timeline).toHaveProperty("totalNs");
      expect(timeline).toHaveProperty("syncBarriers");
      expect(timeline).toHaveProperty("timeUnit");
      expect(Array.isArray(timeline.cores)).toBe(true);
      expect(Array.isArray(timeline.syncBarriers)).toBe(true);
    });
  });
});
