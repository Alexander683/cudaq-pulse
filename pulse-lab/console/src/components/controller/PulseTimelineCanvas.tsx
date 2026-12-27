import { useCallback } from "react";
import { useAnimationLoop } from "../../hooks/useAnimationLoop";
import { useCanvasResize } from "../../hooks/useCanvasResize";
import { useCanvasZoom, makeScaler } from "../../hooks/useCanvasZoom";
import { useControllerStore } from "../../stores/controllerStore";
import { HW } from "../../simulation/qubicTypes";
import type { ProgramTimeline } from "../../simulation/programTimeline";
import type { BackendType } from "../../simulation/controllerBackend";

const MONO = "'JetBrains Mono', monospace";

const CORE_COLORS = [
  "#76b900", "#38bdf8", "#f59e0b", "#a855f7",
  "#22c55e", "#ec4899", "#06b6d4", "#ef4444",
];

const MEAS_COLOR = "#38bdf8";
const SYNC_COLOR = "#a855f780";
const PLAYHEAD_COLOR = "#ef4444";
const BG_COLOR = "#0a0e14";
const GUTTER_BG = "#0f1318";
const ROW_LINE = "#1a2230";
const AXIS_COLOR = "#334155";
const GATE_BG = "#1e293b";
const GATE_BORDER = "#475569";
const PAST_OVERLAY = "rgba(118, 185, 0, 0.06)";

interface Props {
  timeline: ProgramTimeline;
}

