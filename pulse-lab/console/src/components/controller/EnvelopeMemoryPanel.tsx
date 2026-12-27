import { useState, useRef, useEffect } from "react";
import { useControllerStore } from "../../stores/controllerStore";
import type { GenericEnvelopeEntry } from "../../simulation/controllerBackend";
import { getCssVar } from "../../utils/themeColors";

const MINI_H = 64;

function drawEnvelope(
  canvas: HTMLCanvasElement,
  entry: GenericEnvelopeEntry,
  showQ: boolean,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = MINI_H;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.fillStyle = getCssVar("--bg", "#0a0e14");
  ctx.fillRect(0, 0, w, h);

  const samples = entry.samplesI;
  const samplesQ = entry.samplesQ;
  if (samples.length < 2) return;

  const mid = h / 2;
  const step = w / (samples.length - 1);

  const maxAmp = Math.max(
    1e-6,
    Math.max(...samples.map(Math.abs)),
    showQ ? Math.max(...samplesQ.map(Math.abs)) : 0,
  );
  const scale = (h / 2 - 4) / maxAmp;

  // Zero line
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, mid);
  ctx.lineTo(w, mid);
  ctx.stroke();

  // Amplitude scale labels
  ctx.fillStyle = "#475569";
  ctx.font = "8px 'JetBrains Mono', monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(`+${maxAmp.toFixed(2)}`, 2, 2);
  ctx.textBaseline = "bottom";
  ctx.fillText(`-${maxAmp.toFixed(2)}`, 2, h - 2);

  // I channel
  ctx.strokeStyle = "#76b900";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let i = 0; i < samples.length; i++) {
    const x = i * step;
    const y = mid - samples[i] * scale;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Q channel (always shown if non-zero)
  if (samplesQ.some((v) => v !== 0)) {
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < samplesQ.length; i++) {
      const x = i * step;
      const y = mid - samplesQ[i] * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

const EnvelopeCard = ({
  entry,
  selected,
  onClick,
  pulseRefCount,
}: {
  entry: GenericEnvelopeEntry;
  selected: boolean;
  onClick: () => void;
  pulseRefCount: number;
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (canvasRef.current) drawEnvelope(canvasRef.current, entry, true);
  }, [entry, selected]);

  return (
    <div
      onClick={onClick}
      className={`cursor-pointer rounded border p-2 transition-all ${
        selected
          ? "border-[var(--accent)] bg-[#76b90010]"
          : "border-[var(--border)] bg-[var(--bg)] hover:border-[var(--muted)]"
      }`}
    >
      <div className="flex items-center justify-between mb-1">
        <span className="font-mono text-[10px] text-[var(--muted)]">
          @{entry.id}
        </span>
        <div className="flex items-center gap-2">
          {pulseRefCount > 0 && (
            <span className="font-mono text-[9px] text-[#38bdf8]">
              {pulseRefCount} pulse{pulseRefCount !== 1 ? "s" : ""}
            </span>
          )}
          <span className="font-mono text-[9px] text-[var(--muted)]">
            {entry.samplesI.length} samples
          </span>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        className="w-full rounded"
        style={{ height: MINI_H }}
      />
    </div>
  );
};

const EnvelopeMemoryPanel = () => {
  const coreStates = useControllerStore((s) => s.coreStates);
  const selectedCore = useControllerStore((s) => s.selectedCore);
  const backendType = useControllerStore((s) => s.backendType);
  const [selectedEnv, setSelectedEnv] = useState<string | number>(0);
  const isQblox = backendType === "qblox";

  const cs = coreStates[selectedCore];
  if (!cs) {
    return (
      <div className="text-xs text-[var(--muted)] py-4 text-center">
        No program loaded.
      </div>
    );
  }

  const envelopes = cs.envelopes;

  const pulseInstrCount = cs.instructions.filter((instr) =>
    instr.kind === "pulse" || instr.kind === "play",
  ).length;

  if (envelopes.length === 0) {
    return (
      <div className="text-center text-xs text-[var(--muted)] py-4">
        No {isQblox ? "waveforms" : "envelopes"} loaded in this {isQblox ? "sequencer" : "core"}.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-[var(--text)]">
          {isQblox ? "Waveform Memory" : "Envelope Memory"} — {isQblox ? "Seq" : "Core"} {selectedCore}
        </span>
        <span className="text-[10px] text-[var(--muted)] font-mono">
          {envelopes.length} {isQblox ? "waveforms" : "envelopes"}
        </span>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {envelopes.map((env) => (
          <EnvelopeCard
            key={String(env.id)}
            entry={env}
            selected={selectedEnv === env.id}
            onClick={() => setSelectedEnv(env.id)}
            pulseRefCount={pulseInstrCount}
          />
        ))}
      </div>

      {/* Channel legend */}
      <div className="flex items-center gap-3 pt-1 text-[9px] text-[var(--muted)]">
        <span className="flex items-center gap-1">
          <span className="inline-block h-1 w-3 rounded bg-[#76b900]" /> I channel
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-1 w-3 rounded bg-[#38bdf8]" /> Q channel
        </span>
      </div>

      {/* Pulse events that reference this envelope */}
      {cs.pulseTrace.length > 0 && (
        <div className="pt-2 border-t border-[var(--border)]">
          <div className="text-[9px] text-[var(--muted)] mb-1">
            Recent Pulse Events ({cs.pulseTrace.length})
          </div>
          <div className="max-h-24 overflow-y-auto space-y-0.5">
            {cs.pulseTrace.slice(-8).map((evt, i) => (
              <div
                key={i}
                className="flex items-center justify-between font-mono text-[9px] text-[var(--text)] px-1 rounded hover:bg-[var(--panel)]"
              >
                <span>t={evt.time}{isQblox ? "ns" : ""}</span>
                <span>amp={evt.amplitude}</span>
                <span>{evt.isMeasurement ? "readout" : "drive"}</span>
                <span className={evt.trigger ? "text-[#76b900]" : "text-[var(--muted)]"}>
                  {evt.trigger ? "TRIG" : "CFG"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Acquisition results (Qblox) */}
      {(() => {
        const acqEvents = (cs.extraState as Record<string, unknown> | undefined)?.acquisitionEvents as
          { timeNs: number; acqIndex: number; binIndex: number; durationNs: number }[] | undefined;
        if (!acqEvents || acqEvents.length === 0) return null;
        return (
          <div className="pt-2 border-t border-[var(--border)]">
            <div className="text-[9px] text-[var(--muted)] mb-1">
              Acquisition Events ({acqEvents.length})
            </div>
            <div className="max-h-24 overflow-y-auto space-y-0.5">
              {acqEvents.slice(-8).map((evt, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between font-mono text-[9px] text-[var(--text)] px-1 rounded hover:bg-[var(--panel)]"
                >
                  <span className="text-[#06b6d4]">t={evt.timeNs}ns</span>
                  <span>acq={evt.acqIndex}</span>
                  <span>bin={evt.binIndex}</span>
                  <span>{evt.durationNs}ns</span>
                </div>
              ))}
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default EnvelopeMemoryPanel;
