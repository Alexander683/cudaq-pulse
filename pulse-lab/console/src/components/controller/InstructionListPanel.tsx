import { useRef, useEffect, useState } from "react";
import { useControllerStore } from "../../stores/controllerStore";
import type { ControllerPlayback } from "../../stores/controllerStore";
import { InstrKind } from "../../simulation/qubicTypes";
import { Q1InstrKind } from "../../simulation/qbloxTypes";

const KIND_COLORS: Record<string, string> = {
  [InstrKind.Pulse]: "text-[#38bdf8]",
  [InstrKind.Alu]: "text-[#76b900]",
  [InstrKind.Jump]: "text-[#f59e0b]",
  [InstrKind.Timing]: "text-[#94a3b8]",
  [InstrKind.Fproc]: "text-[#f59e0b]",
  [InstrKind.Sync]: "text-[#a855f7]",
  [InstrKind.Done]: "text-[#64748b]",
  [InstrKind.Mul]: "text-[#76b900]",
  [InstrKind.Lut]: "text-[#76b900]",
  [InstrKind.Idle]: "text-[#94a3b8]",
  [InstrKind.PulseReset]: "text-[#38bdf8]",
  // Qblox Q1InstrKind entries
  [Q1InstrKind.Play]: "text-[#38bdf8]",
  [Q1InstrKind.Wait]: "text-[#94a3b8]",
  [Q1InstrKind.WaitSync]: "text-[#a855f7]",
  [Q1InstrKind.WaitTrigger]: "text-[#a855f7]",
  [Q1InstrKind.UpdParam]: "text-[#38bdf8]",
  [Q1InstrKind.Acquire]: "text-[#06b6d4]",
  [Q1InstrKind.AcquireWeighed]: "text-[#06b6d4]",
  [Q1InstrKind.SetFreq]: "text-[#ec4899]",
  [Q1InstrKind.SetPhDelta]: "text-[#ec4899]",
  [Q1InstrKind.ResetPh]: "text-[#ec4899]",
  [Q1InstrKind.SetAwgGain]: "text-[#ec4899]",
  [Q1InstrKind.SetAwgOffs]: "text-[#ec4899]",
  [Q1InstrKind.SetMrk]: "text-[#ec4899]",
  [Q1InstrKind.Move]: "text-[#76b900]",
  [Q1InstrKind.Add]: "text-[#76b900]",
  [Q1InstrKind.Sub]: "text-[#76b900]",
  [Q1InstrKind.And]: "text-[#76b900]",
  [Q1InstrKind.Or]: "text-[#76b900]",
  [Q1InstrKind.Xor]: "text-[#76b900]",
  [Q1InstrKind.Not]: "text-[#76b900]",
  [Q1InstrKind.Asl]: "text-[#76b900]",
  [Q1InstrKind.Asr]: "text-[#76b900]",
  [Q1InstrKind.Jmp]: "text-[#f59e0b]",
  [Q1InstrKind.Jge]: "text-[#f59e0b]",
  [Q1InstrKind.Jlt]: "text-[#f59e0b]",
  [Q1InstrKind.Loop]: "text-[#f59e0b]",
  [Q1InstrKind.Stop]: "text-[#64748b]",
  [Q1InstrKind.Nop]: "text-[#64748b]",
  [Q1InstrKind.SetCond]: "text-[#f59e0b]",
  [Q1InstrKind.SetLatchEn]: "text-[#f59e0b]",
  [Q1InstrKind.LatchRst]: "text-[#f59e0b]",
};

