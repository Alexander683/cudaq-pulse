import { describe, expect, it } from "vitest";
import { buildTimeline, controllerReadoutRoutes, getWaveforms, scheduleEvents, sourceQuery, type RecordedRun } from "./recordedTypes";

describe("recorded controller exports", () => {
  it("preserves explicit nanoseconds, converts clocks, and omits unavailable timing", () => {
    const events = scheduleEvents({ clock_ghz: 2, duration_ns: 32, events: [
      { operation: "drive", start_cycles: 8, duration_cycles: 64, line: 0 },
      { operation: "acquire", start_ns: 9, end_ns: 12, line: 0, conditions: [{ arm: true }] },
      { operation: "move", source_line: 14, channel: "motion" },
    ] });
    expect(events[0]).toMatchObject({ lane: "line 0", start: 4, duration: 32, unit: "ns" });
    expect(events[1]).toMatchObject({ start: 9, duration: 3, conditions: [{ arm: true }] });
    expect(events[2].start).toBeUndefined();
    const timeline = buildTimeline(events, { duration_ns: 32 });
    expect(timeline.max).toBe(36);
    expect(timeline.hiddenTiming).toBe(1);
    expect(timeline.lanes).toMatchObject([{ label: "line 0", tiers: 2 }]);
  });

  it("does not draw incomparable units as one coordinate system", () => {
    const events = scheduleEvents([
      { operation: "delay", start: 4, end: 8 },
      { operation: "drive", start_ns: 7, duration_ns: 2 },
    ]);
    const trace = buildTimeline(events, undefined);
    expect(trace.unit).toBe("ticks");
    expect(trace.hiddenTiming).toBe(1);
    expect(trace.lanes[0].events).toHaveLength(1);
  });

  it("opens only pinned sources and preserves point and source-map line", () => {
    const run: RecordedRun = {
      id: "record",
      action: "run",
      status: "succeeded",
      recipe: { routine: { source: "routines/live.rs" } },
      files: { "routines/live.rs": {}, "routines/dependency.rs": {} },
    };
    const [known, missing] = scheduleEvents([
      { operation: "drive", source: { path: "/snapshot/routines/dependency.rs", line: 11 } },
      { operation: "drive", source: { path: "/snapshot/inaccessible.rs", line: 20 } },
    ]);
    expect(sourceQuery(run, { index: 76 }, known)).toMatchObject({
      path: "routines/dependency.rs", line: "11",
      href: "/?run=record&source=routines%2Fdependency.rs&line=11&point=76",
    });
    expect(sourceQuery(run, undefined, missing)).toMatchObject({ path: "routines/live.rs", line: null });
  });

  it("reads recorded I/Q samples without generating missing samples", () => {
    const samples = getWaveforms({ sample_rate_ghz: 2, waveforms: [{ shape: "square" }], samples: [{ re: [0, 1], im: [0, 0] }],
      events: [{ kind: "drive", waveform: 0 }, { kind: "drive", waveform: { shape: "gaussian" } }, { kind: "wait" }],
    });
    expect(samples).toHaveLength(2);
    expect(samples[0]).toMatchObject({ definition: { shape: "square" }, i: [0, 1], q: [0, 0], rate: 2 });
    expect(samples[1]).toMatchObject({ definition: { shape: "gaussian" }, i: [], q: [] });
  });

  it("reads compact loop waveforms once and resolves their physical carrier", () => {
    const waveforms = getWaveforms({
      format: "cudaq-pulse.controller/2", sample_rate_ghz: 4, lines: [{ line: 7, qudits: [2] }],
      waveforms: [{ shape: "square" }], samples: [{ re: [0.5], im: [0] }],
      events: [{ kind: "loop", trips: 30, body: [{ kind: "play", line: 7, waveform: 0,
        tones: [{ frequency_hz: 5e9, phase_rad: 0.1 }] }] }],
    });
    expect(waveforms).toEqual([expect.objectContaining({
      loopBody: true, event: expect.objectContaining({ qudit: 2, frequency_hz: 5e9, phase_rad: 0.1 }),
      i: [0.5], q: [0], rate: 4,
    })]);
  });

  it("reads physical readout places separately from logical controller lines", () => {
    const controller = {
      format: "cudaq-pulse.controller/1",
      controller: 1,
      limits: { backend: "qblox", model: "QRM", version: "1" },
      lines: [
        { role: "drive", line: 0, qudit: 0, line_place: 2 },
        { role: "readout", line: 1, qudit: 3, line_place: 2 },
        { role: "readout", line: 4, qudit: 0, line_place: 0 },
      ],
    };
    expect(controllerReadoutRoutes(controller)).toEqual([
      { logicalLine: 1, qudit: 3, controller: 1, driver: "qblox · QRM · 1", physicalPlace: 2 },
      { logicalLine: 4, qudit: 0, controller: 1, driver: "qblox · QRM · 1", physicalPlace: 0 },
    ]);
    expect(controllerReadoutRoutes({ ...controller, format: "cudaq-pulse.controller/2" })).toEqual([]);
  });

  it("does not infer omitted physical places or controller metadata", () => {
    expect(controllerReadoutRoutes({
      format: "cudaq-pulse.controller/1",
      limits: null,
      lines: [{ role: "readout", line: 2, qudit: 0 }, { role: "readout", line: "3" }],
    })).toEqual([{ logicalLine: 2, qudit: 0, controller: undefined, driver: undefined, physicalPlace: undefined }]);
  });
});
