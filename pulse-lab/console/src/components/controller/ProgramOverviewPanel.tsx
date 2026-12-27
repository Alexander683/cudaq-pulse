import { useControllerStore, getCapabilities } from "../../stores/controllerStore";

const ProgramOverviewPanel = () => {
  const programName = useControllerStore((s) => s.programName);
  const programDescription = useControllerStore((s) => s.programDescription);
  const numCores = useControllerStore((s) => s.numCores);
  const coreStates = useControllerStore((s) => s.coreStates);
  const sourceSchedule = useControllerStore((s) => s.sourceSchedule);
  const backendType = useControllerStore((s) => s.backendType);

  if (numCores === 0) {
    return (
      <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-4 text-sm text-[var(--muted)]">
        No program loaded. Select a demo program from the toolbar above.
      </div>
    );
  }
  const caps = getCapabilities();
  const totalInstrs = coreStates.reduce((s, cs) => s + cs.instructions.length, 0);
  const totalEnvelopes = coreStates.reduce((s, cs) => s + cs.envelopes.length, 0);
  const coreLabel = caps.coreLabel;

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-4 space-y-3">
      <div className="flex items-start justify-between">
        <div>
          <h3 className="text-sm font-bold text-[var(--text)]">{programName}</h3>
          <p className="mt-0.5 text-xs text-[var(--muted)]">{programDescription}</p>
        </div>
        {sourceSchedule && (
          <span className="rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2 py-0.5 text-[9px] text-[var(--accent)]">
            From Pulse Schedule
          </span>
        )}
      </div>

      <div className="grid grid-cols-5 gap-2">
        <Stat label={`${coreLabel}s`} value={`${numCores}/${caps.maxSequencers}`} />
        <Stat label="Instructions" value={totalInstrs} />
        <Stat label={backendType === "qblox" ? "Waveforms" : "Envelopes"} value={totalEnvelopes} />
        <Stat label="Board" value={caps.boardLabel} />
        <Stat label={backendType === "qblox" ? "Sequencers" : "Qubits"} value={`${numCores}/${caps.maxSequencers}`} />
      </div>

      <div className="space-y-1">
        <div className="text-[9px] uppercase tracking-wider text-[var(--muted)]">{coreLabel} Programs</div>
        <div className="grid gap-1">
          {coreStates.map((cs) => (
            <div
              key={cs.id}
              className="flex items-center justify-between rounded bg-[var(--bg)] px-3 py-1.5 text-[10px] font-mono"
            >
              <span className="text-[var(--text)]">{coreLabel} {cs.id}</span>
              <span className="text-[var(--muted)]">
                {cs.instructions.length} instrs · {cs.envelopes.length} {backendType === "qblox" ? "wfs" : "envs"}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Source schedule segments */}
      {sourceSchedule && sourceSchedule.segments.length > 0 && (
        <div className="space-y-1">
          <div className="text-[9px] uppercase tracking-wider text-[var(--muted)]">
            Schedule Segments ({sourceSchedule.segments.length})
          </div>
          <div className="flex gap-1 overflow-x-auto pb-1">
            {sourceSchedule.segments.map((seg, i) => (
              <button
                key={i}
                className={`shrink-0 rounded px-2 py-1 text-[9px] border transition-colors ${
                  seg.is_measurement
                    ? "border-[#38bdf8]/40 bg-[#38bdf8]/10 text-[#38bdf8]"
                    : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                <div className="font-mono">Seg {i}</div>
                <div className="text-[8px] opacity-70">
                  {seg.duration_samples} samples · Q{seg.affected_qubits.join(",")}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded bg-[var(--bg)] px-3 py-2 text-center">
      <div className="text-[9px] text-[var(--muted)]">{label}</div>
      <div className="font-mono text-sm font-bold text-[var(--text)]">{value}</div>
    </div>
  );
}

export default ProgramOverviewPanel;
