import { describe, expect, it, beforeEach } from "vitest";
import {
  useControllerStore,
  getBackend,
  getCapabilities,
} from "../../stores/controllerStore";
import { buildQbloxRabiProgram, buildQbloxBellProgram } from "../../simulation/qbloxMockPrograms";
import { QBLOX_CAPABILITIES } from "../../simulation/qbloxVM";
import { QUBIC_CAPABILITIES } from "../../simulation/qubicBackendAdapter";

function resetStore() {
  useControllerStore.getState().setBackend("qubic");
  useControllerStore.setState({
    playback: "stopped",
    speed: 0.5,
    selectedCore: 0,
    breakpoints: new Set(),
  });
}

describe("controllerStore", () => {
  beforeEach(() => {
    resetStore();
  });

  describe("getBackend and getCapabilities", () => {
    it("returns a backend object with the ControllerBackend interface", () => {
      const backend = getBackend();
      expect(backend).toBeDefined();
      expect(typeof backend.loadProgram).toBe("function");
      expect(typeof backend.step).toBe("function");
      expect(typeof backend.reset).toBe("function");
      expect(typeof backend.allDone).toBe("function");
      expect(typeof backend.snapshotAll).toBe("function");
    });

    it("returns capabilities matching the current backend", () => {
      const caps = getCapabilities();
      expect(caps.id).toBe("qubic");
      expect(caps).toEqual(QUBIC_CAPABILITIES);
    });
  });

  describe("backend switching", () => {
    it("starts with qubic backend", () => {
      const state = useControllerStore.getState();
      expect(state.backendType).toBe("qubic");
      expect(getCapabilities().id).toBe("qubic");
    });

    it("switches to qblox backend", () => {
      useControllerStore.getState().setBackend("qblox");

      const state = useControllerStore.getState();
      expect(state.backendType).toBe("qblox");
      expect(getCapabilities().id).toBe("qblox");
      expect(getCapabilities()).toEqual(QBLOX_CAPABILITIES);
    });

    it("switches back to qubic from qblox", () => {
      useControllerStore.getState().setBackend("qblox");
      expect(useControllerStore.getState().backendType).toBe("qblox");

      useControllerStore.getState().setBackend("qubic");
      expect(useControllerStore.getState().backendType).toBe("qubic");
      expect(getCapabilities().id).toBe("qubic");
    });

    it("resets program state on backend switch", () => {
      useControllerStore.getState().setBackend("qblox");
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);
      expect(useControllerStore.getState().programName).toBe("Rabi Sweep");

      useControllerStore.getState().setBackend("qubic");
      const state = useControllerStore.getState();
      expect(state.programName).toBe("");
      expect(state.numCores).toBe(0);
      expect(state.playback).toBe("stopped");
    });
  });

  describe("program load, step, and snapshot", () => {
    beforeEach(() => {
      useControllerStore.getState().setBackend("qblox");
    });

    it("loads a program and sets metadata", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);

      const state = useControllerStore.getState();
      expect(state.programName).toBe("Rabi Sweep");
      expect(state.numCores).toBe(1);
      expect(state.globalCycle).toBe(0);
      expect(state.allDone).toBe(false);
      expect(state.playback).toBe("stopped");
      expect(state.selectedCore).toBe(0);
    });

    it("step advances the global cycle", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);

      const before = useControllerStore.getState().globalCycle;
      useControllerStore.getState().step();
      const after = useControllerStore.getState().globalCycle;

      expect(after).toBeGreaterThan(before);
    });

    it("step updates coreStates", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);

      const before = useControllerStore.getState().coreStates;
      expect(before).toHaveLength(1);

      useControllerStore.getState().step();
      const after = useControllerStore.getState().coreStates;
      expect(after).toHaveLength(1);
    });

    it("stepping a finished program stops playback", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);

      for (let i = 0; i < 10000; i++) {
        useControllerStore.getState().step();
        if (useControllerStore.getState().allDone) break;
      }

      expect(useControllerStore.getState().playback).toBe("stopped");
    });

    it("reset brings globalCycle back to 0", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);
      useControllerStore.getState().step();
      useControllerStore.getState().step();
      expect(useControllerStore.getState().globalCycle).toBeGreaterThan(0);

      useControllerStore.getState().reset();
      expect(useControllerStore.getState().globalCycle).toBe(0);
      expect(useControllerStore.getState().allDone).toBe(false);
    });
  });

  describe("stepN", () => {
    beforeEach(() => {
      useControllerStore.getState().setBackend("qblox");
    });

    it("advances multiple cycles at once", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);

      useControllerStore.getState().stepN(10);
      expect(useControllerStore.getState().globalCycle).toBe(10);
    });

    it("stops at allDone even if n is larger", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);

      useControllerStore.getState().stepN(100000);
      expect(useControllerStore.getState().allDone).toBe(true);
      expect(useControllerStore.getState().playback).toBe("stopped");
    });
  });

  describe("stepBack", () => {
    beforeEach(() => {
      useControllerStore.getState().setBackend("qblox");
    });

    it("does nothing at cycle 0", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);

      expect(useControllerStore.getState().globalCycle).toBe(0);
      useControllerStore.getState().stepBack();
      expect(useControllerStore.getState().globalCycle).toBe(0);
    });

    it("goes back one cycle from cycle N", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);

      useControllerStore.getState().stepN(5);
      const cycleBeforeBack = useControllerStore.getState().globalCycle;
      expect(cycleBeforeBack).toBe(5);

      useControllerStore.getState().stepBack();
      const cycleAfterBack = useControllerStore.getState().globalCycle;
      expect(cycleAfterBack).toBe(cycleBeforeBack - 1);
    });

    it("sets playback to paused after stepBack", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);

      useControllerStore.getState().stepN(3);
      useControllerStore.getState().stepBack();

      expect(useControllerStore.getState().playback).toBe("paused");
    });
  });

  describe("breakpoints", () => {
    beforeEach(() => {
      useControllerStore.getState().setBackend("qblox");
    });

    it("starts with empty breakpoints", () => {
      expect(useControllerStore.getState().breakpoints.size).toBe(0);
    });

    it("toggleBreakpoint adds a breakpoint", () => {
      useControllerStore.getState().toggleBreakpoint(5);
      expect(useControllerStore.getState().breakpoints.has(5)).toBe(true);
    });

    it("toggleBreakpoint removes an existing breakpoint", () => {
      useControllerStore.getState().toggleBreakpoint(5);
      expect(useControllerStore.getState().breakpoints.has(5)).toBe(true);

      useControllerStore.getState().toggleBreakpoint(5);
      expect(useControllerStore.getState().breakpoints.has(5)).toBe(false);
    });

    it("supports multiple breakpoints", () => {
      useControllerStore.getState().toggleBreakpoint(1);
      useControllerStore.getState().toggleBreakpoint(3);
      useControllerStore.getState().toggleBreakpoint(7);

      const bp = useControllerStore.getState().breakpoints;
      expect(bp.size).toBe(3);
      expect(bp.has(1)).toBe(true);
      expect(bp.has(3)).toBe(true);
      expect(bp.has(7)).toBe(true);
    });

    it("stepN stops at a breakpoint", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);

      useControllerStore.getState().stepN(3);
      const pc = useControllerStore.getState().coreStates[0].pc;

      useControllerStore.getState().reset();
      useControllerStore.getState().toggleBreakpoint(pc);
      useControllerStore.getState().stepN(1000);

      expect(useControllerStore.getState().globalCycle).toBeLessThanOrEqual(1000);
      expect(useControllerStore.getState().playback).toBe("stopped");
    });

    it("loadProgram clears breakpoints", () => {
      useControllerStore.getState().toggleBreakpoint(5);
      expect(useControllerStore.getState().breakpoints.size).toBe(1);

      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);
      expect(useControllerStore.getState().breakpoints.size).toBe(0);
    });
  });

  describe("speed bounds", () => {
    it("defaults speed to 0.5", () => {
      expect(useControllerStore.getState().speed).toBe(0.5);
    });

    it("setSpeed clamps to [0.01, 1]", () => {
      useControllerStore.getState().setSpeed(2.0);
      expect(useControllerStore.getState().speed).toBe(1);

      useControllerStore.getState().setSpeed(-1);
      expect(useControllerStore.getState().speed).toBe(0.01);

      useControllerStore.getState().setSpeed(0);
      expect(useControllerStore.getState().speed).toBe(0.01);
    });

    it("setSpeed accepts values within range", () => {
      useControllerStore.getState().setSpeed(0.75);
      expect(useControllerStore.getState().speed).toBe(0.75);

      useControllerStore.getState().setSpeed(0.01);
      expect(useControllerStore.getState().speed).toBe(0.01);

      useControllerStore.getState().setSpeed(1.0);
      expect(useControllerStore.getState().speed).toBe(1.0);
    });
  });

  describe("snapshot shape", () => {
    beforeEach(() => {
      useControllerStore.getState().setBackend("qblox");
    });

    it("coreStates is an array of SequencerSnapshot objects", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);
      useControllerStore.getState().step();

      const { coreStates } = useControllerStore.getState();
      expect(Array.isArray(coreStates)).toBe(true);
      expect(coreStates).toHaveLength(1);

      const core = coreStates[0];
      expect(core).toHaveProperty("id");
      expect(core).toHaveProperty("label");
      expect(core).toHaveProperty("pc");
      expect(core).toHaveProperty("timeRef");
      expect(core).toHaveProperty("done");
      expect(core).toHaveProperty("registers");
      expect(core).toHaveProperty("activeBlock");
      expect(core).toHaveProperty("currentInstrText");
      expect(core).toHaveProperty("instructions");
      expect(core).toHaveProperty("pulseTrace");
      expect(core).toHaveProperty("syncTrace");
      expect(core).toHaveProperty("envelopes");
      expect(core).toHaveProperty("lastWrittenReg");
      expect(core).toHaveProperty("lastReadRegs");
    });

    it("registers is an Int32Array", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);
      useControllerStore.getState().step();

      const { coreStates } = useControllerStore.getState();
      expect(coreStates[0].registers).toBeInstanceOf(Int32Array);
    });

    it("multi-sequencer program shows all cores in snapshot", () => {
      const prog = buildQbloxBellProgram();
      useControllerStore.getState().loadProgram(prog);

      const { coreStates, numCores } = useControllerStore.getState();
      expect(numCores).toBe(2);
      expect(coreStates).toHaveLength(2);
      expect(coreStates[0].id).not.toBe(coreStates[1].id);
    });

    it("instructions array is populated", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);

      const { coreStates } = useControllerStore.getState();
      expect(coreStates[0].instructions.length).toBeGreaterThan(0);

      for (const instr of coreStates[0].instructions) {
        expect(instr).toHaveProperty("text");
        expect(instr).toHaveProperty("kind");
        expect(typeof instr.text).toBe("string");
        expect(typeof instr.kind).toBe("string");
      }
    });

    it("extraState contains qblox-specific fields", () => {
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);
      useControllerStore.getState().step();

      const { coreStates } = useControllerStore.getState();
      const extra = coreStates[0].extraState;
      expect(extra).toBeDefined();
      expect(extra).toHaveProperty("gainI");
      expect(extra).toHaveProperty("gainQ");
      expect(extra).toHaveProperty("ncoFreqSteps");
      expect(extra).toHaveProperty("classicalBlock");
      expect(extra).toHaveProperty("rtBlock");
      expect(extra).toHaveProperty("moduleType");
    });
  });

  describe("playback controls", () => {
    it("play sets playback to playing", () => {
      useControllerStore.getState().play();
      expect(useControllerStore.getState().playback).toBe("playing");
    });

    it("pause sets playback to paused", () => {
      useControllerStore.getState().play();
      useControllerStore.getState().pause();
      expect(useControllerStore.getState().playback).toBe("paused");
    });

    it("stop resets and sets playback to stopped", () => {
      useControllerStore.getState().setBackend("qblox");
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);
      useControllerStore.getState().stepN(5);
      useControllerStore.getState().play();

      useControllerStore.getState().stop();
      expect(useControllerStore.getState().playback).toBe("stopped");
      expect(useControllerStore.getState().globalCycle).toBe(0);
    });
  });

  describe("selectedCore", () => {
    it("defaults to 0", () => {
      expect(useControllerStore.getState().selectedCore).toBe(0);
    });

    it("setSelectedCore updates the value", () => {
      useControllerStore.getState().setSelectedCore(2);
      expect(useControllerStore.getState().selectedCore).toBe(2);
    });

    it("loadProgram resets selectedCore to 0", () => {
      useControllerStore.getState().setBackend("qblox");
      useControllerStore.getState().setSelectedCore(3);
      const prog = buildQbloxRabiProgram();
      useControllerStore.getState().loadProgram(prog);
      expect(useControllerStore.getState().selectedCore).toBe(0);
    });
  });
});