const KIND_BG: Record<string, string> = {
  [InstrKind.Pulse]: "border-l-[#38bdf8]",
  [InstrKind.Alu]: "border-l-[#76b900]",
  [InstrKind.Jump]: "border-l-[#f59e0b]",
  [InstrKind.Timing]: "border-l-[#94a3b8]",
  [InstrKind.Fproc]: "border-l-[#f59e0b]",
  [InstrKind.Sync]: "border-l-[#a855f7]",
  [InstrKind.Done]: "border-l-[#64748b]",
  [InstrKind.Mul]: "border-l-[#76b900]",
  [InstrKind.Lut]: "border-l-[#76b900]",
  [InstrKind.Idle]: "border-l-[#94a3b8]",
  [InstrKind.PulseReset]: "border-l-[#38bdf8]",
  [Q1InstrKind.Play]: "border-l-[#38bdf8]",
  [Q1InstrKind.Wait]: "border-l-[#94a3b8]",
  [Q1InstrKind.WaitSync]: "border-l-[#a855f7]",
  [Q1InstrKind.WaitTrigger]: "border-l-[#a855f7]",
  [Q1InstrKind.UpdParam]: "border-l-[#38bdf8]",
  [Q1InstrKind.Acquire]: "border-l-[#06b6d4]",
  [Q1InstrKind.AcquireWeighed]: "border-l-[#06b6d4]",
  [Q1InstrKind.SetFreq]: "border-l-[#ec4899]",
  [Q1InstrKind.SetPhDelta]: "border-l-[#ec4899]",
  [Q1InstrKind.ResetPh]: "border-l-[#ec4899]",
  [Q1InstrKind.SetAwgGain]: "border-l-[#ec4899]",
  [Q1InstrKind.SetAwgOffs]: "border-l-[#ec4899]",
  [Q1InstrKind.SetMrk]: "border-l-[#ec4899]",
  [Q1InstrKind.Move]: "border-l-[#76b900]",
  [Q1InstrKind.Add]: "border-l-[#76b900]",
  [Q1InstrKind.Sub]: "border-l-[#76b900]",
  [Q1InstrKind.And]: "border-l-[#76b900]",
  [Q1InstrKind.Or]: "border-l-[#76b900]",
  [Q1InstrKind.Xor]: "border-l-[#76b900]",
  [Q1InstrKind.Not]: "border-l-[#76b900]",
  [Q1InstrKind.Asl]: "border-l-[#76b900]",
  [Q1InstrKind.Asr]: "border-l-[#76b900]",
  [Q1InstrKind.Jmp]: "border-l-[#f59e0b]",
  [Q1InstrKind.Jge]: "border-l-[#f59e0b]",
  [Q1InstrKind.Jlt]: "border-l-[#f59e0b]",
  [Q1InstrKind.Loop]: "border-l-[#f59e0b]",
  [Q1InstrKind.Stop]: "border-l-[#64748b]",
  [Q1InstrKind.Nop]: "border-l-[#64748b]",
  [Q1InstrKind.SetCond]: "border-l-[#f59e0b]",
  [Q1InstrKind.SetLatchEn]: "border-l-[#f59e0b]",
  [Q1InstrKind.LatchRst]: "border-l-[#f59e0b]",
};

