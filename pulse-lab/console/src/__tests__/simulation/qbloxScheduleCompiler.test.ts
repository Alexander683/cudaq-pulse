import { describe, expect, it } from "vitest";
import { compileScheduleToQblox } from "../../simulation/qbloxScheduleCompiler";
import { QBLOX_HW } from "../../simulation/qbloxTypes";
import { InterpolationType } from "../../types/pulse";
import type { PulseSchedule, PulseSegment, DriveEvent } from "../../types/pulse";

function makeDrive(overrides: Partial<DriveEvent> = {}): DriveEvent {
  return {
    qubit: 0,
    amplitude_ghz: 0.5,
    amplitude_q_ghz: 0,
    frequency_ghz: 5.0,
    phase_offset: 0,
    start_sample: 0,
    duration_samples: 32,
    interpolation: InterpolationType.LINEAR,
    envelope_i: Array(32).fill(1.0),
    envelope_q: Array(32).fill(0),
    ...overrides,
  };
}

function makeSegment(overrides: Partial<PulseSegment> = {}): PulseSegment {
  return {
    drives: [],
    duration_samples: 100,
    affected_qubits: [0],
    is_measurement: false,
    measurement_qubit: 0,
    ...overrides,
  };
}

describe("compileScheduleToQblox", () => {
  it("returns 0 sequencers for an empty schedule", () => {
    const schedule: PulseSchedule = { segments: [] };
    const result = compileScheduleToQblox(schedule);

    expect(result.numSequencers).toBe(0);
    expect(result.sequencerPrograms).toHaveLength(0);
    expect(result.name).toBe("Empty Schedule");
  });

  it("returns 0 sequencers when segments have no qubits", () => {
    const schedule: PulseSchedule = {
      segments: [makeSegment({ affected_qubits: [], drives: [] })],
    };
    const result = compileScheduleToQblox(schedule);
    expect(result.numSequencers).toBe(0);
  });

  describe("single qubit drive", () => {
    it("produces correct Q1ASM with set_freq, set_awg_gain, and play", () => {
      const drive = makeDrive({ qubit: 0, frequency_ghz: 5.0, amplitude_ghz: 0.5 });
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [drive],
            affected_qubits: [0],
            duration_samples: 100,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);

      expect(result.numSequencers).toBe(1);
      expect(result.sequencerPrograms).toHaveLength(1);

      const seq = result.sequencerPrograms[0];
      expect(seq.sequencerId).toBe(0);
      expect(seq.label).toBe("Seq0");

      const asm = seq.q1asm;
      expect(asm).toContain("set_freq");
      expect(asm).toContain("set_awg_gain");
      expect(asm).toContain("play");
      expect(asm).toContain("stop");
    });

    it("computes NCO frequency steps correctly", () => {
      const freqGhz = 5.0;
      const drive = makeDrive({ frequency_ghz: freqGhz });
      const schedule: PulseSchedule = {
        segments: [makeSegment({ drives: [drive], affected_qubits: [0] })],
      };

      const result = compileScheduleToQblox(schedule);
      const asm = result.sequencerPrograms[0].q1asm;

      const expectedSteps = Math.round(freqGhz * 1e9 * QBLOX_HW.NCO_FREQ_STEPS_PER_HZ);
      expect(asm).toContain(`set_freq  ${expectedSteps}`);
    });

    it("clamps gain to [-GAIN_MAX, GAIN_MAX]", () => {
      const drive = makeDrive({ amplitude_ghz: 0.5, amplitude_q_ghz: 0 });
      const schedule: PulseSchedule = {
        segments: [makeSegment({ drives: [drive], affected_qubits: [0] })],
      };

      const result = compileScheduleToQblox(schedule);
      const asm = result.sequencerPrograms[0].q1asm;

      const expectedGain = Math.round(0.5 * QBLOX_HW.GAIN_MAX);
      expect(asm).toContain(`set_awg_gain ${expectedGain}, 0`);
    });

    it("uploads envelope as waveform entry", () => {
      const envI = [0, 0.5, 1.0, 0.5, 0];
      const envQ = [0, 0, 0, 0, 0];
      const drive = makeDrive({ envelope_i: envI, envelope_q: envQ });
      const schedule: PulseSchedule = {
        segments: [makeSegment({ drives: [drive], affected_qubits: [0] })],
      };

      const result = compileScheduleToQblox(schedule);
      const waveforms = result.sequencerPrograms[0].waveforms;

      expect(waveforms.length).toBeGreaterThanOrEqual(1);
      const wf = waveforms[0];
      expect(wf.samplesI).toEqual(envI);
      expect(wf.samplesQ).toEqual(envQ);
    });

    it("enforces MIN_RT_INTERVAL_NS on play duration", () => {
      const drive = makeDrive({ duration_samples: 1 });
      const schedule: PulseSchedule = {
        segments: [makeSegment({ drives: [drive], affected_qubits: [0] })],
      };

      const result = compileScheduleToQblox(schedule);
      const asm = result.sequencerPrograms[0].q1asm;
      const playMatch = asm.match(/play\s+\d+,\s*\d+,\s*(\d+)/);
      expect(playMatch).not.toBeNull();
      const playDur = parseInt(playMatch![1], 10);
      expect(playDur).toBeGreaterThanOrEqual(QBLOX_HW.MIN_RT_INTERVAL_NS);
    });
  });

  describe("multi-qubit schedule", () => {
    it("produces multiple sequencer programs", () => {
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [
              makeDrive({ qubit: 0 }),
              makeDrive({ qubit: 1 }),
            ],
            affected_qubits: [0, 1],
            duration_samples: 50,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);

      expect(result.numSequencers).toBe(2);
      expect(result.sequencerPrograms).toHaveLength(2);
      expect(result.sequencerPrograms[0].sequencerId).toBe(0);
      expect(result.sequencerPrograms[1].sequencerId).toBe(1);
    });

    it("inserts wait_sync barriers when multiple sequencers exist", () => {
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [makeDrive({ qubit: 0 }), makeDrive({ qubit: 1 })],
            affected_qubits: [0, 1],
            duration_samples: 50,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);

      for (const seq of result.sequencerPrograms) {
        expect(seq.q1asm).toContain("wait_sync");
      }
    });

    it("does NOT insert wait_sync for single-sequencer schedule", () => {
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [makeDrive({ qubit: 0 })],
            affected_qubits: [0],
            duration_samples: 50,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);
      expect(result.sequencerPrograms[0].q1asm).not.toContain("wait_sync");
    });

    it("sorts sequencer IDs by qubit index", () => {
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [makeDrive({ qubit: 3 }), makeDrive({ qubit: 1 })],
            affected_qubits: [3, 1],
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);
      expect(result.sequencerPrograms[0].sequencerId).toBe(1);
      expect(result.sequencerPrograms[1].sequencerId).toBe(3);
    });
  });

  describe("measurement path", () => {
    it("allocates readout waveform with correct index", () => {
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [],
            affected_qubits: [0],
            is_measurement: true,
            measurement_qubit: 0,
            duration_samples: 200,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);
      const seq = result.sequencerPrograms[0];

      const roWaveform = seq.waveforms.find((w) => w.name.startsWith("readout_"));
      expect(roWaveform).toBeDefined();
      expect(roWaveform!.samplesI).toHaveLength(200);
      expect(roWaveform!.samplesI.every((v) => v === 1.0)).toBe(true);
      expect(roWaveform!.samplesQ.every((v) => v === 0)).toBe(true);
    });

    it("emits play + acquire instructions for measurement", () => {
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [],
            affected_qubits: [0],
            is_measurement: true,
            measurement_qubit: 0,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);
      const asm = result.sequencerPrograms[0].q1asm;

      expect(asm).toContain("set_awg_gain 16384, 0");
      expect(asm).toContain("play");
      expect(asm).toContain("acquire");
    });

    it("increments waveform index after a drive waveform", () => {
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [makeDrive({ qubit: 0 })],
            affected_qubits: [0],
            is_measurement: true,
            measurement_qubit: 0,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);
      const seq = result.sequencerPrograms[0];

      const driveWf = seq.waveforms.find((w) => w.name.startsWith("wf_"));
      const roWf = seq.waveforms.find((w) => w.name.startsWith("readout_"));
      expect(driveWf).toBeDefined();
      expect(roWf).toBeDefined();
      expect(roWf!.index).toBeGreaterThan(driveWf!.index);
    });
  });

  describe("sample rate conversion", () => {
    it("uses default rate of 1.0 when not specified", () => {
      const dur = 100;
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [],
            affected_qubits: [0],
            duration_samples: dur,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);
      const asm = result.sequencerPrograms[0].q1asm;
      expect(asm).toContain(`wait      ${dur}`);
    });

    it("scales segment duration by sampleRateGhz", () => {
      const dur = 100;
      const rate = 2.0;
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [],
            affected_qubits: [0],
            duration_samples: dur,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule, rate);
      const asm = result.sequencerPrograms[0].q1asm;
      const expectedNs = Math.round(dur / rate);
      expect(asm).toContain(`wait      ${expectedNs}`);
    });

    it("scales drive play duration by sampleRateGhz", () => {
      const driveDur = 64;
      const rate = 2.0;
      const drive = makeDrive({ duration_samples: driveDur });
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [drive],
            affected_qubits: [0],
            duration_samples: 200,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule, rate);
      const asm = result.sequencerPrograms[0].q1asm;

      const expectedPlayNs = Math.max(
        Math.round(driveDur / rate),
        QBLOX_HW.MIN_RT_INTERVAL_NS,
      );
      const playMatch = asm.match(/play\s+\d+,\s*\d+,\s*(\d+)/);
      expect(playMatch).not.toBeNull();
      expect(parseInt(playMatch![1], 10)).toBe(expectedPlayNs);
    });
  });

  describe("gate annotations", () => {
    it("produces gate annotations array parallel to sequencer programs", () => {
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [makeDrive({ qubit: 0 })],
            affected_qubits: [0],
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);

      expect(result.gateAnnotations).toBeDefined();
      expect(result.gateAnnotations).toHaveLength(result.numSequencers);
    });

    it("annotates drive segments with Rθ gate for non-zero frequency", () => {
      const drive = makeDrive({ frequency_ghz: 5.0 });
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [drive],
            affected_qubits: [0],
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);
      const annotations = result.gateAnnotations![0];

      const driveAnn = annotations.find((a) => a.gate === "Rθ");
      expect(driveAnn).toBeDefined();
      expect(driveAnn!.label).toContain("Drive");
      expect(driveAnn!.startAddr).toBeLessThan(driveAnn!.endAddr);
    });

    it("annotates zero-frequency drive as IDLE", () => {
      const drive = makeDrive({ frequency_ghz: 0 });
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [drive],
            affected_qubits: [0],
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);
      const annotations = result.gateAnnotations![0];

      const idleAnn = annotations.find((a) => a.gate === "IDLE");
      expect(idleAnn).toBeDefined();
    });

    it("annotates measurement segments with M gate", () => {
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [],
            affected_qubits: [0],
            is_measurement: true,
            measurement_qubit: 0,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);
      const annotations = result.gateAnnotations![0];

      const measAnn = annotations.find((a) => a.gate === "M");
      expect(measAnn).toBeDefined();
      expect(measAnn!.label).toContain("Meas");
    });

    it("assigns correct address ranges to annotations", () => {
      const schedule: PulseSchedule = {
        segments: [
          makeSegment({
            drives: [makeDrive({ qubit: 0 })],
            affected_qubits: [0],
            is_measurement: true,
            measurement_qubit: 0,
          }),
        ],
      };

      const result = compileScheduleToQblox(schedule);
      const annotations = result.gateAnnotations![0];

      expect(annotations.length).toBeGreaterThanOrEqual(2);
      for (const ann of annotations) {
        expect(ann.startAddr).toBeLessThanOrEqual(ann.endAddr);
        expect(ann.startAddr).toBeGreaterThanOrEqual(0);
      }
      const driveAnn = annotations.find((a) => a.gate === "Rθ" || a.gate === "IDLE")!;
      const measAnn = annotations.find((a) => a.gate === "M")!;
      expect(driveAnn.endAddr).toBeLessThanOrEqual(measAnn.startAddr);
    });
  });
});
