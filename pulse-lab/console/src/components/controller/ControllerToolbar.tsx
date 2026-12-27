import { useCallback, useRef, useEffect, useState } from "react";
import { useControllerStore } from "../../stores/controllerStore";
import { useAnimationLoop } from "../../hooks/useAnimationLoop";
import { DEMO_PROGRAMS, getDefaultProgram } from "../../simulation/qubicMockPrograms";
import { QBLOX_DEMO_PROGRAMS, getDefaultQbloxProgram } from "../../simulation/qbloxMockPrograms";
import { useExperimentStore } from "../../stores/experimentStore";
import { compileSchedule } from "../../simulation/scheduleCompiler";
import { compileScheduleToQblox } from "../../simulation/qbloxScheduleCompiler";
import { HW } from "../../simulation/qubicTypes";
import { QBLOX_HW } from "../../simulation/qbloxTypes";
import type { BackendType } from "../../simulation/controllerBackend";
import { getBackend } from "../../stores/controllerStore";

const BASE_CYCLES_PER_SECOND = 100;

const ControllerToolbar = () => {
  const backendType = useControllerStore((s) => s.backendType);
  const playback = useControllerStore((s) => s.playback);
  const speed = useControllerStore((s) => s.speed);
  const selectedCore = useControllerStore((s) => s.selectedCore);
  const numCores = useControllerStore((s) => s.numCores);
  const globalCycle = useControllerStore((s) => s.globalCycle);
  const allDone = useControllerStore((s) => s.allDone);
  const programName = useControllerStore((s) => s.programName);
  const coreStates = useControllerStore((s) => s.coreStates);

  const setBackend = useControllerStore((s) => s.setBackend);
  const loadProgram = useControllerStore((s) => s.loadProgram);
  const step = useControllerStore((s) => s.step);
  const stepN = useControllerStore((s) => s.stepN);
  const stepBack = useControllerStore((s) => s.stepBack);
  const play = useControllerStore((s) => s.play);
  const pause = useControllerStore((s) => s.pause);
  const stop = useControllerStore((s) => s.stop);
  const setSpeed = useControllerStore((s) => s.setSpeed);
  const setSelectedCore = useControllerStore((s) => s.setSelectedCore);

  const schedule = useExperimentStore((s) => s.schedule);

  const isQblox = backendType === "qblox";
  const demoPrograms = isQblox ? QBLOX_DEMO_PROGRAMS : DEMO_PROGRAMS;
  const maxQubits = isQblox ? QBLOX_HW.SEQUENCERS_PER_QCM : HW.MAX_QUBITS;
  const coreLabel = isQblox ? "Seq" : "Core";

  const [programValue, setProgramValue] = useState("0");
  const [assignedQubits, setAssignedQubits] = useState<number[]>(demoPrograms[0].defaultQubits);

  useEffect(() => {
    if (numCores === 0) {
      const prog = isQblox ? getDefaultQbloxProgram() : getDefaultProgram();
      loadProgram(prog);
      setProgramValue("0");
      setAssignedQubits(demoPrograms[0].defaultQubits);
    }
  }, [numCores, loadProgram, isQblox, demoPrograms]);

  const handleBackendSwitch = useCallback((type: BackendType) => {
    pause();
    setBackend(type);
    const progs = type === "qblox" ? QBLOX_DEMO_PROGRAMS : DEMO_PROGRAMS;
    const defaultProg = type === "qblox" ? getDefaultQbloxProgram() : getDefaultProgram();
    setProgramValue("0");
    setAssignedQubits(progs[0].defaultQubits);
    loadProgram(defaultProg);
  }, [setBackend, loadProgram, pause]);

  const playbackRef = useRef(playback);
  playbackRef.current = playback;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const stepNRef = useRef(stepN);
  stepNRef.current = stepN;
  const lastTickRef = useRef(0);
  const accumulatorRef = useRef(0);

  useAnimationLoop(
    useCallback(() => {
      if (playbackRef.current !== "playing") {
        lastTickRef.current = 0;
        accumulatorRef.current = 0;
        return;
      }
      const now = performance.now();
      if (lastTickRef.current === 0) {
        lastTickRef.current = now;
        return;
      }
      const deltaMs = Math.min(now - lastTickRef.current, 100);
      lastTickRef.current = now;
      accumulatorRef.current += (deltaMs / 1000) * BASE_CYCLES_PER_SECOND * speedRef.current;
      const steps = Math.floor(accumulatorRef.current);
      if (steps > 0) {
        accumulatorRef.current -= steps;
        stepNRef.current(steps);
      }
    }, []),
    30,
  );

  const handleProgramSelect = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const val = e.target.value;
      if (!val) return;
      const idx = parseInt(val);
      if (idx === -1 && schedule) {
        const compiled = isQblox
          ? compileScheduleToQblox(schedule)
          : compileSchedule(schedule);
        loadProgram(compiled, schedule);
      } else if (idx >= 0 && idx < demoPrograms.length) {
        const entry = demoPrograms[idx];
        setAssignedQubits(entry.defaultQubits);
        loadProgram(entry.build({ qubits: entry.defaultQubits }));
      }
      setProgramValue(val);
    },
    [loadProgram, schedule, demoPrograms, isQblox],
  );

  const selectedProgramIdx = parseInt(programValue);
  const selectedEntry = selectedProgramIdx >= 0 && selectedProgramIdx < demoPrograms.length
    ? demoPrograms[selectedProgramIdx]
    : null;

  const handleQubitToggle = useCallback(
    (qubitId: number) => {
      if (!selectedEntry) return;
      setAssignedQubits((prev) => {
        let next: number[];
        if (selectedEntry.qubitCount === 1) {
          next = [qubitId];
        } else {
          if (prev.includes(qubitId)) {
            if (prev.length <= 2) return prev;
            next = prev.filter((q) => q !== qubitId);
          } else {
            next = [...prev, qubitId].sort((a, b) => a - b);
          }
        }
        loadProgram(selectedEntry.build({ qubits: next }));
        return next;
      });
    },
    [selectedEntry, loadProgram],
  );

  const handleRecompile = useCallback(() => {
    if (schedule) {
      const compiled = isQblox
        ? compileScheduleToQblox(schedule)
        : compileSchedule(schedule);
      loadProgram(compiled, schedule);
      setProgramValue("-1");
    }
  }, [loadProgram, schedule, isQblox]);

  const cs = coreStates[selectedCore];
  const totalInstrs = cs?.instructions.length ?? 0;
  const currentPC = cs?.pc ?? 0;
  const progress = totalInstrs > 0 ? Math.min((currentPC / totalInstrs) * 100, 100) : 0;
  const simTimeRef = coreStates.length > 0
    ? Math.max(...coreStates.map((c) => c.timeRef))
    : 0;
  const elapsedNs = isQblox ? simTimeRef : simTimeRef * HW.CLOCK_PERIOD_NS;

  return (
    <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* Backend selector */}
        <div className="flex items-center rounded border border-[var(--border)] overflow-hidden text-[10px]">
          {(["qubic", "qblox"] as BackendType[]).map((bt) => (
            <button
              key={bt}
              onClick={() => handleBackendSwitch(bt)}
              className={`px-2 py-1 transition-colors ${
                backendType === bt
                  ? "bg-[var(--accent)] text-black font-bold"
                  : "bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              {bt === "qubic" ? "QubiC" : "Qblox"}
            </button>
          ))}
        </div>

        {/* Program selector */}
        <select
          value={programValue}
          onChange={handleProgramSelect}
          className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[10px] text-[var(--text)]"
        >
          {demoPrograms.map((p, i) => (
            <option key={p.label} value={i}>{p.label}</option>
          ))}
          {schedule && <option value={-1}>From Pulse Schedule</option>}
        </select>

        {schedule && (
          <button
            onClick={handleRecompile}
            className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[10px] text-[var(--muted)] hover:text-[var(--text)]"
            title="Recompile from current schedule"
          >
            Reload
          </button>
        )}

        {isQblox && (
          <button
            onClick={() => {
              const b = getBackend();
              if (b.injectTrigger) b.injectTrigger();
            }}
            className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[10px] text-[var(--muted)] hover:text-[var(--text)]"
            title="Inject external trigger to all waiting sequencers"
          >
            Trigger
          </button>
        )}

        {/* Qubit assignment */}
        {selectedEntry && selectedProgramIdx >= 0 && (
          <div className="flex items-center gap-1">
            <span className="text-[9px] text-[var(--muted)]">
              {selectedEntry.qubitCount === 1 ? "on" : "Qubits:"}
            </span>
            {Array.from({ length: maxQubits }, (_, i) => {
              const isAssigned = assignedQubits.includes(i);
              return (
                <button
                  key={i}
                  onClick={() => handleQubitToggle(i)}
                  className={`rounded px-1 py-0.5 text-[9px] font-mono border ${
                    isAssigned
                      ? "bg-[var(--accent)]/20 text-[var(--accent)] border-[var(--accent)]/40"
                      : "bg-[var(--bg)] text-[var(--muted)] border-[var(--border)] hover:text-[var(--text)] opacity-50"
                  }`}
                  title={`${isAssigned ? "Remove" : "Add"} Q${i}`}
                >
                  Q{i}
                </button>
              );
            })}
          </div>
        )}

        <div className="h-4 w-px bg-[var(--border)]" />

        {/* Playback */}
        <div className="flex items-center gap-1">
          <button
            onClick={stop}
            className="rounded bg-[var(--bg)] px-2 py-1 text-[10px] text-[var(--muted)] hover:text-[var(--text)] border border-[var(--border)]"
            title="Reset"
          >
            Reset
          </button>
          <button
            onClick={stepBack}
            disabled={globalCycle <= 0}
            className="rounded bg-[var(--bg)] px-2 py-1 text-[10px] text-[var(--muted)] hover:text-[var(--text)] border border-[var(--border)] disabled:opacity-40"
            title="Step back one cycle"
          >
            Step Back
          </button>
          <button
            onClick={step}
            disabled={allDone}
            className="rounded bg-[var(--bg)] px-2 py-1 text-[10px] text-[var(--text)] hover:bg-[var(--accent)] hover:text-black border border-[var(--border)] disabled:opacity-40"
            title="Step one instruction"
          >
            Step
          </button>
          {playback === "playing" ? (
            <button
              onClick={pause}
              className="rounded bg-[var(--accent)] px-2 py-1 text-[10px] text-black font-bold"
              title="Pause"
            >
              Pause
            </button>
          ) : (
            <button
              onClick={play}
              disabled={allDone}
              className="rounded bg-[var(--accent)] px-2 py-1 text-[10px] text-black font-bold disabled:opacity-40"
              title="Play"
            >
              Play
            </button>
          )}
        </div>

        <div className="h-4 w-px bg-[var(--border)]" />

        {/* Speed */}
        <div className="flex items-center gap-1">
          <span className="text-[9px] text-[var(--muted)]">Speed:</span>
          <input
            type="range"
            min={0.01}
            max={1}
            step={0.01}
            value={speed}
            onChange={(e) => setSpeed(parseFloat(e.target.value))}
            className="h-1 w-16 accent-[var(--accent)]"
          />
          <span className="w-12 text-right font-mono text-[9px] text-[var(--muted)]">
            {speed.toFixed(2)}x
          </span>
        </div>

        {/* Core selector */}
        {numCores > 1 && (
          <>
            <div className="h-4 w-px bg-[var(--border)]" />
            <div className="flex items-center gap-1">
              <span className="text-[9px] text-[var(--muted)]">{coreLabel}:</span>
              {coreStates.map((cs, i) => (
                <button
                  key={cs.id}
                  onClick={() => setSelectedCore(i)}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-mono border ${
                    selectedCore === i
                      ? "bg-[var(--accent)] text-black border-[var(--accent)]"
                      : "bg-[var(--bg)] text-[var(--muted)] border-[var(--border)] hover:text-[var(--text)]"
                  }`}
                >
                  {isQblox ? `S${cs.id}` : `Q${cs.id}`}
                </button>
              ))}
            </div>
          </>
        )}

        {/* Status */}
        <div className="ml-auto flex items-center gap-3">
          <span className="text-[9px] font-mono text-[var(--muted)] opacity-60">
            {isQblox ? "Qblox Cluster" : HW.RFSOC_MODEL}
          </span>
          <span className="text-[10px] font-mono text-[var(--muted)]">
            {numCores} {isQblox ? "seq" : "cores"}
          </span>
          <span className="text-[10px] font-mono text-[var(--muted)]">
            {programName}
          </span>
          <span className="text-[10px] font-mono text-[var(--muted)]">
            {allDone
              ? `Done — ${globalCycle} steps · ${elapsedNs}ns`
              : playback === "playing"
                ? `Running — step ${globalCycle} · ${elapsedNs}ns`
                : globalCycle > 0
                  ? `Paused — step ${globalCycle} · ${elapsedNs}ns`
                  : "Ready"}
          </span>
        </div>
      </div>

      {/* Progress bar */}
      <div className="flex items-center gap-2">
        <div className="flex-1 h-1.5 rounded-full bg-[var(--bg)] overflow-hidden">
          <div
            className={`h-full rounded-full ${playback === "playing" ? "" : "transition-all duration-150"}`}
            style={{
              width: `${progress}%`,
              backgroundColor: "var(--accent)",
              opacity: allDone ? 0.6 : 1,
            }}
          />
        </div>
        <span className="text-[9px] font-mono text-[var(--muted)] w-20 text-right">
          PC {currentPC}/{totalInstrs}
        </span>
      </div>

      {/* Completion summary */}
      {allDone && globalCycle > 0 && (
        <div className="flex items-center gap-4 rounded bg-[var(--bg)] px-3 py-1.5 text-[10px]">
          <span className="text-[var(--accent)] font-bold">Completed</span>
          <span className="text-[var(--muted)]">{globalCycle} steps</span>
          <span className="text-[var(--muted)]">{elapsedNs}ns simulated</span>
          {coreStates.length > 0 && (
            <span className="text-[var(--muted)]">
              {coreStates.reduce((s, cs) => s + cs.pulseTrace.length, 0)} pulse events
            </span>
          )}
          {coreStates.some((cs) => cs.pulseTrace.some((e) => e.isMeasurement)) && (
            <span className="text-[var(--muted)]">
              {coreStates.reduce((s, cs) => s + cs.pulseTrace.filter((e) => e.isMeasurement).length, 0)} measurements
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export default ControllerToolbar;
