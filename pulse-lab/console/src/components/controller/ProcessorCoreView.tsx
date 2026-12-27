import { useCallback, useRef, useMemo } from "react";
import { useAnimationLoop } from "../../hooks/useAnimationLoop";
import { useCanvasResize } from "../../hooks/useCanvasResize";
import { useCanvasZoom, makeScaler } from "../../hooks/useCanvasZoom";
import { useControllerStore } from "../../stores/controllerStore";
import {
  COLORS,
  drawRoundedRect,
  drawBlock,
  drawArrow,
  drawDataFlowPulse,
  drawRegisterValue,
} from "./controllerDrawUtils";
import type { SequencerSnapshot } from "../../simulation/controllerBackend";
import { getCssVar } from "../../utils/themeColors";

interface BlockLayout {
  x: number; y: number; w: number; h: number;
  id: string;
  label: string;
  subtitle: string;
  blockType: "default" | "pulse" | "fproc" | "sync";
}

const ProcessorCoreView = () => {
  const { canvasRef, dimensions, prepareCanvas } = useCanvasResize();
  const { zoom } = useCanvasZoom(canvasRef);
  const clickRegionsRef = useRef<
    { x: number; y: number; w: number; h: number; panel: string }[]
  >([]);

  const coreStates = useControllerStore((s) => s.coreStates);
  const selectedCore = useControllerStore((s) => s.selectedCore);
  const globalCycle = useControllerStore((s) => s.globalCycle);

  const coreState: SequencerSnapshot | null = coreStates[selectedCore] ?? null;

  const blockLayout = useMemo((): BlockLayout[] => {
    const { width: W, height: H } = dimensions;
    if (W === 0 || H === 0) return [];

    const { s } = makeScaler(W, H, zoom);

    const pad = s(16);
    const bw = (W - pad * 2 - s(40)) / 5;
    const bh = Math.max(s(44), H * 0.08);
    const colGap = s(10);
    const rowGap = Math.max(s(30), (H - pad * 2 - s(50) - bh * 4) / 3);

    const col = (c: number) => pad + c * (bw + colGap);
    const row = (r: number) => s(46) + r * (bh + rowGap);

    return [
      { x: col(2), y: row(0), w: bw, h: bh, id: "cmd_mem", label: "Instr Memory", subtitle: "128b \u00d7 64K", blockType: "default" },
      { x: col(2), y: row(1), w: bw, h: bh, id: "ctrl", label: "Control FSM", subtitle: "decode/dispatch", blockType: "default" },
      { x: col(0), y: row(2), w: bw, h: bh, id: "alu", label: "ALU", subtitle: "add/sub/cmp", blockType: "default" },
      { x: col(1), y: row(2), w: bw, h: bh, id: "mul", label: "MUL", subtitle: "Q16.16 fixed-pt", blockType: "default" },
      { x: col(0), y: row(1), w: bw, h: bh, id: "regfile", label: "Register File", subtitle: "r0\u2013r15 (32b)", blockType: "default" },
      { x: col(4), y: row(1), w: bw, h: bh, id: "qclk", label: "QCLK", subtitle: "timing ref", blockType: "default" },
      { x: col(3), y: row(2), w: bw, h: bh, id: "pulse_iface", label: "Pulse I/F", subtitle: "\u2192 DAC", blockType: "pulse" },
      { x: col(4), y: row(2), w: bw, h: bh, id: "env_mem", label: "Envelope Mem", subtitle: "4096 samples", blockType: "pulse" },
      { x: col(3), y: row(3), w: bw, h: bh, id: "fproc", label: "FPROC", subtitle: "meas feedback", blockType: "fproc" },
      { x: col(4), y: row(3), w: bw, h: bh, id: "sync", label: "Sync Barrier", subtitle: "multi-core", blockType: "sync" },
      { x: col(2), y: row(2), w: bw, h: bh, id: "lut", label: "LUT BRAM", subtitle: "8 tables", blockType: "default" },
    ];
  }, [dimensions, zoom]);

  const draw = useCallback(() => {
    const ctx = prepareCanvas();
    if (!ctx) return;
    const { width: W, height: H } = dimensions;

    if (!coreState) {
      ctx.fillStyle = COLORS.pcbBg;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = COLORS.textMuted;
      ctx.font = "13px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("No program loaded. Select a demo program to begin.", W / 2, H / 2);
      return;
    }
    const { scale: sc, s, font } = makeScaler(W, H, zoom);
    const now = performance.now();
    const regions: typeof clickRegionsRef.current = [];

    ctx.fillStyle = COLORS.pcbBg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "#1a2a3a";
    ctx.lineWidth = sc;
    drawRoundedRect(ctx, s(4), s(4), W - s(8), H - s(8), s(4));
    ctx.stroke();

    // Title bar
    ctx.fillStyle = COLORS.text;
    ctx.font = font(12, "bold ");
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`Core Q${coreState.id}`, s(12), s(10));

    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(10);
    const coreLabel = coreStates[selectedCore]?.id !== undefined
      ? ` \u2014 PC:${coreState.pc} QCLK:${coreState.timeRef} Cycle:${globalCycle}`
      : "";
    ctx.fillText(coreLabel, s(90), s(11));

    if (coreState.currentInstrText) {
      ctx.fillStyle = COLORS.textAccent;
      ctx.font = font(10, "bold ");
      ctx.textAlign = "right";
      ctx.fillText(coreState.currentInstrText, W - s(12), s(11));
    }

    // Status badge
    const badgeW = s(50);
    const badgeH = s(16);
    ctx.fillStyle = coreState.done ? "#1e293b" : "#132a10";
    drawRoundedRect(ctx, W - badgeW - s(8), s(28), badgeW, badgeH, s(3));
    ctx.fill();
    ctx.fillStyle = coreState.done ? COLORS.textMuted : COLORS.textAccent;
    ctx.font = font(8, "bold ");
    ctx.textAlign = "center";
    ctx.fillText(coreState.done ? "DONE" : "RUNNING", W - badgeW / 2 - s(8), s(28) + badgeH / 2 + 1);

    if (blockLayout.length === 0) {
      clickRegionsRef.current = regions;
      return;
    }

    const blockMap = new Map(blockLayout.map((b) => [b.id, b]));
    const arrows: { from: string; to: string; label: string; color?: string }[] = [
      { from: "cmd_mem", to: "ctrl", label: "instr" },
      { from: "ctrl", to: "alu", label: "op", color: "#76b900" },
      { from: "ctrl", to: "mul", label: "op", color: "#76b900" },
      { from: "ctrl", to: "pulse_iface", label: "pulse", color: "#38bdf8" },
      { from: "ctrl", to: "qclk", label: "time", color: "#f59e0b" },
      { from: "ctrl", to: "lut", label: "addr", color: "#76b900" },
      { from: "alu", to: "regfile", label: "result", color: "#76b900" },
      { from: "mul", to: "regfile", label: "result", color: "#76b900" },
      { from: "lut", to: "regfile", label: "value", color: "#76b900" },
      { from: "regfile", to: "ctrl", label: "data" },
      { from: "pulse_iface", to: "env_mem", label: "env", color: "#38bdf8" },
      { from: "fproc", to: "alu", label: "meas", color: "#f59e0b" },
      { from: "sync", to: "ctrl", label: "gate", color: "#a855f7" },
    ];

    const activeBlock = coreState.activeBlock;
    const flowProgress = (now % 1000) / 1000;

    for (const arrow of arrows) {
      const from = blockMap.get(arrow.from);
      const to = blockMap.get(arrow.to);
      if (!from || !to) continue;

      const fx = from.x + from.w / 2;
      const fy = from.y + from.h;
      const tx = to.x + to.w / 2;
      const ty = to.y;

      const isActiveArrow =
        (activeBlock === arrow.from) ||
        (activeBlock === "alu" && arrow.from === "ctrl" && arrow.to === "alu") ||
        (activeBlock === "regfile" && arrow.from === "alu" && arrow.to === "regfile") ||
        (activeBlock === "pulse_iface" && arrow.from === "ctrl" && arrow.to === "pulse_iface") ||
        (activeBlock === "fproc" && arrow.from === "fproc") ||
        (activeBlock === "qclk" && arrow.from === "ctrl" && arrow.to === "qclk") ||
        (activeBlock === "sync" && arrow.from === "sync") ||
        (activeBlock === "mul" && arrow.from === "ctrl" && arrow.to === "mul") ||
        (activeBlock === "lut" && arrow.from === "ctrl" && arrow.to === "lut");

      const arrowColor = isActiveArrow ? (arrow.color ?? COLORS.pcbTraceActive) : undefined;
      drawArrow(ctx, fx, fy + s(2), tx, ty - s(2), isActiveArrow, arrowColor, sc);

      const mx = (fx + tx) / 2;
      const my = (fy + s(2) + ty - s(2)) / 2;
      ctx.fillStyle = isActiveArrow ? (arrow.color ?? COLORS.textAccent) : "#334155";
      ctx.font = font(8);
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(arrow.label, mx + s(8), my - sc);

      if (isActiveArrow) {
        const color = arrow.color ?? COLORS.pcbTraceActive;
        drawDataFlowPulse(ctx, fx, fy + s(2), tx, ty - s(2), flowProgress, color, sc);
      }
    }

    // Draw blocks
    for (const bl of blockLayout) {
      const isActive =
        activeBlock === bl.id ||
        (activeBlock === "fetch" && bl.id === "cmd_mem") ||
        (activeBlock === "decode" && bl.id === "ctrl") ||
        (activeBlock === "jump" && bl.id === "ctrl");

      let subtitle = bl.subtitle;
      if (bl.id === "regfile") {
        const wr = coreState.lastWrittenReg;
        subtitle = wr >= 0 ? `r${wr} \u2190 ${coreState.registers[wr]}` : bl.subtitle;
      } else if (bl.id === "qclk") {
        subtitle = `t = ${coreState.timeRef}`;
      } else if (bl.id === "cmd_mem") {
        subtitle = `PC = ${coreState.pc}`;
      } else if (bl.id === "pulse_iface") {
        subtitle = `${coreState.pulseTrace.length} events`;
      } else if (bl.id === "fproc") {
        const measCount = coreState.pulseTrace.filter((e) => e.isMeasurement).length;
        subtitle = `${measCount} reads`;
      } else if (bl.id === "sync") {
        subtitle = `${coreState.syncTrace.length} barriers`;
      }

      drawBlock(ctx, bl.x, bl.y, bl.w, bl.h, bl.label, subtitle, isActive, bl.blockType, sc);

      const panelMap: Record<string, string> = {
        regfile: "registers",
        cmd_mem: "instructions",
        env_mem: "envelopes",
      };
      if (panelMap[bl.id]) {
        regions.push({ x: bl.x, y: bl.y, w: bl.w, h: bl.h, panel: panelMap[bl.id] });
      }
    }

    // Register file mini-view
    const regBlock = blockMap.get("regfile");
    if (regBlock) {
      const rx = regBlock.x;
      const ry = regBlock.y + regBlock.h + s(4);
      const cols = 4;
      const rows = 4;
      const cellW = Math.min(s(65), (regBlock.w + s(80)) / cols);
      const cellH = s(15);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          const vx = rx + c * cellW;
          const vy = ry + r * cellH;
          if (vx + cellW > W - s(8)) continue;
          const highlight: "write" | "read" | null =
            coreState.lastWrittenReg === idx ? "write"
            : coreState.lastReadRegs.includes(idx) ? "read"
            : null;
          drawRegisterValue(ctx, vx, vy, cellW, cellH, `r${idx}`, `${coreState.registers[idx]}`, highlight, sc);
        }
      }
      regions.push({ x: rx, y: ry, w: cols * cellW, h: rows * cellH, panel: "registers" });
    }

    // PC marker
    const cmdBlock = blockMap.get("cmd_mem");
    if (cmdBlock) {
      ctx.fillStyle = COLORS.pcMarker;
      ctx.font = font(9, "bold ");
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(`\u2192 @${coreState.pc}`, cmdBlock.x + s(4), cmdBlock.y + s(4));
    }

    // FPROC feedback path
    const fprocBlock = blockMap.get("fproc");
    const regBlock2 = blockMap.get("regfile");
    const hasMeasurements = coreState.pulseTrace.some((e) => e.isMeasurement);
    if (fprocBlock && regBlock2 && hasMeasurements) {
      const isFprocActive = activeBlock === "fproc";
      ctx.save();
      ctx.setLineDash([s(4), s(3)]);
      ctx.strokeStyle = isFprocActive ? COLORS.blockBorderFproc : "#2a2a1a";
      ctx.lineWidth = isFprocActive ? 2 * sc : sc;
      ctx.beginPath();
      ctx.moveTo(fprocBlock.x, fprocBlock.y + fprocBlock.h / 2);
      ctx.lineTo(fprocBlock.x - s(20), fprocBlock.y + fprocBlock.h / 2);
      ctx.lineTo(fprocBlock.x - s(20), regBlock2.y + regBlock2.h / 2);
      ctx.lineTo(regBlock2.x + regBlock2.w, regBlock2.y + regBlock2.h / 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      if (isFprocActive) {
        ctx.fillStyle = COLORS.blockBorderFproc;
        ctx.font = font(8, "bold ");
        ctx.textAlign = "center";
        ctx.fillText("\u2190 ADC", fprocBlock.x + fprocBlock.w + s(28), fprocBlock.y + fprocBlock.h + s(12));

        ctx.fillStyle = COLORS.blockBorderFproc;
        ctx.shadowColor = COLORS.glow.amber;
        ctx.shadowBlur = 8 * sc;
        ctx.beginPath();
        ctx.arc(
          fprocBlock.x - s(20),
          fprocBlock.y + fprocBlock.h / 2 - flowProgress * (fprocBlock.y - regBlock2.y),
          3 * sc, 0, Math.PI * 2,
        );
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }

    // Sync barrier multi-core indicator
    const syncBlock = blockMap.get("sync");
    if (syncBlock && coreStates.length > 1) {
      const sy = syncBlock.y + syncBlock.h + s(6);
      ctx.fillStyle = COLORS.textMuted;
      ctx.font = font(8);
      ctx.textAlign = "center";
      ctx.fillText("Cores:", syncBlock.x + syncBlock.w / 2 - s(20), sy + s(6));

      const boxSz = s(12);
      for (let ci = 0; ci < Math.min(coreStates.length, 8); ci++) {
        const cx = syncBlock.x + s(30) + ci * (boxSz + s(4));
        const otherCs = coreStates[ci];
        const atSync = otherCs.activeBlock === "sync";
        const isDone = otherCs.done;

        ctx.fillStyle = atSync ? "#a855f720" : isDone ? "#1e293b" : "#0f1923";
        ctx.fillRect(cx, sy, boxSz, boxSz);
        ctx.strokeStyle = atSync ? COLORS.blockBorderSync : isDone ? COLORS.textMuted : COLORS.blockBorder;
        ctx.lineWidth = atSync ? 2 * sc : sc;
        ctx.strokeRect(cx, sy, boxSz, boxSz);

        ctx.fillStyle = ci === selectedCore ? COLORS.textAccent : COLORS.textMuted;
        ctx.font = font(7);
        ctx.fillText(`${ci}`, cx + boxSz / 2, sy + boxSz / 2);
      }
    }

    // Pulse output waveform preview
    const pulseBlock = blockMap.get("pulse_iface");
    if (pulseBlock && coreState.pulseTrace.length > 0) {
      const ox = pulseBlock.x + pulseBlock.w + s(8);
      const oy = pulseBlock.y + s(4);
      const ow = Math.min(s(70), W - ox - s(16));
      const oh = pulseBlock.h - s(8);

      if (ow > s(20)) {
        ctx.fillStyle = getCssVar("--panel", "#080c10");
        ctx.fillRect(ox, oy, ow, oh);
        ctx.strokeStyle = COLORS.blockBorderPulse;
        ctx.lineWidth = 0.5 * sc;
        ctx.strokeRect(ox, oy, ow, oh);

        const recentPulses = coreState.pulseTrace.slice(-20);
        const mid = oy + oh / 2;
        const step = ow / Math.max(recentPulses.length - 1, 1);
        const pScale = (oh / 2) * 0.8 / 32767;

        ctx.strokeStyle = COLORS.blockBorderPulse;
        ctx.lineWidth = sc;
        ctx.beginPath();
        for (let i = 0; i < recentPulses.length; i++) {
          const px = ox + i * step;
          const py = mid - recentPulses[i].amplitude * pScale;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();

        ctx.fillStyle = COLORS.textMuted;
        ctx.font = font(7);
        ctx.textAlign = "center";
        ctx.fillText("\u2192 DAC", ox + ow / 2, oy + oh + s(8));
      }
    }

    // Zoom hint
    ctx.fillStyle = "#334155";
    ctx.font = font(8);
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText("Ctrl+Scroll to zoom", W - s(8), H - s(6));

    clickRegionsRef.current = regions;
  }, [prepareCanvas, dimensions, zoom, coreState, selectedCore, globalCycle, blockLayout, coreStates]);

  useAnimationLoop(draw, 20);

  const handleClick = useCallback(
    (_e: React.MouseEvent<HTMLCanvasElement>) => {},
    [],
  );

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className="h-full w-full"
      style={{ minHeight: "max(520px, 65vh)" }}
    />
  );
};

export default ProcessorCoreView;
