import { useCallback } from "react";
import { useAnimationLoop } from "../../hooks/useAnimationLoop";
import { useCanvasResize } from "../../hooks/useCanvasResize";
import { useCanvasZoom, makeScaler } from "../../hooks/useCanvasZoom";
import { useControllerStore } from "../../stores/controllerStore";
import {
  COLORS,
  QBLOX_COLORS,
  drawRoundedRect,
  drawModuleSlot,
  drawSequencerIndicator,
  drawLED,
  drawTriggerBus,
  drawWaveformMini,
} from "./controllerDrawUtils";
import { QBLOX_HW } from "../../simulation/qbloxTypes";
import { getCssVar } from "../../utils/themeColors";

type SeqStatus = "idle" | "active" | "done" | "error" | "sync" | "trigger" | "armed";

function deriveSeqStatus(
  cs: { done: boolean; activeBlock: string; extraState?: Record<string, unknown> } | undefined,
  isRunning: boolean,
): SeqStatus {
  if (!cs) return "idle";
  const extra = (cs.extraState ?? {}) as Record<string, unknown>;
  if ((extra.errorState as string | null)) return "error";
  if (cs.done) return "done";
  if (extra.waitingTrigger) return "trigger";
  if (extra.waitingSync) return "sync";
  if (isRunning && cs.activeBlock !== "idle") return "active";
  return "idle";
}

const STATUS_COLORS: Record<SeqStatus, string> = {
  idle: "#475569",
  active: "#76b900",
  done: "#38bdf8",
  error: "#ef4444",
  sync: "#a855f7",
  trigger: "#f59e0b",
  armed: "#06b6d4",
};

