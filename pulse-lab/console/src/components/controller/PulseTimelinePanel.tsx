import { useState, useMemo } from "react";
import { useControllerStore } from "../../stores/controllerStore";
import { analyzeProgramTimeline } from "../../simulation/programTimeline";
import { analyzeQbloxTimeline } from "../../simulation/qbloxTimeline";
import { HW } from "../../simulation/qubicTypes";
import type { QubicProgram } from "../../simulation/qubicTypes";
import type { QbloxClusterProgram } from "../../simulation/qbloxTypes";
import PulseTimelineCanvas from "./PulseTimelineCanvas";

const PulseTimelinePanel = () => {
  const program = useControllerStore((s) => s.program);
  const backendType = useControllerStore((s) => s.backendType);
  const [expanded, setExpanded] = useState(false);

  const timeline = useMemo(() => {
    if (!program) return null;
    if (backendType === "qblox") {
      return analyzeQbloxTimeline(program as QbloxClusterProgram);
    }
    return analyzeProgramTimeline(program as QubicProgram);
  }, [program, backendType]);

  if (!program || !timeline) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-4 text-xs text-[var(--muted)]">
        No program loaded.
      </div>
    );
  }

  const durationNs = backendType === "qblox" ? timeline.totalNs : timeline.totalCycles * HW.CLOCK_PERIOD_NS;

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center justify-between px-4 py-2.5 text-left hover:bg-[var(--bg)]/50 transition-colors"
      >
        <div className="flex items-center gap-3">
          <span
            className="text-[10px] text-[var(--muted)] transition-transform"
            style={{ transform: expanded ? "rotate(90deg)" : "rotate(0deg)" }}
          >
            ▶
          </span>
          <span className="text-xs font-bold text-[var(--text)]">
            Pulse Timeline
          </span>
          <span className="text-[10px] font-mono text-[var(--muted)]">
            {timeline.cores.length} {backendType === "qblox" ? "seq" : "qubits"} · {durationNs}ns · {timeline.syncBarriers.length} sync
          </span>
        </div>
        <span className="text-[9px] text-[var(--muted)]">
          {expanded ? "Collapse" : "Expand"}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-[var(--border)]">
          <PulseTimelineCanvas timeline={timeline} />
        </div>
      )}
    </div>
  );
};

export default PulseTimelinePanel;
