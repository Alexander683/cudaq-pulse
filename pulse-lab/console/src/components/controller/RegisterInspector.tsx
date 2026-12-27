import { useState, useRef, useEffect } from "react";
import { useControllerStore, getCapabilities } from "../../stores/controllerStore";
import type { ControllerPlayback } from "../../stores/controllerStore";

type Format = "dec" | "hex" | "bin";

function formatValue(val: number, fmt: Format): string {
  const u = val >>> 0;
  switch (fmt) {
    case "hex": return "0x" + u.toString(16).padStart(8, "0").toUpperCase();
    case "bin": return u.toString(2).padStart(32, "0");
    default: return val.toString();
  }
}

const RegisterInspector = () => {
  const coreStates = useControllerStore((s) => s.coreStates);
  const selectedCore = useControllerStore((s) => s.selectedCore);
  const playback: ControllerPlayback = useControllerStore((s) => s.playback);
  const [format, setFormat] = useState<Format>("dec");
  const prevRegsRef = useRef<Int32Array | null>(null);
  const [flashRegs, setFlashRegs] = useState<Set<number>>(new Set());

  const backendType = useControllerStore((s) => s.backendType);
  const cs = coreStates[selectedCore];
  const caps = getCapabilities();
  const regCount = caps.registerCount;
  const isQblox = backendType === "qblox";

  useEffect(() => {
    if (!cs) return;
    const prev = prevRegsRef.current;
    if (prev && playback !== "playing") {
      const changed = new Set<number>();
      for (let i = 0; i < regCount; i++) {
        if (cs.registers[i] !== prev[i]) changed.add(i);
      }
      if (changed.size > 0) {
        setFlashRegs(changed);
        const timer = setTimeout(() => setFlashRegs(new Set()), 400);
        return () => clearTimeout(timer);
      }
    }
    prevRegsRef.current = new Int32Array(cs.registers);
  }, [cs?.registers, playback]);

  if (!cs) {
    return (
      <div className="text-xs text-[var(--muted)] py-4 text-center">
        No program loaded.
      </div>
    );
  }

  const qclkNs = isQblox ? cs.timeRef : cs.timeRef * caps.clockPeriodNs;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-[var(--text)]">
          Register File — {caps.coreLabel} {selectedCore}
        </span>
        <div className="flex gap-1">
          {(["dec", "hex", "bin"] as Format[]).map((f) => (
            <button
              key={f}
              onClick={() => setFormat(f)}
              className={`rounded px-2 py-0.5 text-[10px] font-mono transition-colors ${
                format === f
                  ? "bg-[var(--accent)] text-black"
                  : "bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              {f.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1">
        {Array.from({ length: regCount }, (_, i) => {
          const val = cs.registers[i];
          const isWritten = cs.lastWrittenReg === i;
          const isRead = cs.lastReadRegs.includes(i);
          const isFlashing = flashRegs.has(i);

          return (
            <div
              key={i}
              className={`flex items-center justify-between rounded px-2 py-1 font-mono text-[10px] transition-all duration-300 ${
                isWritten
                  ? "bg-[#76b90020] border border-[#76b90060]"
                  : isRead
                    ? "bg-[#38bdf820] border border-[#38bdf860]"
                    : "bg-[var(--bg)] border border-transparent"
              } ${isFlashing ? "ring-1 ring-[var(--accent)] scale-[1.02]" : ""}`}
            >
              <span className={isWritten ? "text-[#76b900]" : isRead ? "text-[#38bdf8]" : "text-[var(--muted)]"}>
                r{i.toString().padStart(2, " ")}
              </span>
              <span className={isWritten ? "text-[#76b900] font-bold" : "text-[var(--text)]"}>
                {formatValue(val, format)}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-3 pt-1 text-[9px] text-[var(--muted)]">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-sm bg-[#76b90040]" /> Last write
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-sm bg-[#38bdf840]" /> Last read
        </span>
      </div>

      {/* Status registers */}
      <div className="grid grid-cols-4 gap-1 pt-2 border-t border-[var(--border)]">
        <div className="rounded bg-[var(--bg)] px-2 py-1 text-center">
          <div className="text-[9px] text-[var(--muted)]">PC</div>
          <div className="font-mono text-xs text-[var(--text)]">{cs.pc}</div>
        </div>
        <div className="rounded bg-[var(--bg)] px-2 py-1 text-center">
          <div className="text-[9px] text-[var(--muted)]">{isQblox ? "Time" : "QCLK"}</div>
          <div className="font-mono text-xs text-[var(--text)]">{cs.timeRef}{isQblox ? "ns" : ""}</div>
        </div>
        <div className="rounded bg-[var(--bg)] px-2 py-1 text-center">
          <div className="text-[9px] text-[var(--muted)]">Time</div>
          <div className="font-mono text-xs text-[var(--text)]">{qclkNs}ns</div>
        </div>
        <div className="rounded bg-[var(--bg)] px-2 py-1 text-center">
          <div className="text-[9px] text-[var(--muted)]">Stall</div>
          <div className="font-mono text-xs text-[var(--text)]">{cs.stallCycles}</div>
        </div>
      </div>

      {/* FPROC values */}
      {(() => {
        const fprocValues = (cs.extraState as Record<string, unknown> | undefined)?.fprocValues as Record<number, number> | undefined;
        if (!fprocValues || Object.keys(fprocValues).length === 0) return null;
        return (
          <div className="pt-2 border-t border-[var(--border)]">
            <div className="text-[9px] text-[var(--muted)] mb-1 uppercase tracking-wider">FPROC Values</div>
            <div className="grid grid-cols-2 gap-1">
              {Object.entries(fprocValues).map(([id, val]) => (
                <div key={id} className="flex items-center justify-between rounded bg-[var(--bg)] px-2 py-1 font-mono text-[10px]">
                  <span className="text-[#f59e0b]">fproc[{id}]</span>
                  <span className="text-[var(--text)]">{val}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default RegisterInspector;
