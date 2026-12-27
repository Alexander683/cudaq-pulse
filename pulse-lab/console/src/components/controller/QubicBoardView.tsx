import { useCallback, useRef } from "react";
import { useAnimationLoop } from "../../hooks/useAnimationLoop";
import { useCanvasResize } from "../../hooks/useCanvasResize";
import { useCanvasZoom, makeScaler } from "../../hooks/useCanvasZoom";
import { useControllerStore } from "../../stores/controllerStore";
import {
  COLORS,
  drawRoundedRect,
  drawChipPackage,
  drawCoreGrid,
  drawLED,
  drawWaveformMini,
  type CoreSlotInfo,
} from "./controllerDrawUtils";
import { HW } from "../../simulation/qubicTypes";
import { getCssVar } from "../../utils/themeColors";

const QubicBoardView = () => {
  const { canvasRef, dimensions, prepareCanvas } = useCanvasResize();
  const { zoom } = useCanvasZoom(canvasRef);
  const clickRegionsRef = useRef<
    { x: number; y: number; w: number; h: number; action: string; coreId?: number }[]
  >([]);

  const coreStates = useControllerStore((s) => s.coreStates);
  const playback = useControllerStore((s) => s.playback);
  const setSelectedCore = useControllerStore((s) => s.setSelectedCore);
  const selectedCore = useControllerStore((s) => s.selectedCore);
  const numCores = useControllerStore((s) => s.numCores);
  const allDone = useControllerStore((s) => s.allDone);
  const globalCycle = useControllerStore((s) => s.globalCycle);
  const programName = useControllerStore((s) => s.programName);

  const draw = useCallback(() => {
    const ctx = prepareCanvas();
    if (!ctx) return;
    const { width: W, height: H } = dimensions;
    const { scale: sc, s, font } = makeScaler(W, H, zoom);
    const regions: typeof clickRegionsRef.current = [];
    const isRunning = playback === "playing";

    const pad = { l: s(24), r: s(24), t: s(24), b: s(24) };

    // ---- Background: dark PCB ----
    ctx.fillStyle = COLORS.pcbBg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "#1e3a28";
    ctx.lineWidth = 2 * sc;
    drawRoundedRect(ctx, s(4), s(4), W - s(8), H - s(8), s(6));
    ctx.stroke();

    // PCB silkscreen traces
    ctx.strokeStyle = COLORS.pcbTrace;
    ctx.lineWidth = 0.5 * sc;
    for (let i = 0; i < 8; i++) {
      const y = s(28) + i * ((H - s(56)) / 7);
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(W - pad.r, y);
      ctx.stroke();
    }

    // ---- Board title silkscreen ----
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(11);
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`${HW.RFSOC_MODEL} Evaluation Board`, pad.l + s(4), s(8));

    ctx.textAlign = "right";
    ctx.fillText(programName || "No Program Loaded", W - pad.r - s(4), s(8));

    // ---- Layout geometry ----
    const chipW = W * 0.34;
    const chipH = H * 0.50;
    const chipX = (W - chipW) / 2;
    const chipY = H * 0.24;

    const dacBankX = pad.l;
    const dacBankW = chipX - pad.l - s(16);
    const adcBankX = chipX + chipW + s(16);
    const adcBankW = W - adcBankX - pad.r;

    // ---- Main FPGA chip ----
    drawChipPackage(
      ctx, chipX, chipY, chipW, chipH,
      HW.RFSOC_PART, isRunning, 12, sc,
      `${HW.RFSOC_MODEL} Gen${HW.RFSOC_GEN} RFSoC`,
    );
    regions.push({ x: chipX, y: chipY, w: chipW, h: chipH, action: "drill" });

    // ---- Core grid inside chip ----
    const coreGridX = chipX + s(12);
    const coreGridY = chipY + chipH * 0.30;
    const coreGridW = chipW - s(24);
    const coreGridH = chipH * 0.55;

    const coreSlots: CoreSlotInfo[] = [];
    for (let i = 0; i < HW.NUM_CORES; i++) {
      const cs = coreStates[i];
      coreSlots.push({
        coreId: i,
        active: cs ? !cs.done && cs.activeBlock !== "idle" : false,
        loaded: i < numCores && !!cs,
        done: cs?.done ?? false,
        label: `Q${i}`,
        pulseCount: cs?.pulseTrace.length ?? 0,
      });
    }

    const coreRegions = drawCoreGrid(
      ctx, coreGridX, coreGridY, coreGridW, coreGridH,
      coreSlots, selectedCore, sc,
    );
    for (const cr of coreRegions) {
      regions.push({ ...cr, action: "selectCore" });
    }

    // Capacity label below core grid
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(8);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(
      `${numCores}/${HW.NUM_CORES} cores loaded · Click core to select`,
      chipX + chipW / 2,
      coreGridY + coreGridH + s(6),
    );

    // ---- RF-DAC Bank (left) ----
    ctx.fillStyle = COLORS.text;
    ctx.font = font(10, "bold ");
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("RF-DAC", dacBankX + dacBankW / 2, chipY - s(16));
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(8);
    ctx.fillText(
      `${HW.NUM_DAC_CHANNELS}ch · ${HW.DAC_BITS}b · ${HW.DAC_GSPS} GSPS`,
      dacBankX + dacBankW / 2,
      chipY - s(4),
    );

    const dacPairs = HW.MAX_QUBITS;
    const dacPairH = s(20);
    const dacGap = Math.min(s(6), (chipH - dacPairs * dacPairH) / (dacPairs + 1));
    const dacStartY = chipY + (chipH - dacPairs * (dacPairH + dacGap)) / 2;

    for (let q = 0; q < dacPairs; q++) {
      const dy = dacStartY + q * (dacPairH + dacGap);
      const cs = coreStates[q];
      const hasRecentPulse = cs
        ? cs.pulseTrace.slice(-4).some((e) => e.trigger)
        : false;
      const active = isRunning && hasRecentPulse;
      const loaded = q < numCores;

      // IQ pair block
      const blockW = dacBankW - s(4);
      ctx.fillStyle = active ? "#132210" : loaded ? "#0a1015" : "#070a0e";
      drawRoundedRect(ctx, dacBankX + s(2), dy, blockW, dacPairH, 2 * sc);
      ctx.fill();
      ctx.strokeStyle = active ? COLORS.dacActive : loaded ? COLORS.blockBorder : "#151a20";
      ctx.lineWidth = sc;
      ctx.stroke();

      // IQ label
      drawLED(ctx, dacBankX + s(10), dy + dacPairH / 2, active, COLORS.dacActive, sc);

      ctx.fillStyle = active ? COLORS.dacActive : loaded ? COLORS.textMuted : "#2a2a3a";
      ctx.font = font(8);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(`Q${q}`, dacBankX + s(18), dy + dacPairH * 0.35);

      ctx.fillStyle = loaded ? "#475569" : "#1e2030";
      ctx.font = font(6);
      ctx.fillText(`I:${q * 2} Q:${q * 2 + 1}`, dacBankX + s(18), dy + dacPairH * 0.72);

      // Trace to chip
      ctx.strokeStyle = active ? COLORS.dacActive : loaded ? COLORS.pcbTrace : "#0f1a12";
      ctx.lineWidth = active ? 2 * sc : 0.5 * sc;
      ctx.beginPath();
      ctx.moveTo(dacBankX + s(2) + blockW, dy + dacPairH / 2);
      ctx.lineTo(chipX, chipY + chipH * 0.3 + q * (chipH * 0.55 / dacPairs) + s(8));
      ctx.stroke();

      // Mini waveform
      if (active && cs) {
        const env = cs.envelopes[0];
        if (env) {
          const wfW = blockW * 0.35;
          const wfH = dacPairH * 0.7;
          const wfX = dacBankX + s(2) + blockW - wfW - s(4);
          const wfY = dy + (dacPairH - wfH) / 2;
          drawWaveformMini(ctx, wfX, wfY, wfW, wfH, env.samplesI.slice(0, 40), COLORS.dacActive, sc);
        }
      }
    }

    // ---- RF-ADC Bank (right) ----
    ctx.fillStyle = COLORS.text;
    ctx.font = font(10, "bold ");
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("RF-ADC", adcBankX + adcBankW / 2, chipY - s(16));
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(8);
    ctx.fillText(
      `${HW.NUM_ADC_CHANNELS}ch · ${HW.ADC_BITS}b · ${HW.ADC_GSPS} GSPS`,
      adcBankX + adcBankW / 2,
      chipY - s(4),
    );

    const adcPairs = HW.MAX_QUBITS;
    const adcPairH = s(20);
    const adcGap = Math.min(s(6), (chipH - adcPairs * adcPairH) / (adcPairs + 1));
    const adcStartY = chipY + (chipH - adcPairs * (adcPairH + adcGap)) / 2;

    for (let q = 0; q < adcPairs; q++) {
      const dy = adcStartY + q * (adcPairH + adcGap);
      const cs = coreStates[q];
      const hasMeas = cs ? cs.pulseTrace.some((e) => e.isMeasurement) && cs.activeBlock === "fproc" : false;
      const active = isRunning && hasMeas;
      const loaded = q < numCores;

      const blockW = adcBankW - s(4);
      ctx.fillStyle = active ? "#0f1e2e" : loaded ? "#0a1015" : "#070a0e";
      drawRoundedRect(ctx, adcBankX + s(2), dy, blockW, adcPairH, 2 * sc);
      ctx.fill();
      ctx.strokeStyle = active ? COLORS.adcActive : loaded ? COLORS.blockBorder : "#151a20";
      ctx.lineWidth = sc;
      ctx.stroke();

      drawLED(ctx, adcBankX + s(10), dy + adcPairH / 2, active, COLORS.adcActive, sc);

      ctx.fillStyle = active ? COLORS.adcActive : loaded ? COLORS.textMuted : "#2a2a3a";
      ctx.font = font(8);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(`RO${q}`, adcBankX + s(18), dy + adcPairH * 0.35);

      ctx.fillStyle = loaded ? "#475569" : "#1e2030";
      ctx.font = font(6);
      ctx.fillText(`I:${q * 2} Q:${q * 2 + 1}`, adcBankX + s(18), dy + adcPairH * 0.72);

      // Trace to chip
      ctx.strokeStyle = active ? COLORS.adcActive : loaded ? COLORS.pcbTrace : "#0f1218";
      ctx.lineWidth = active ? 2 * sc : 0.5 * sc;
      ctx.beginPath();
      ctx.moveTo(adcBankX + s(2), dy + adcPairH / 2);
      ctx.lineTo(chipX + chipW, chipY + chipH * 0.3 + q * (chipH * 0.55 / adcPairs) + s(8));
      ctx.stroke();
    }

    // ---- DDR4 Memory Bank (top) ----
    const memBankY = chipY - s(52);
    const memSlotW = s(40);
    const memSlotH = s(18);
    const memSlotGap = s(8);
    const memTotalW = 4 * memSlotW + 3 * memSlotGap;
    const memStartX = chipX + (chipW - memTotalW) / 2;

    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(8);
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("DDR4 Memory", chipX + chipW / 2, memBankY - s(2));

    for (let i = 0; i < 4; i++) {
      const mx = memStartX + i * (memSlotW + memSlotGap);
      ctx.fillStyle = getCssVar("--panel", "#0a1015");
      drawRoundedRect(ctx, mx, memBankY, memSlotW, memSlotH, 2 * sc);
      ctx.fill();
      ctx.strokeStyle = COLORS.blockBorder;
      ctx.lineWidth = 0.5 * sc;
      ctx.stroke();

      ctx.fillStyle = "#334155";
      ctx.font = font(6);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`DIMM${i}`, mx + memSlotW / 2, memBankY + memSlotH / 2);
    }

    // Bus trace from memory to chip
    ctx.strokeStyle = COLORS.pcbTrace;
    ctx.lineWidth = 2 * sc;
    ctx.beginPath();
    ctx.moveTo(chipX + chipW / 2, memBankY + memSlotH);
    ctx.lineTo(chipX + chipW / 2, chipY);
    ctx.stroke();

    // ---- Host Interface + Clock (bottom) ----
    const bottomY = chipY + chipH + s(20);

    // PCIe
    const pcieW = s(80);
    const pcieH = s(22);
    const pcieX = chipX + chipW * 0.2 - pcieW / 2;
    ctx.fillStyle = getCssVar("--panel", "#0a1015");
    drawRoundedRect(ctx, pcieX, bottomY, pcieW, pcieH, 2 * sc);
    ctx.fill();
    ctx.strokeStyle = COLORS.connector;
    ctx.lineWidth = sc;
    ctx.stroke();
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(8);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("PCIe Gen3 x8", pcieX + pcieW / 2, bottomY + pcieH / 2);

    ctx.strokeStyle = COLORS.pcbTrace;
    ctx.lineWidth = sc;
    ctx.beginPath();
    ctx.moveTo(pcieX + pcieW / 2, bottomY);
    ctx.lineTo(chipX + chipW * 0.2, chipY + chipH);
    ctx.stroke();

    // GbE
    const gbeW = s(50);
    const gbeH = s(22);
    const gbeX = chipX + chipW * 0.5 - gbeW / 2;
    ctx.fillStyle = getCssVar("--panel", "#0a1015");
    drawRoundedRect(ctx, gbeX, bottomY, gbeW, gbeH, 2 * sc);
    ctx.fill();
    ctx.strokeStyle = COLORS.connector;
    ctx.lineWidth = sc;
    ctx.stroke();
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(8);
    ctx.textAlign = "center";
    ctx.fillText("GbE", gbeX + gbeW / 2, bottomY + gbeH / 2);

    ctx.strokeStyle = COLORS.pcbTrace;
    ctx.lineWidth = sc;
    ctx.beginPath();
    ctx.moveTo(gbeX + gbeW / 2, bottomY);
    ctx.lineTo(chipX + chipW * 0.5, chipY + chipH);
    ctx.stroke();

    // Clock distribution
    const clkW = s(70);
    const clkH = s(22);
    const clkX = chipX + chipW * 0.8 - clkW / 2;
    ctx.fillStyle = getCssVar("--panel", "#0a1015");
    drawRoundedRect(ctx, clkX, bottomY, clkW, clkH, 2 * sc);
    ctx.fill();
    ctx.strokeStyle = "#f59e0b40";
    ctx.lineWidth = sc;
    ctx.stroke();
    ctx.fillStyle = "#f59e0b";
    ctx.font = font(7);
    ctx.textAlign = "center";
    ctx.fillText("CLK · SysRef", clkX + clkW / 2, bottomY + clkH * 0.35);
    ctx.fillStyle = "#f59e0b80";
    ctx.font = font(6);
    ctx.fillText("500 MHz", clkX + clkW / 2, bottomY + clkH * 0.72);

    ctx.strokeStyle = "#f59e0b30";
    ctx.lineWidth = sc;
    ctx.beginPath();
    ctx.moveTo(clkX + clkW / 2, bottomY);
    ctx.lineTo(chipX + chipW * 0.8, chipY + chipH);
    ctx.stroke();

    // JTAG header
    const jtagX = W - pad.r - s(40);
    const jtagY = bottomY;
    ctx.fillStyle = getCssVar("--panel", "#0a1015");
    drawRoundedRect(ctx, jtagX, jtagY, s(36), s(18), 2 * sc);
    ctx.fill();
    ctx.strokeStyle = COLORS.blockBorder;
    ctx.lineWidth = 0.5 * sc;
    ctx.stroke();
    ctx.fillStyle = "#475569";
    ctx.font = font(6);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("JTAG", jtagX + s(18), jtagY + s(9));

    // ---- Status LEDs ----
    const ledY = H - pad.b - s(6);

    drawLED(ctx, pad.l + s(10), ledY, isRunning, COLORS.led.on, sc);
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(9);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("RUN", pad.l + s(18), ledY);

    drawLED(ctx, pad.l + s(54), ledY, allDone && globalCycle > 0, "#38bdf8", sc);
    ctx.fillText("DONE", pad.l + s(62), ledY);

    drawLED(ctx, pad.l + s(106), ledY, !allDone && !isRunning && globalCycle > 0, COLORS.led.error, sc);
    ctx.fillText("ERR", pad.l + s(114), ledY);

    // Cycle + capacity counter
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(9);
    ctx.textAlign = "right";
    ctx.fillText(
      `${numCores}/${HW.NUM_CORES} cores · cycle ${globalCycle}`,
      W - pad.r - s(4), ledY,
    );

    // Zoom hint
    ctx.fillStyle = "#334155";
    ctx.font = font(7);
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("Ctrl+Scroll to zoom · Click chip/core to inspect", W / 2, H - s(2));

    clickRegionsRef.current = regions;
  }, [prepareCanvas, dimensions, zoom, coreStates, playback, selectedCore, numCores, allDone, globalCycle, programName]);

  useAnimationLoop(draw, 20);

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      for (const region of clickRegionsRef.current) {
        if (
          mx >= region.x && mx <= region.x + region.w &&
          my >= region.y && my <= region.y + region.h
        ) {
          if (region.action === "selectCore" && region.coreId !== undefined) {
            if (region.coreId < numCores) {
              setSelectedCore(region.coreId);
            }
          }
          return;
        }
      }
    },
    [setSelectedCore, numCores],
  );

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className="h-full w-full cursor-pointer"
      style={{ minHeight: "max(420px, 55vh)" }}
    />
  );
};

export default QubicBoardView;