const QbloxClusterView = () => {
  const { canvasRef, dimensions, prepareCanvas } = useCanvasResize();
  const { zoom } = useCanvasZoom(canvasRef);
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
    const isRunning = playback === "playing";

    ctx.fillStyle = QBLOX_COLORS.chassisBg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = QBLOX_COLORS.chassisBorder;
    ctx.lineWidth = 2 * sc;
    drawRoundedRect(ctx, s(4), s(4), W - s(8), H - s(8), s(6));
    ctx.stroke();

    // Title
    ctx.fillStyle = COLORS.text;
    ctx.font = font(12, "bold ");
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(QBLOX_HW.CLUSTER_MODEL, s(16), s(10));

    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(9);
    ctx.fillText(programName || "No Program Loaded", s(16), s(26));

    // Board specs
    ctx.textAlign = "right";
    ctx.fillText(`${numCores} sequencers · ${QBLOX_HW.DAC_RESOLUTION}-bit DAC · ${QBLOX_HW.ADC_RESOLUTION}-bit ADC`, W - s(16), s(10));
    ctx.fillText(`BB: ${QBLOX_HW.BASEBAND_SAMPLE_RATE_GSPS}GSPS · RF: ${QBLOX_HW.RF_SAMPLE_RATE_GSPS}GSPS`, W - s(16), s(22));

    // Module rack area
    const rackX = s(16);
    const rackY = s(50);
    const rackW = W - s(32);
    const rackH = H - s(100);

    ctx.fillStyle = getCssVar("--bg", "#080c12");
    drawRoundedRect(ctx, rackX, rackY, rackW, rackH, s(4));
    ctx.fill();
    ctx.strokeStyle = "#1a2535";
    ctx.lineWidth = sc;
    ctx.stroke();

    // Module slots
    const maxModules = Math.min(8, Math.max(numCores, 2));
    const moduleGap = s(8);
    const moduleW = Math.min(s(100), (rackW - moduleGap * (maxModules + 1)) / maxModules);
    const moduleH = rackH * 0.6;
    const moduleStartX = rackX + (rackW - maxModules * (moduleW + moduleGap) + moduleGap) / 2;
    const moduleY = rackY + rackH * 0.08;

    const hasError = coreStates.some((cs) =>
      (cs.extraState as Record<string, unknown>)?.errorState != null,
    );

    for (let mi = 0; mi < maxModules; mi++) {
      const mx = moduleStartX + mi * (moduleW + moduleGap);
      const cs = coreStates[mi];
      const isLoaded = mi < numCores && !!cs;
      const status = deriveSeqStatus(cs, isRunning);
      const isActive = status === "active";
      const moduleType = (cs?.extraState as Record<string, unknown>)?.moduleType as string ?? "qcm";

      drawModuleSlot(ctx, mx, moduleY, moduleW, moduleH,
        isLoaded ? `Seq${cs.id}` : `Slot ${mi}`,
        isLoaded ? moduleType : "empty",
        isActive, sc);

      // Status badge
      if (isLoaded) {
        const badgeX = mx + s(3);
        const badgeY = moduleY + s(3);
        const badgeW = moduleW - s(6);
        const badgeH = s(12);
        ctx.fillStyle = STATUS_COLORS[status] + "30";
        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, s(2));
        ctx.fill();
        ctx.fillStyle = STATUS_COLORS[status];
        ctx.font = font(7, "bold ");
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(status.toUpperCase(), badgeX + badgeW / 2, badgeY + badgeH / 2);
      }

      // Sequencer indicator inside module
      if (isLoaded) {
        const indSize = s(10);
        const indX = mx + (moduleW - indSize) / 2;
        const indY = moduleY + moduleH - indSize - s(6);
        const syncState = (cs.extraState as Record<string, unknown>)?.waitingSync as boolean;
        const seqState = cs.done ? "done" : syncState ? "sync" : isActive ? "active" : "idle";
        drawSequencerIndicator(ctx, indX, indY, indSize, seqState, mi === selectedCore, sc);
      }

      // NCO frequency indicator
      if (isLoaded) {
        const ncoFreq = (cs.extraState as Record<string, unknown>)?.ncoFreqSteps as number ?? 0;
        const freqMHz = ncoFreq / QBLOX_HW.NCO_FREQ_STEPS_PER_HZ / 1e6;
        ctx.fillStyle = QBLOX_COLORS.ncoIndicator;
        ctx.font = font(7);
        ctx.textAlign = "center";
        ctx.fillText(`NCO: ${freqMHz.toFixed(0)}MHz`, mx + moduleW / 2, moduleY + moduleH + s(10));
      }

      // IQ waveform mini when active pulse events exist
      if (isLoaded && cs.pulseTrace.length > 0) {
        const miniW = moduleW - s(8);
        const miniH = s(16);
        const miniX = mx + s(4);
        const miniY = moduleY + moduleH + s(16);
        const recent = cs.pulseTrace.slice(-20);
        const amps = recent.map((p) => p.amplitude / QBLOX_HW.GAIN_MAX);
        drawWaveformMini(ctx, miniX, miniY, miniW, miniH, amps, "#76b900", sc);
      }
    }

    // Acquisition feedback arrows
    const acqSeqs = coreStates.filter((cs) => {
      const acqs = (cs.extraState as Record<string, unknown>)?.acquisitionEvents as unknown[];
      return acqs && acqs.length > 0;
    });
    if (acqSeqs.length > 0) {
      ctx.save();
      ctx.setLineDash([s(3), s(3)]);
      ctx.strokeStyle = "#06b6d4";
      ctx.lineWidth = sc;
      for (const cs of acqSeqs) {
        const mi = coreStates.indexOf(cs);
        if (mi < 0 || mi >= maxModules) continue;
        const mx = moduleStartX + mi * (moduleW + moduleGap);
        const startY = moduleY + moduleH + s(30);
        ctx.beginPath();
        ctx.moveTo(mx + moduleW / 2, startY);
        ctx.lineTo(mx + moduleW / 2, startY + s(12));
        ctx.lineTo(mx + moduleW / 2 - s(4), startY + s(8));
        ctx.moveTo(mx + moduleW / 2, startY + s(12));
        ctx.lineTo(mx + moduleW / 2 + s(4), startY + s(8));
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Trigger bus
    const busY = moduleY + moduleH + s(46);
    const busActive = coreStates.some((cs) =>
      (cs.extraState as Record<string, unknown>)?.waitingSync === true ||
      (cs.extraState as Record<string, unknown>)?.waitingTrigger === true);
    drawTriggerBus(ctx, rackX + s(10), rackX + rackW - s(10), busY, busActive, sc);

    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(7);
    ctx.textAlign = "center";
    ctx.fillText("Backplane Trigger Bus", rackX + rackW / 2, busY - s(6));

    // Trigger routing indicators
    const triggerSeqs = coreStates.filter((cs) =>
      (cs.extraState as Record<string, unknown>)?.waitingTrigger === true);
    if (triggerSeqs.length > 0) {
      ctx.fillStyle = "#f59e0b";
      ctx.font = font(7);
      for (const cs of triggerSeqs) {
        const mi = coreStates.indexOf(cs);
        if (mi < 0 || mi >= maxModules) continue;
        const mx = moduleStartX + mi * (moduleW + moduleGap);
        ctx.textAlign = "center";
        ctx.fillText("⚡ WAIT_TRIGGER", mx + moduleW / 2, busY + s(8));
      }
    }

    // Status LEDs
    const ledY = H - s(30);
    drawLED(ctx, s(20), ledY, isRunning, COLORS.led.on, sc);
    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(9);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("RUN", s(28), ledY);

    drawLED(ctx, s(70), ledY, allDone && globalCycle > 0, "#38bdf8", sc);
    ctx.fillText("DONE", s(78), ledY);

    drawLED(ctx, s(120), ledY, hasError, COLORS.led.error, sc);
    ctx.fillText("ERR", s(128), ledY);

    ctx.fillStyle = COLORS.textMuted;
    ctx.font = font(9);
    ctx.textAlign = "right";
    ctx.fillText(`step ${globalCycle}`, W - s(16), ledY);

    ctx.fillStyle = "#334155";
    ctx.font = font(7);
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("Ctrl+Scroll to zoom · Click module to select", W / 2, H - s(4));
  }, [prepareCanvas, dimensions, zoom, coreStates, playback, selectedCore, numCores, allDone, globalCycle, programName]);

  useAnimationLoop(draw, 20);

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const { width: W, height: H } = dimensions;
      const { s } = makeScaler(W, H, zoom);
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      const maxModules = Math.min(8, Math.max(numCores, 2));
      const moduleGap = s(8);
      const rackW = W - s(32);
      const rackX = s(16);
      const rackH = H - s(100);
      const moduleW = Math.min(s(100), (rackW - moduleGap * (maxModules + 1)) / maxModules);
      const moduleH = rackH * 0.6;
      const moduleStartX = rackX + (rackW - maxModules * (moduleW + moduleGap) + moduleGap) / 2;
      const moduleY = s(50) + rackH * 0.08;

      for (let mi = 0; mi < Math.min(maxModules, numCores); mi++) {
        const modX = moduleStartX + mi * (moduleW + moduleGap);
        if (mx >= modX && mx <= modX + moduleW && my >= moduleY && my <= moduleY + moduleH) {
          setSelectedCore(mi);
          return;
        }
      }
    },
    [canvasRef, dimensions, zoom, numCores, setSelectedCore],
  );

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className="h-full w-full cursor-pointer"
      style={{ minHeight: "max(360px, 45vh)" }}
    />
  );
};

export default QbloxClusterView;
