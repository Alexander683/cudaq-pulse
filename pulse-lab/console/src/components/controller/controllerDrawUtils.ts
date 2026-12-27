/**
 * Canvas 2D drawing utilities for QubiC Controller visualization.
 * All drawing functions accept a `scale` parameter so fonts and
 * element sizes grow proportionally with the canvas.
 */

import type { ActiveBlock } from "../../simulation/qubicTypes";

const MONO = "'JetBrains Mono', monospace";

function font(size: number, scale: number, weight: "bold " | "" = ""): string {
  return `${weight}${Math.max(8, Math.round(size * scale))}px ${MONO}`;
}

// ============================================================================
// Color Palette
// ============================================================================

export const COLORS = {
  pcbBg: "#0a0e14",
  pcbTrace: "#1a3a2a",
  pcbTraceActive: "#76b900",
  chipBg: "#111820",
  chipBorder: "#334155",
  chipBorderActive: "#76b900",
  blockBg: "#0f1923",
  blockBorder: "#2a3a4e",
  blockBorderActive: "#76b900",
  blockBorderPulse: "#38bdf8",
  blockBorderFproc: "#f59e0b",
  blockBorderSync: "#a855f7",
  text: "#e2e8f0",
  textMuted: "#64748b",
  textAccent: "#76b900",
  textValue: "#38bdf8",
  regHighlightWrite: "#76b900",
  regHighlightRead: "#38bdf8",
  pcMarker: "#ef4444",
  dacActive: "#76b900",
  adcActive: "#38bdf8",
  connector: "#475569",
  led: {
    on: "#22c55e",
    off: "#1e293b",
    error: "#ef4444",
  },
  glow: {
    green: "rgba(118, 185, 0, 0.3)",
    blue: "rgba(56, 189, 248, 0.3)",
    amber: "rgba(245, 158, 11, 0.3)",
    purple: "rgba(168, 85, 247, 0.3)",
  },
} as const;

// ============================================================================
// Drawing Primitives
// ============================================================================

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

