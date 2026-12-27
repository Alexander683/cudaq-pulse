import { useCallback, useMemo } from "react";
import { useAnimationLoop } from "../../hooks/useAnimationLoop";
import { useCanvasResize } from "../../hooks/useCanvasResize";
import { useCanvasZoom, makeScaler } from "../../hooks/useCanvasZoom";
import { useControllerStore } from "../../stores/controllerStore";
import {
  COLORS,
  QBLOX_COLORS,
  drawRoundedRect,
  drawBlock,
  drawArrow,
  drawDataFlowPulse,
  drawRegisterValue,
  drawWaveformMini,
} from "./controllerDrawUtils";
import { QBLOX_HW } from "../../simulation/qbloxTypes";

interface BlockDef {
  x: number; y: number; w: number; h: number;
  id: string; label: string; subtitle: string;
  blockType: "default" | "pulse" | "fproc" | "sync";
  sectionId?: string;
}

const SequencerCoreView = () => {
  const { canvasRef, dimensions, prepareCanvas } = useCanvasResize();
  const { zoom } = useCanvasZoom(canvasRef);
  const coreStates = useControllerStore((s) => s.coreStates);
  const selectedCore = useControllerStore((s) => s.selectedCore);
  const globalCycle = useControllerStore((s) => s.globalCycle);
  const numCores = useControllerStore((s) => s.numCores);

  const cs = coreStates[selectedCore] ?? null;

  const blockLayout = useMemo((): BlockDef[] => {
    const { width: W, height: H } = dimensions;
    if (W === 0 || H === 0) return [];
    const { s } = makeScaler(W, H, zoom);

    const pad = s(16);
    const bw = (W - pad * 2 - s(30)) / 4;
    const bh = Math.max(s(40), H * 0.07);
    const colGap = s(10);
    const dividerY = H * 0.48;

    const col = (c: number) => pad + c * (bw + colGap);

    return [
      { x: col(1), y: s(50), w: bw, h: bh, id: "instr_mem", label: "Instr Memory", subtitle: "Q1ASM", blockType: "default", sectionId: "instructions" },
      { x: col(1), y: s(50) + bh + s(20), w: bw, h: bh, id: "decode", label: "Decode", subtitle: "dispatch", blockType: "default" },
      { x: col(0), y: s(50) + (bh + s(20)) * 2, w: bw, h: bh, id: "alu", label: "ALU", subtitle: "add/sub/shift", blockType: "default" },
      { x: col(2), y: s(50) + (bh + s(20)) * 2, w: bw, h: bh, id: "regfile", label: "Registers", subtitle: `R0-R${QBLOX_HW.NUM_REGISTERS - 1}`, blockType: "default", sectionId: "registers" },
      { x: col(3), y: s(50) + bh + s(20), w: bw, h: bh, id: "jump", label: "Branch", subtitle: "jmp/loop/jge", blockType: "default" },
      { x: col(0), y: dividerY + s(30), w: bw, h: bh, id: "timing", label: "Timing", subtitle: "1ns grid", blockType: "default" },
      { x: col(1), y: dividerY + s(30), w: bw, h: bh, id: "latched", label: "Latched Params", subtitle: "NCO/gain", blockType: "pulse" },
      { x: col(2), y: dividerY + s(30), w: bw, h: bh, id: "awg", label: "AWG Output", subtitle: "DAC I/Q", blockType: "pulse", sectionId: "envelopes" },
      { x: col(3), y: dividerY + s(30), w: bw, h: bh, id: "acq", label: "Acquisition", subtitle: "ADC", blockType: "fproc" },
      { x: col(1), y: dividerY + s(30) + bh + s(20), w: bw * 2 + colGap, h: bh * 0.8, id: "trigger", label: "Trigger Latch", subtitle: "feedback bus", blockType: "sync" },
    ];
  }, [dimensions, zoom]);

  const draw = useCallback(() => {
    const ctx = prepareCanvas();
    if (!ctx) return;
    const { width: W, height: H } = dimensions;

    if (!cs) {
      ctx.fillStyle = QBLOX_COLORS.chassisBg;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = COLORS.textMuted;
      ctx.font = "13px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("No program loaded.", W / 2, H / 2);
      return;
    }

    const { scale: sc, s, font } = makeScaler(W, H, zoom);
    const now = performance.now();
    const dividerY = H * 0.48;
    const extra = (cs.extraState ?? {}) as Record<string, unknown>;
    const classicalBlock = (extra.classicalBlock as string) ?? "idle";
    const rtBlock = (extra.rtBlock as string) ?? "idle";
    const errorState = extra.errorState as string | null;
    const condEnabled = extra.condEnabled as boolean;

    ctx.fillStyle = QBLOX_COLORS.chassisBg;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = QBLOX_COLORS.chassisBorder;
    ctx.lineWidth = sc;
    drawRoundedRect(ctx, s(4), s(4), W - s(8), H - s(8), s(4));
    ctx.stroke();

    // Title
    ctx.fillStyle = COLORS.text;
    ctx.font = font(12, "bold ");
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`Sequencer ${cs.id}`, s(12), s(10));

    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(10);
    ctx.fillText(` — PC:${cs.pc} Time:${cs.timeRef}ns Step:${globalCycle}`, s(120), s(11));

    if (cs.currentInstrText) {
      ctx.fillStyle = COLORS.textAccent;
      ctx.font = font(10, "bold ");
      ctx.textAlign = "right";
      ctx.fillText(cs.currentInstrText, W - s(12), s(11));
    }

    // Status badge
    const badgeW = s(50);
    const badgeH = s(16);
    const statusColor = errorState ? "#ef4444" : cs.done ? "#1e293b" : "#132a10";
    const statusText = errorState ? "ERROR" : cs.done ? "DONE" : "RUNNING";
    ctx.fillStyle = statusColor;
    drawRoundedRect(ctx, W - badgeW - s(8), s(28), badgeW, badgeH, s(3));
    ctx.fill();
    ctx.fillStyle = errorState ? "#fca5a5" : cs.done ? COLORS.textMuted : COLORS.textAccent;
    ctx.font = font(8, "bold ");
    ctx.textAlign = "center";
    ctx.fillText(statusText, W - badgeW / 2 - s(8), s(28) + badgeH / 2 + 1);

    // Conditional badge
    if (condEnabled) {
      ctx.fillStyle = "#f59e0b20";
      drawRoundedRect(ctx, W - badgeW - s(64), s(28), badgeW, badgeH, s(3));
      ctx.fill();
      ctx.fillStyle = "#f59e0b";
      ctx.font = font(8, "bold ");
      ctx.fillText("COND", W - badgeW / 2 - s(64), s(28) + badgeH / 2 + 1);
    }

    // Multi-sequencer sync indicator
    if (numCores > 1) {
      const syncX = s(12);
      const syncY = s(32);
      for (let i = 0; i < numCores; i++) {
        const peer = coreStates[i];
        if (!peer) continue;
        const peerSync = (peer.extraState as Record<string, unknown>)?.waitingSync as boolean;
        const dotColor = peer.done ? "#38bdf8" : peerSync ? "#a855f7" : "#475569";
        ctx.fillStyle = dotColor;
        ctx.beginPath();
        ctx.arc(syncX + i * s(10), syncY, s(3), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = COLORS.textMuted;
      ctx.font = font(7);
      ctx.textAlign = "left";
      ctx.fillText("sync", syncX + numCores * s(10) + s(2), syncY + 1);
    }

    // Pipeline divider
    ctx.strokeStyle = "#1e3040";
    ctx.lineWidth = sc;
    ctx.setLineDash([s(6), s(4)]);
    ctx.beginPath();
    ctx.moveTo(s(12), dividerY);
    ctx.lineTo(W - s(12), dividerY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = QBLOX_COLORS.classicalPipeline;
    ctx.font = font(9, "bold ");
    ctx.textAlign = "left";
    ctx.fillText("Classical Q1 Core", s(12), dividerY - s(8));

    ctx.fillStyle = QBLOX_COLORS.rtPipeline;
    ctx.textAlign = "right";
    ctx.fillText("Real-Time Engine", W - s(12), dividerY + s(4));

    if (blockLayout.length === 0) return;

    const blockMap = new Map(blockLayout.map((b) => [b.id, b]));
    const flowProgress = (now % 1000) / 1000;

    // Arrows
    const arrows = [
      { from: "instr_mem", to: "decode", label: "instr", color: QBLOX_COLORS.classicalPipeline },
      { from: "decode", to: "alu", label: "op", color: QBLOX_COLORS.classicalPipeline },
      { from: "decode", to: "jump", label: "branch" },
      { from: "alu", to: "regfile", label: "result", color: QBLOX_COLORS.classicalPipeline },
      { from: "decode", to: "latched", label: "RT cmd", color: QBLOX_COLORS.queueFifo },
      { from: "timing", to: "latched", label: "clock" },
      { from: "latched", to: "awg", label: "play", color: QBLOX_COLORS.rtPipeline },
      { from: "latched", to: "acq", label: "acquire", color: QBLOX_COLORS.acqEngine },
      { from: "acq", to: "trigger", label: "result", color: QBLOX_COLORS.acqEngine },
    ];

    for (const arrow of arrows) {
      const from = blockMap.get(arrow.from);
      const to = blockMap.get(arrow.to);
      if (!from || !to) continue;

      const fx = from.x + from.w / 2;
      const fy = from.y + from.h;
      const tx = to.x + to.w / 2;
      const ty = to.y;

      const isClassicalActive =
        (classicalBlock === "alu" && (arrow.from === "decode" && arrow.to === "alu")) ||
        (classicalBlock === "alu" && (arrow.from === "alu" && arrow.to === "regfile")) ||
        (classicalBlock === "jump" && arrow.to === "jump") ||
        (classicalBlock === "latch_param" && arrow.to === "latched") ||
        (classicalBlock === "fetch" && arrow.from === "instr_mem");

      const isRtActive =
        (rtBlock === "play" && arrow.from === "latched" && arrow.to === "awg") ||
        (rtBlock === "acquire" && arrow.from === "latched" && arrow.to === "acq") ||
        (rtBlock === "acquire" && arrow.from === "acq" && arrow.to === "trigger");

      const isActive = isClassicalActive || isRtActive;
      const arrowColor = isActive ? (arrow.color ?? COLORS.pcbTraceActive) : undefined;
      drawArrow(ctx, fx, fy + s(2), tx, ty - s(2), isActive, arrowColor, sc);

      if (isActive) {
        const color = arrow.color ?? COLORS.pcbTraceActive;
        drawDataFlowPulse(ctx, fx, fy + s(2), tx, ty - s(2), flowProgress, color, sc);
      }
    }

    // Draw blocks
    for (const bl of blockLayout) {
      const isClassical = ["instr_mem", "decode", "alu", "regfile", "jump"].includes(bl.id);
      const isActive = isClassical
        ? (classicalBlock === "fetch" && bl.id === "instr_mem") ||
          (classicalBlock === "decode" && bl.id === "decode") ||
          (classicalBlock === "alu" && (bl.id === "alu" || bl.id === "regfile")) ||
          (classicalBlock === "jump" && bl.id === "jump") ||
          (classicalBlock === "latch_param" && bl.id === "regfile")
        : (rtBlock === "play" && (bl.id === "latched" || bl.id === "awg")) ||
          (rtBlock === "wait" && bl.id === "timing") ||
          (rtBlock === "wait_sync" && bl.id === "timing") ||
          (rtBlock === "acquire" && (bl.id === "latched" || bl.id === "acq")) ||
          (rtBlock === "trigger" && bl.id === "trigger") ||
          (rtBlock === "upd_param" && bl.id === "latched");

      let subtitle = bl.subtitle;
      if (bl.id === "instr_mem") subtitle = `PC = ${cs.pc}`;
      else if (bl.id === "timing") subtitle = `t = ${cs.timeRef}ns`;
      else if (bl.id === "awg") subtitle = `${cs.pulseTrace.length} events`;
      else if (bl.id === "latched") {
        const g = extra.gainI as number ?? 0;
        subtitle = `gain=${g}`;
      } else if (bl.id === "acq") {
        const acqs = extra.acquisitionEvents as unknown[] ?? [];
        subtitle = `${acqs.length} acq`;
      }

      drawBlock(ctx, bl.x, bl.y, bl.w, bl.h, bl.label, subtitle, isActive, bl.blockType, sc);
    }

    // Register mini-view
    const regBlock = blockMap.get("regfile");
    if (regBlock) {
      const rx = regBlock.x;
      const ry = regBlock.y + regBlock.h + s(4);
      const cols = 4;
      const rows = 4;
      const cellW = Math.min(s(55), regBlock.w / cols);
      const cellH = s(13);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          const vx = rx + c * cellW;
          const vy = ry + r * cellH;
          if (vx + cellW > W - s(8)) continue;
          const highlight: "write" | "read" | null =
            cs.lastWrittenReg === idx ? "write"
            : cs.lastReadRegs.includes(idx) ? "read"
            : null;
          drawRegisterValue(ctx, vx, vy, cellW, cellH, `R${idx}`, `${cs.registers[idx]}`, highlight, sc);
        }
      }
    }

    // Pulse waveform preview near AWG block
    const awgBlock = blockMap.get("awg");
    if (awgBlock && cs.pulseTrace.length > 0) {
      const previewW = awgBlock.w;
      const previewH = s(20);
      const previewX = awgBlock.x;
      const previewY = awgBlock.y + awgBlock.h + s(4);
      const recent = cs.pulseTrace.slice(-30);
      const amps = recent.map((p) => p.amplitude / QBLOX_HW.GAIN_MAX);
      drawWaveformMini(ctx, previewX, previewY, previewW, previewH, amps, "#76b900", sc);
    }

    // Error display
    if (errorState) {
      ctx.fillStyle = "#ef444440";
      drawRoundedRect(ctx, s(12), H - s(50), W - s(24), s(18), s(3));
      ctx.fill();
      ctx.fillStyle = "#fca5a5";
      ctx.font = font(8);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(`Error: ${errorState}`, s(16), H - s(41));
    }

    // Zoom hint
    ctx.fillStyle = "#334155";
    ctx.font = font(8);
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillText("Ctrl+Scroll to zoom · Click block to navigate", W - s(8), H - s(6));
  }, [prepareCanvas, dimensions, zoom, cs, selectedCore, globalCycle, blockLayout, numCores, coreStates]);

  useAnimationLoop(draw, 20);

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (blockLayout.length === 0) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;

      for (const bl of blockLayout) {
        if (bl.sectionId && cx >= bl.x && cx <= bl.x + bl.w && cy >= bl.y && cy <= bl.y + bl.h) {
          const el = document.getElementById(bl.sectionId);
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
      }
    },
    [blockLayout, canvasRef],
  );

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className="h-full w-full cursor-pointer"
      style={{ minHeight: "max(480px, 60vh)" }}
    />
  );
};

export default SequencerCoreView;