const PulseTimelineCanvas = ({ timeline }: Props) => {
  const { canvasRef, dimensions, prepareCanvas } = useCanvasResize();
  const { zoom } = useCanvasZoom(canvasRef);
  const coreStates = useControllerStore((s) => s.coreStates);
  const backendType: BackendType = useControllerStore((s) => s.backendType);
  const isNsUnit = timeline.timeUnit === "ns";

  const draw = useCallback(() => {
    const ctx = prepareCanvas();
    if (!ctx) return;
    const { width: W, height: H } = dimensions;
    if (W === 0 || H === 0) return;

    const { s, font } = makeScaler(W, H, zoom);
    const numCores = timeline.cores.length;
    if (numCores === 0) return;

    const gutterW = s(56);
    const axisH = s(24);
    const plotX = gutterW;
    const plotW = W - gutterW - s(8);
    const plotY = axisH;
    const plotH = H - axisH - s(8);
    const rowH = plotH / numCores;
    const totalQclk = Math.max(timeline.totalCycles, 1);

    const toX = (qclk: number) => plotX + (qclk / totalQclk) * plotW;
    const playheadQclk = coreStates.length > 0
      ? Math.max(...coreStates.map((c) => c.timeRef))
      : 0;

    // -- Background --
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, W, H);

    // -- Gutter --
    ctx.fillStyle = GUTTER_BG;
    ctx.fillRect(0, axisH, gutterW, plotH);

    // -- Row separators and core labels --
    for (let ci = 0; ci < numCores; ci++) {
      const y = plotY + ci * rowH;
      ctx.strokeStyle = ROW_LINE;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();

      ctx.fillStyle = CORE_COLORS[ci % CORE_COLORS.length];
      ctx.font = font(10, "bold ");
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      const rowLabel = backendType === "qblox" ? `Seq${timeline.cores[ci].coreId}` : `Q${timeline.cores[ci].coreId}`;
      ctx.fillText(rowLabel, gutterW - s(6), y + rowH / 2);
    }

    // Bottom row line
    ctx.strokeStyle = ROW_LINE;
    ctx.beginPath();
    ctx.moveTo(0, plotY + plotH);
    ctx.lineTo(W, plotY + plotH);
    ctx.stroke();

    // -- Time axis --
    const tickCount = Math.min(12, Math.floor(plotW / s(60)));
    ctx.fillStyle = AXIS_COLOR;
    ctx.font = font(8);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let i = 0; i <= tickCount; i++) {
      const frac = i / tickCount;
      const qclk = Math.round(frac * totalQclk);
      const x = toX(qclk);
      ctx.strokeStyle = AXIS_COLOR;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, plotY);
      ctx.lineTo(x, plotY + plotH);
      ctx.stroke();

      const ns = isNsUnit ? qclk : qclk * HW.CLOCK_PERIOD_NS;
      ctx.fillStyle = AXIS_COLOR;
      ctx.fillText(`${ns}ns`, x, s(4));
    }

    // -- "Past" overlay: shade everything before playhead --
    if (playheadQclk > 0) {
      const px = toX(playheadQclk);
      ctx.fillStyle = PAST_OVERLAY;
      ctx.fillRect(plotX, plotY, px - plotX, plotH);
    }

    // -- SYNC barriers --
    ctx.save();
    ctx.setLineDash([s(4), s(3)]);
    ctx.strokeStyle = SYNC_COLOR;
    ctx.lineWidth = 1;
    for (const bq of timeline.syncBarriers) {
      const x = toX(bq);
      ctx.beginPath();
      ctx.moveTo(x, plotY);
      ctx.lineTo(x, plotY + plotH);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    // -- Pulse events and gate spans per core --
    for (let ci = 0; ci < numCores; ci++) {
      const core = timeline.cores[ci];
      const rowTop = plotY + ci * rowH;
      const color = CORE_COLORS[ci % CORE_COLORS.length];
      const pulseH = rowH * 0.45;
      const pulseY = rowTop + rowH * 0.35;

      // Gate spans (background labels)
      for (const gs of core.gateSpans) {
        const x1 = toX(gs.startQclk);
        const x2 = toX(gs.endQclk);
        const gw = Math.max(x2 - x1, s(12));

        ctx.fillStyle = GATE_BG;
        ctx.fillRect(x1, rowTop + s(2), gw, s(14));
        ctx.strokeStyle = GATE_BORDER;
        ctx.lineWidth = 0.5;
        ctx.strokeRect(x1, rowTop + s(2), gw, s(14));

        ctx.fillStyle = "#94a3b8";
        ctx.font = font(7);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const labelW = ctx.measureText(gs.gate).width;
        if (labelW < gw - 2) {
          ctx.fillText(gs.gate, x1 + gw / 2, rowTop + s(2) + s(7));
        }
      }

      // Pulse blocks
      for (const pe of core.pulseEvents) {
        if (!pe.isTrigger) continue;
        const x = toX(pe.qclk);
        const pw = Math.max(toX(pe.qclk + pe.durationCycles) - x, s(3));
        const fillColor = pe.isMeasurement ? MEAS_COLOR : color;

        // Envelope shape if zoomed enough
        if (pe.envelopeSamplesI && pw > s(8)) {
          const samples = pe.envelopeSamplesI;
          const maxAmp = Math.max(1e-6, ...samples.map(Math.abs));
          ctx.fillStyle = fillColor + "30";
          ctx.strokeStyle = fillColor;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x, pulseY + pulseH);
          for (let si = 0; si < samples.length; si++) {
            const sx = x + (si / (samples.length - 1)) * pw;
            const sy = pulseY + pulseH - (Math.abs(samples[si]) / maxAmp) * pulseH;
            ctx.lineTo(sx, sy);
          }
          ctx.lineTo(x + pw, pulseY + pulseH);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          for (let si = 0; si < samples.length; si++) {
            const sx = x + (si / (samples.length - 1)) * pw;
            const sy = pulseY + pulseH - (Math.abs(samples[si]) / maxAmp) * pulseH;
            si === 0 ? ctx.moveTo(sx, sy) : ctx.lineTo(sx, sy);
          }
          ctx.stroke();
        } else {
          ctx.fillStyle = fillColor + "50";
          ctx.fillRect(x, pulseY, pw, pulseH);
          ctx.strokeStyle = fillColor;
          ctx.lineWidth = 1;
          ctx.strokeRect(x, pulseY, pw, pulseH);
        }
      }
    }

    // -- Playhead --
    if (playheadQclk >= 0) {
      const px = toX(playheadQclk);
      ctx.strokeStyle = PLAYHEAD_COLOR;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, plotY);
      ctx.lineTo(px, plotY + plotH);
      ctx.stroke();

      ctx.fillStyle = PLAYHEAD_COLOR;
      ctx.beginPath();
      ctx.moveTo(px - s(4), plotY);
      ctx.lineTo(px + s(4), plotY);
      ctx.lineTo(px, plotY + s(6));
      ctx.closePath();
      ctx.fill();

      const phNs = isNsUnit ? playheadQclk : playheadQclk * HW.CLOCK_PERIOD_NS;
      ctx.font = font(8, "bold ");
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(`${phNs}ns`, px, plotY - s(1));
    }

    // -- Zoom hint --
    ctx.fillStyle = "#334155";
    ctx.font = font(7);
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText("Ctrl+Scroll to zoom", W - s(6), H - s(2));
  }, [prepareCanvas, dimensions, zoom, timeline, coreStates, backendType, isNsUnit]);

  useAnimationLoop(draw, 20);

  return (
    <canvas
      ref={canvasRef}
      className="h-full w-full"
      style={{ minHeight: "max(180px, 22vh)" }}
    />
  );
};

export default PulseTimelineCanvas;