export function drawChipPackage(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  label: string,
  active: boolean,
  pinCount: number,
  sc: number,
  subtitle?: string,
): void {
  ctx.fillStyle = COLORS.chipBg;
  drawRoundedRect(ctx, x, y, w, h, 4 * sc);
  ctx.fill();
  ctx.strokeStyle = active ? COLORS.chipBorderActive : COLORS.chipBorder;
  ctx.lineWidth = active ? 2 * sc : sc;
  ctx.stroke();

  if (active) {
    ctx.shadowColor = COLORS.glow.green;
    ctx.shadowBlur = 12 * sc;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  ctx.fillStyle = COLORS.textMuted;
  ctx.beginPath();
  ctx.arc(x + 8 * sc, y + 8 * sc, 3 * sc, 0, Math.PI * 2);
  ctx.fill();

  const pinSpacing = h / (pinCount + 1);
  ctx.fillStyle = COLORS.connector;
  const pinW = 6 * sc;
  const pinH = 2 * sc;
  for (let i = 1; i <= pinCount; i++) {
    const py = y + i * pinSpacing;
    ctx.fillRect(x - pinW, py - pinH / 2, pinW, pinH);
    ctx.fillRect(x + w, py - pinH / 2, pinW, pinH);
  }

  ctx.fillStyle = COLORS.text;
  ctx.font = font(12, sc, "bold ");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (subtitle) {
    ctx.fillText(label, x + w / 2, y + h * 0.15);
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(9, sc);
    ctx.fillText(subtitle, x + w / 2, y + h * 0.15 + 14 * sc);
  } else {
    ctx.fillText(label, x + w / 2, y + h / 2);
  }
}

export interface CoreSlotInfo {
  coreId: number;
  active: boolean;
  loaded: boolean;
  done: boolean;
  label: string;
  pulseCount: number;
}

export function drawCoreGrid(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  cores: CoreSlotInfo[],
  selectedCore: number,
  sc: number,
): { x: number; y: number; w: number; h: number; coreId: number }[] {
  const cols = 4;
  const rows = 2;
  const gap = 4 * sc;
  const cellW = (w - gap * (cols + 1)) / cols;
  const cellH = (h - gap * (rows + 1)) / rows;
  const regions: { x: number; y: number; w: number; h: number; coreId: number }[] = [];

  for (let slot = 0; slot < cols * rows; slot++) {
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const cx = x + gap + col * (cellW + gap);
    const cy = y + gap + row * (cellH + gap);
    const core = cores[slot];

    const isSelected = core && core.coreId === selectedCore;
    const isActive = core?.active ?? false;
    const isLoaded = core?.loaded ?? false;

    ctx.fillStyle = !isLoaded ? "#080c10"
      : core.done ? "#1e293b"
      : isActive ? "#132a10"
      : "#111820";
    drawRoundedRect(ctx, cx, cy, cellW, cellH, 3 * sc);
    ctx.fill();

    ctx.strokeStyle = isSelected ? COLORS.textAccent
      : !isLoaded ? "#1a1a2a"
      : core.done ? COLORS.textMuted
      : isActive ? COLORS.chipBorderActive
      : COLORS.chipBorder;
    ctx.lineWidth = isSelected ? 2 * sc : sc;
    ctx.stroke();

    if (isActive && !core.done) {
      ctx.shadowColor = COLORS.glow.green;
      ctx.shadowBlur = 6 * sc;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (isLoaded) {
      ctx.fillStyle = core.done ? COLORS.textMuted : isActive ? COLORS.textAccent : COLORS.text;
      ctx.font = font(9, sc, "bold ");
      ctx.fillText(`Q${core.coreId}`, cx + cellW / 2, cy + cellH * 0.35);

      ctx.fillStyle = COLORS.textMuted;
      ctx.font = font(7, sc);
      ctx.fillText(
        core.done ? "DONE" : `${core.pulseCount}p`,
        cx + cellW / 2, cy + cellH * 0.7,
      );
    } else {
      ctx.fillStyle = "#1e293b";
      ctx.font = font(8, sc);
      ctx.fillText(`C${slot}`, cx + cellW / 2, cy + cellH / 2);
    }

    regions.push({ x: cx, y: cy, w: cellW, h: cellH, coreId: slot });
  }

  return regions;
}

export function drawBlock(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  label: string,
  subtitle: string,
  isActive: boolean,
  blockType: "default" | "pulse" | "fproc" | "sync",
  sc: number,
): void {
  ctx.fillStyle = isActive ? "#131f2e" : COLORS.blockBg;
  drawRoundedRect(ctx, x, y, w, h, 4 * sc);
  ctx.fill();

  const borderColor = isActive
    ? blockType === "pulse" ? COLORS.blockBorderPulse
    : blockType === "fproc" ? COLORS.blockBorderFproc
    : blockType === "sync" ? COLORS.blockBorderSync
    : COLORS.blockBorderActive
    : COLORS.blockBorder;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = isActive ? 2 * sc : sc;
  ctx.stroke();

  if (isActive) {
    const glowColor =
      blockType === "pulse" ? COLORS.glow.blue
      : blockType === "fproc" ? COLORS.glow.amber
      : blockType === "sync" ? COLORS.glow.purple
      : COLORS.glow.green;
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 10 * sc;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  ctx.fillStyle = isActive ? COLORS.textAccent : COLORS.text;
  ctx.font = font(11, sc, "bold ");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + w / 2, y + h / 2 - 7 * sc);

  ctx.fillStyle = COLORS.textMuted;
  ctx.font = font(9, sc);
  ctx.fillText(subtitle, x + w / 2, y + h / 2 + 7 * sc);
}

export function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number, y1: number, x2: number, y2: number,
  active: boolean,
  color?: string,
  sc = 1,
): void {
  const c = color ?? (active ? COLORS.pcbTraceActive : COLORS.pcbTrace);
  ctx.strokeStyle = c;
  ctx.lineWidth = active ? 2 * sc : sc;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = 6 * sc;
  ctx.fillStyle = c;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle - 0.4), y2 - headLen * Math.sin(angle - 0.4));
  ctx.lineTo(x2 - headLen * Math.cos(angle + 0.4), y2 - headLen * Math.sin(angle + 0.4));
  ctx.closePath();
  ctx.fill();
}