const InstructionListPanel = () => {
  const coreStates = useControllerStore((s) => s.coreStates);
  const selectedCore = useControllerStore((s) => s.selectedCore);
  const playback: ControllerPlayback = useControllerStore((s) => s.playback);
  const breakpoints = useControllerStore((s) => s.breakpoints);
  const toggleBreakpoint = useControllerStore((s) => s.toggleBreakpoint);
  const backendType = useControllerStore((s) => s.backendType);
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevPcRef = useRef<number | null>(null);
  const [selectedAddr, setSelectedAddr] = useState<number | null>(null);

  const cs = coreStates[selectedCore];

  useEffect(() => {
    if (!cs || !scrollRef.current || playback === "playing") return;
    if (prevPcRef.current === null) {
      prevPcRef.current = cs.pc;
      return;
    }
    prevPcRef.current = cs.pc;
    const container = scrollRef.current;
    const pcRow = container.querySelector(`[data-addr="${cs.pc}"]`) as HTMLElement | null;
    if (!pcRow) return;
    const rowTop = pcRow.offsetTop - container.offsetTop;
    const rowBot = rowTop + pcRow.offsetHeight;
    if (rowTop < container.scrollTop || rowBot > container.scrollTop + container.clientHeight) {
      container.scrollTop = rowTop - container.clientHeight / 2 + pcRow.offsetHeight / 2;
    }
  }, [cs?.pc, playback]);

  if (!cs) {
    return (
      <div className="text-xs text-[var(--muted)] py-4 text-center">
        No program loaded.
      </div>
    );
  }
  const isQblox = backendType === "qblox";
  const instrs = cs.instructions;

  const legend = isQblox
    ? [
        { kind: "play", label: "Play/Param", color: "#38bdf8" },
        { kind: "alu", label: "ALU", color: "#76b900" },
        { kind: "jump", label: "Jump/Loop", color: "#f59e0b" },
        { kind: "wait", label: "Wait", color: "#94a3b8" },
        { kind: "sync", label: "Sync", color: "#a855f7" },
        { kind: "acquire", label: "Acquire", color: "#06b6d4" },
        { kind: "nco", label: "NCO/Gain", color: "#ec4899" },
      ]
    : [
        { kind: "pulse", label: "Pulse", color: "#38bdf8" },
        { kind: "alu", label: "ALU", color: "#76b900" },
        { kind: "jump", label: "Jump", color: "#f59e0b" },
        { kind: "timing", label: "Timing", color: "#94a3b8" },
        { kind: "sync", label: "Sync", color: "#a855f7" },
      ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-[var(--text)]">
          Instruction Memory — {isQblox ? "Sequencer" : "Core"} {selectedCore}
        </span>
        <span className="text-[10px] text-[var(--muted)] font-mono">
          {instrs.length} instrs
        </span>
      </div>

      {/* Kind legend */}
      <div className="flex flex-wrap gap-2 text-[9px]">
        {legend.map((k) => (
          <span key={k.kind} className="flex items-center gap-1 text-[var(--muted)]">
            <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: k.color }} />
            {k.label}
          </span>
        ))}
      </div>

      <div
        ref={scrollRef}
        className="max-h-[500px] overflow-y-auto rounded border border-[var(--border)] bg-[var(--bg)]"
      >
        <table className="w-full text-[10px] font-mono">
          <thead className="sticky top-0 bg-[var(--panel)] z-10">
            <tr className="text-[var(--muted)]">
              <th className="w-6 px-1 py-1 text-center" title="Breakpoint">BP</th>
              <th className="w-8 px-1 py-1 text-right">Addr</th>
              <th className="w-12 px-1 py-1 text-center">Kind</th>
              <th className="px-2 py-1 text-left">Instruction</th>
            </tr>
          </thead>
          <tbody>
            {instrs.map((instr, i) => {
              const isPC = i === cs.pc;
              const isBP = breakpoints.has(i);
              const isSelected = selectedAddr === i;
              const isPast = i < cs.pc;

              return (
                <tr
                  key={i}
                  data-addr={i}
                  onClick={() => setSelectedAddr(isSelected ? null : i)}
                  className={`cursor-pointer border-l-2 transition-colors ${
                    KIND_BG[instr.kind] ?? "border-l-transparent"
                  } ${
                    isPC
                      ? "bg-[#ef444420]"
                      : isSelected
                        ? "bg-[var(--panel)]"
                        : isPast
                          ? "opacity-50"
                          : "hover:bg-[var(--panel)]/50"
                  }`}
                >
                  <td
                    className="px-1 py-0.5 text-center"
                    onClick={(e) => { e.stopPropagation(); toggleBreakpoint(i); }}
                    title={isBP ? "Remove breakpoint" : "Set breakpoint"}
                  >
                    {isBP ? (
                      <span className="text-[#ef4444]">●</span>
                    ) : (
                      <span className="text-transparent hover:text-[var(--muted)]">○</span>
                    )}
                  </td>
                  <td className="px-1 py-0.5 text-right">
                    {isPC && <span className="mr-0.5 text-[#ef4444]">→</span>}
                    {i}
                  </td>
                  <td className={`px-1 py-0.5 text-center text-[9px] ${KIND_COLORS[instr.kind] ?? "text-[var(--muted)]"}`}>
                    {instr.kind}
                  </td>
                  <td className={`px-2 py-0.5 text-left whitespace-nowrap ${
                    isPC ? "text-[#ef4444] font-bold" : "text-[var(--text)]"
                  }`}>
                    {instr.text}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Detail panel for selected instruction */}
      {selectedAddr !== null && instrs[selectedAddr] && (
        <div className="rounded border border-[var(--border)] bg-[var(--bg)] p-3 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[9px] text-[var(--muted)]">Instruction @{selectedAddr}</span>
            <button
              onClick={() => setSelectedAddr(null)}
              className="text-[var(--muted)] hover:text-[var(--text)] text-xs"
            >
              x
            </button>
          </div>
          <div className="font-mono text-xs text-[var(--accent)]">
            {instrs[selectedAddr].text}
          </div>
          <div className="text-[9px] text-[var(--muted)]">
            Kind: {instrs[selectedAddr].kind}
          </div>
        </div>
      )}

      {/* Current instruction explainer */}
      {cs.currentInstrText && (
        <div className="rounded border border-[var(--accent)]/30 bg-[var(--accent)]/5 p-2">
          <div className="text-[9px] text-[var(--muted)] mb-0.5">Now Executing</div>
          <div className="font-mono text-xs text-[var(--accent)]">
            {cs.currentInstrText}
          </div>
          <div className="mt-1 text-[9px] text-[var(--muted)]">
            Block: {cs.activeBlock}
            {cs.stallCycles > 0 && ` · Stall: ${cs.stallCycles} cycles`}
          </div>
        </div>
      )}
    </div>
  );
};

export default InstructionListPanel;