export function drawDataFlowPulse(
  ctx: CanvasRenderingContext2D,
  x1: number, y1: number, x2: number, y2: number,
  progress: number,
  color: string,
  sc = 1,
): void {
  const px = x1 + (x2 - x1) * progress;
  const py = y1 + (y2 - y1) * progress;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 8 * sc;
  ctx.beginPath();
  ctx.arc(px, py, 3 * sc, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

export function drawLED(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, on: boolean,
  color: string = COLORS.led.on,
  sc = 1,
): void {
  ctx.fillStyle = on ? color : COLORS.led.off;
  if (on) {
    ctx.shadowColor = color;
    ctx.shadowBlur = 6 * sc;
  }
  ctx.beginPath();
  ctx.arc(x, y, 3 * sc, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}

export function drawWaveformMini(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  samples: number[],
  color: string,
  sc = 1,
): void {
  if (samples.length < 2) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = sc;
  ctx.beginPath();
  const step = w / (samples.length - 1);
  const mid = y + h / 2;
  const scale = h / 2;
  for (let i = 0; i < samples.length; i++) {
    const sx = x + i * step;
    const sy = mid - samples[i] * scale;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();
}

export function drawRegisterValue(
  ctx: CanvasRenderingContext2D,
  x: number, y: number,
  cellW: number,
  cellH: number,
  label: string,
  value: string,
  highlight: "write" | "read" | null,
  sc: number,
): void {
  const bgColor =
    highlight === "write" ? "rgba(118, 185, 0, 0.15)"
    : highlight === "read" ? "rgba(56, 189, 248, 0.15)"
    : "rgba(15, 23, 42, 0.6)";
  ctx.fillStyle = bgColor;
  ctx.fillRect(x, y, cellW, cellH);

  ctx.fillStyle = COLORS.textMuted;
  ctx.font = font(9, sc);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + 2 * sc, y + cellH / 2);

  ctx.fillStyle =
    highlight === "write" ? COLORS.regHighlightWrite
    : highlight === "read" ? COLORS.regHighlightRead
    : COLORS.textValue;
  ctx.textAlign = "right";
  ctx.fillText(value, x + cellW - 2 * sc, y + cellH / 2);
}

// ============================================================================
// Block type detection from ActiveBlock
// ============================================================================

export function blockTypeFor(block: ActiveBlock): "default" | "pulse" | "fproc" | "sync" {
  if (block === "pulse_iface") return "pulse";
  if (block === "fproc") return "fproc";
  if (block === "sync") return "sync";
  return "default";
}

// ============================================================================
// Qblox-Specific Colors
// ============================================================================

export const QBLOX_COLORS = {
  chassisBg: "#0c1018",
  chassisBorder: "#1e2d40",
  moduleBg: "#111a28",
  moduleBorder: "#2a4060",
  moduleBorderActive: "#22c55e",
  sequencerActive: "#22c55e",
  sequencerSync: "#a855f7",
  sequencerDone: "#64748b",
  sequencerIdle: "#1e293b",
  ncoIndicator: "#f59e0b",
  triggerBus: "#38bdf8",
  rtPipeline: "#38bdf8",
  classicalPipeline: "#76b900",
  queueFifo: "#f59e0b",
  awgOutput: "#22c55e",
  acqEngine: "#ec4899",
} as const;

export function drawModuleSlot(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  label: string, moduleType: string,
  isActive: boolean, sc: number,
): void {
  ctx.fillStyle = isActive ? "#131f30" : QBLOX_COLORS.moduleBg;
  drawRoundedRect(ctx, x, y, w, h, 4 * sc);
  ctx.fill();
  ctx.strokeStyle = isActive ? QBLOX_COLORS.moduleBorderActive : QBLOX_COLORS.moduleBorder;
  ctx.lineWidth = isActive ? 2 * sc : sc;
  ctx.stroke();

  if (isActive) {
    ctx.shadowColor = "rgba(34, 197, 94, 0.25)";
    ctx.shadowBlur = 8 * sc;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  ctx.fillStyle = COLORS.text;
  ctx.font = font(10, sc, "bold ");
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + w / 2, y + h * 0.35);

  ctx.fillStyle = COLORS.textMuted;
  ctx.font = font(8, sc);
  ctx.fillText(moduleType.toUpperCase(), x + w / 2, y + h * 0.65);
}

export function drawSequencerIndicator(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, size: number,
  state: "active" | "sync" | "done" | "idle",
  selected: boolean, sc: number,
): void {
  const color = state === "active" ? QBLOX_COLORS.sequencerActive
    : state === "sync" ? QBLOX_COLORS.sequencerSync
    : state === "done" ? QBLOX_COLORS.sequencerDone
    : QBLOX_COLORS.sequencerIdle;

  ctx.fillStyle = state === "active" ? color + "30" : state === "sync" ? color + "20" : "#0f1923";
  ctx.fillRect(x, y, size, size);
  ctx.strokeStyle = selected ? COLORS.textAccent : color;
  ctx.lineWidth = selected ? 2 * sc : sc;
  ctx.strokeRect(x, y, size, size);

  if (state === "active") {
    ctx.shadowColor = color;
    ctx.shadowBlur = 4 * sc;
    ctx.strokeRect(x, y, size, size);
    ctx.shadowBlur = 0;
  }
}

export function drawTriggerBus(
  ctx: CanvasRenderingContext2D,
  x1: number, x2: number, y: number,
  active: boolean, sc: number,
): void {
  ctx.save();
  ctx.setLineDash([4 * sc, 3 * sc]);
  ctx.strokeStyle = active ? QBLOX_COLORS.triggerBus : "#1a2a3a";
  ctx.lineWidth = active ? 2 * sc : sc;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}
