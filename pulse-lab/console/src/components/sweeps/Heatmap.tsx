import { useState, useRef, useEffect, useMemo, useCallback, type ReactNode } from "react";
import Panel from "../common/Panel";
import LearnButton from "../common/LearnButton";
import { formatValue, type AxisValue, type HeatmapData } from "./sweepData";

const COLORMAPS = {
  Blue: [[15, 26, 43], [22, 45, 70], [31, 68, 100], [43, 91, 127], [59, 115, 151],
    [83, 139, 174], [112, 164, 194], [147, 189, 213], [184, 214, 230], [222, 237, 246]],
  Gray: [[21, 21, 21], [43, 43, 43], [66, 66, 66], [90, 90, 90], [115, 115, 115],
    [140, 140, 140], [166, 166, 166], [193, 193, 193], [220, 220, 220], [248, 248, 248]],
} as const;

type Colormap = keyof typeof COLORMAPS;

function colorBand(colormap: Colormap, fraction: number) {
  const colors = COLORMAPS[colormap];
  const band = Math.min(colors.length - 1, Math.max(0, Math.floor(fraction * colors.length)));
  return colors[band];
}

/**
 * Canvas-based heatmap renderer for 2D sweep data.
 *
 * @returns Heatmap visualization panel.
 */
interface HeatmapProps {
  heatmapData: HeatmapData;
  selectedIndex: number | null;
  onSelect: (index: number) => void;
  controls: ReactNode;
}

type Cell = { row: number; column: number };
type Region = { start: Cell; end: Cell };

function bounds({ start, end }: Region) {
  return {
    firstRow: Math.min(start.row, end.row), lastRow: Math.max(start.row, end.row),
    firstColumn: Math.min(start.column, end.column), lastColumn: Math.max(start.column, end.column),
  };
}

function axisTickLabels(values: AxisValue[]) {
  const labels = values.map(value => value === "" ? '""' : formatValue(value, 8));
  const distinct = new Set<string>();
  const repeated = new Set<string>();
  for (const label of labels) {
    if (distinct.has(label)) repeated.add(label);
    distinct.add(label);
  }
  return labels.map((label, index) => repeated.has(label) ? String(values[index]) : label);
}

function axisTicks(labels: string[], span: number, spacing: number) {
  if (span <= 0) return [];
  const count = Math.min(labels.length, Math.max(1, Math.floor(span / spacing)));
  return Array.from({ length: count }, (_, tick) => {
    const index = count === 1 ? Math.floor(labels.length / 2) : Math.round(tick * (labels.length - 1) / (count - 1));
    return { index, label: labels[index], position: (index + 0.5) / labels.length };
  });
}

function labelWidth(labels: string[], limit: number) {
  return Math.min(limit, labels.reduce((width, label) => Math.max(width, 6 * label.length + 4), 20));
}

const Heatmap = ({ heatmapData, selectedIndex, onSelect, controls }: HeatmapProps) => {
  const values = useMemo(() => heatmapData.data.flat().filter(Number.isFinite).sort((a, b) => a - b), [heatmapData]);
  const fullMin = Math.min(0, values[0] ?? 0);
  const fullMax = Math.max(1, values[values.length - 1] ?? 1);
  const contrastStep = (fullMax - fullMin) / 200;
  const [colormap, setColormap] = useState<Colormap>("Blue");
  const [contrastMin, setContrastMin] = useState(fullMin);
  const [contrastMax, setContrastMax] = useState(fullMax);
  const [showCrosshair, setShowCrosshair] = useState(true);
  const [crosshairX, setCrosshairX] = useState(0.5);
  const [crosshairY, setCrosshairY] = useState(0.5);
  const [transpose, setTranspose] = useState(false);
  const [interpolate, setInterpolate] = useState(false);
  const [regionMode, setRegionMode] = useState(false);
  const [region, setRegion] = useState<Region>();
  const [hover, setHover] = useState<Cell>();
  const gesture = useRef<{ pointer: number; start: Cell; moved: boolean }>();
  const suppressClick = useRef(false);
  const [plotSize, setPlotSize] = useState({ width: 0, height: 0 });
  
  const mainCanvasRef = useRef<HTMLCanvasElement>(null);
  const xSliceCanvasRef = useRef<HTMLCanvasElement>(null);
  const ySliceCanvasRef = useRef<HTMLCanvasElement>(null);
  const colorbarCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setPlotSize({ width, height });
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const { data, pointIndices, xLabel, yLabel, xValues, yValues } = useMemo(() => {
    if (transpose) {
      return {
        data: heatmapData.data[0].map((_, c) => heatmapData.data.map(row => row[c])),
        pointIndices: heatmapData.pointIndices[0].map((_, c) => heatmapData.pointIndices.map(row => row[c])),
        xLabel: heatmapData.yLabel,
        yLabel: heatmapData.xLabel,
        xValues: heatmapData.yValues,
        yValues: heatmapData.xValues,
      };
    }
    return heatmapData;
  }, [heatmapData, transpose]);

  const xLabels = useMemo(() => axisTickLabels(xValues), [xValues]);
  const yLabels = useMemo(() => axisTickLabels(yValues), [yValues]);
  const xTickWidth = Math.min(plotSize.width, labelWidth(xLabels, 88));
  const yTickWidth = labelWidth(yLabels, 64);
  const xTicks = axisTicks(xLabels, plotSize.width, xTickWidth + 12);
  const yTicks = axisTicks(yLabels, plotSize.height, 21);
  const rows = data.length;
  const cols = data[0].length;
  const crosshairRow = Math.min(rows - 1, Math.floor(crosshairY * rows));
  const crosshairColumn = Math.min(cols - 1, Math.floor(crosshairX * cols));
  const cursor = hover ?? { row: crosshairRow, column: crosshairColumn };
  const summary = useMemo(() => {
    if (!region) return;
    const area = bounds(region);
    let count = 0, total = 0, minimum = Infinity, maximum = -Infinity;
    let peak: number | null = null;
    for (let row = area.firstRow; row <= area.lastRow; row++) {
      for (let column = area.firstColumn; column <= area.lastColumn; column++) {
        const value = data[row]?.[column], point = pointIndices[row]?.[column];
        if (!Number.isFinite(value) || point == null) continue;
        count++;
        total += value;
        minimum = Math.min(minimum, value);
        if (value > maximum) { maximum = value; peak = point; }
      }
    }
    return { count, mean: total / count, minimum, maximum, peak };
  }, [data, pointIndices, region]);

  useEffect(() => { setRegion(undefined); setHover(undefined); }, [rows, cols, transpose, xLabel, yLabel]);

  const contrastWidth = Math.max(Number.EPSILON, contrastMax - contrastMin);

  useEffect(() => {
    setContrastMin(current => Math.min(fullMax - contrastStep, Math.max(fullMin, current)));
    setContrastMax(current => Math.max(fullMin + contrastStep, Math.min(fullMax, current)));
  }, [fullMin, fullMax, contrastStep]);

  useEffect(() => {
    if (selectedIndex === null) return;
    const row = pointIndices.findIndex(row => row.includes(selectedIndex));
    if (row < 0) return;
    const col = pointIndices[row].indexOf(selectedIndex);
    setCrosshairX((col + 0.5) / cols);
    setCrosshairY((row + 0.5) / rows);
  }, [selectedIndex, pointIndices, rows, cols]);

  // Get color for value
  const getColor = useCallback((value: number): string => {
    const [r, g, b] = colorBand(colormap, (value - contrastMin) / contrastWidth);
    return `rgb(${r}, ${g}, ${b})`;
  }, [colormap, contrastMin, contrastWidth]);

  // Draw main heatmap
  useEffect(() => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    
    const width = rect.width;
    const height = rect.height;
    
    const cellW = width / cols;
    const cellH = height / rows;
    
    // Draw cells
    if (interpolate) {
      // Smooth rendering using image data
      const imageData = ctx.createImageData(cols, rows);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const value = data[r][c];
          if (!Number.isFinite(value)) continue;
          const [red, green, blue] = colorBand(colormap, (value - contrastMin) / contrastWidth);
          const idx = (r * cols + c) * 4;
          imageData.data[idx] = red;
          imageData.data[idx + 1] = green;
          imageData.data[idx + 2] = blue;
          imageData.data[idx + 3] = 255;
        }
      }
      
      // Create temporary canvas for scaling
      const tempCanvas = document.createElement("canvas");
      tempCanvas.width = cols;
      tempCanvas.height = rows;
      const tempCtx = tempCanvas.getContext("2d");
      if (tempCtx) {
        tempCtx.putImageData(imageData, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(tempCanvas, 0, 0, width, height);
      }
    } else {
      // Discrete cells
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (!Number.isFinite(data[r][c])) continue;
          ctx.fillStyle = getColor(data[r][c]);
          ctx.fillRect(c * cellW, r * cellH, cellW + 1, cellH + 1);
        }
      }
    }

    if (region) {
      const area = bounds(region);
      const x = area.firstColumn * cellW, y = area.firstRow * cellH;
      const w = (area.lastColumn + 1 - area.firstColumn) * cellW;
      const h = (area.lastRow + 1 - area.firstRow) * cellH;
      ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = "white";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2));
    }
    
    // Draw crosshair
    if (showCrosshair) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      
      const crossX = crosshairX * width;
      const crossY = crosshairY * height;
      
      ctx.beginPath();
      ctx.moveTo(crossX, 0);
      ctx.lineTo(crossX, height);
      ctx.stroke();
      
      ctx.beginPath();
      ctx.moveTo(0, crossY);
      ctx.lineTo(width, crossY);
      ctx.stroke();
      
      ctx.setLineDash([]);
    }
  }, [data, rows, cols, colormap, contrastMin, contrastMax, showCrosshair, crosshairX, crosshairY, interpolate, getColor, plotSize, contrastWidth, region]);

  // Draw X slice (horizontal cut)
  useEffect(() => {
    if (!showCrosshair) return;
    
    const canvas = xSliceCanvasRef.current;
    if (!canvas) return;
    
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    
    const width = rect.width;
    const height = rect.height;
    const padding = { top: 5, bottom: 5, left: 5, right: 5 };
    const plotW = width - padding.left - padding.right;
    const plotH = height - padding.top - padding.bottom;
    
    // Background
    ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
    ctx.fillRect(0, 0, width, height);
    
    // Get row data at crosshair Y position
    const rowData = data[crosshairRow];
    
    // Draw line
    ctx.strokeStyle = "#60a5fa";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let nextSegment = true;
    rowData.forEach((val, i) => {
      if (!Number.isFinite(val)) {
        nextSegment = true;
        return;
      }
      const x = padding.left + (i / Math.max(1, cols - 1)) * plotW;
      const y = padding.top + (1 - (val - contrastMin) / contrastWidth) * plotH;
      if (nextSegment) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      nextSegment = false;
    });
    ctx.stroke();

  }, [data, crosshairRow, cols, contrastMin, contrastMax, showCrosshair, plotSize, contrastWidth]);

  // Draw Y slice (vertical cut)
  useEffect(() => {
    if (!showCrosshair) return;
    
    const canvas = ySliceCanvasRef.current;
    if (!canvas) return;
    
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    
    const width = rect.width;
    const height = rect.height;
    const padding = { top: 5, bottom: 5, left: 5, right: 5 };
    const plotW = width - padding.left - padding.right;
    const plotH = height - padding.top - padding.bottom;
    
    // Background
    ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
    ctx.fillRect(0, 0, width, height);
    
    // Get column data at crosshair X position
    const colData = data.map(row => row[crosshairColumn]);
    
    // Draw line (rotated 90 degrees)
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let nextSegment = true;
    colData.forEach((val, i) => {
      if (!Number.isFinite(val)) {
        nextSegment = true;
        return;
      }
      const x = padding.left + ((val - contrastMin) / contrastWidth) * plotW;
      const y = padding.top + (i / Math.max(1, rows - 1)) * plotH;
      if (nextSegment) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      nextSegment = false;
    });
    ctx.stroke();

  }, [data, crosshairColumn, rows, contrastMin, contrastMax, showCrosshair, plotSize, contrastWidth]);

  // Draw colorbar
  useEffect(() => {
    const canvas = colorbarCanvasRef.current;
    if (!canvas) return;
    
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    
    const width = rect.width;
    const height = rect.height;
    
    const bands = COLORMAPS[colormap].length;
    for (let band = 0; band < bands; band++) {
      const [r, g, b] = COLORMAPS[colormap][bands - 1 - band];
      const top = Math.round(band * height / bands);
      const bottom = Math.round((band + 1) * height / bands);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(0, top, width, bottom - top);
    }
  }, [colormap, plotSize]);

  const cellAt = (event: React.MouseEvent<HTMLCanvasElement>): Cell => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / Math.max(1, rect.width);
    const y = (event.clientY - rect.top) / Math.max(1, rect.height);
    return { row: Math.min(rows - 1, Math.max(0, Math.floor(y * rows))),
      column: Math.min(cols - 1, Math.max(0, Math.floor(x * cols))) };
  };

  const crosshair = ({ row, column }: Cell) => {
    setCrosshairX((column + 0.5) / cols);
    setCrosshairY((row + 0.5) / rows);
  };

  const choose = (cell: Cell) => {
    crosshair(cell);
    const index = pointIndices[cell.row]?.[cell.column];
    if (index != null && index !== selectedIndex) onSelect(index);
  };

  const keyboard = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (event.key === "Escape") {
      setRegion(undefined); setRegionMode(false);
      return;
    }
    const delta = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key];
    if (!delta) return;
    event.preventDefault();
    const previous = { row: crosshairRow, column: crosshairColumn };
    const next = { row: Math.max(0, Math.min(rows - 1, previous.row + delta[0])),
      column: Math.max(0, Math.min(cols - 1, previous.column + delta[1])) };
    setHover(undefined);
    if (event.shiftKey || regionMode) {
      setRegion({ start: region?.start ?? previous, end: next });
      crosshair(next);
    } else choose(next);
  };

  // Auto-range contrast
  const autoContrast = () => {
    const p5 = values[Math.floor(values.length * 0.05)];
    const p95 = values[Math.floor(values.length * 0.95)];
    if (p5 !== undefined && p95 !== undefined && p5 < p95) {
      setContrastMin(p5);
      setContrastMax(p95);
    } else {
      setContrastMin(fullMin);
      setContrastMax(fullMax);
    }
  };

  return (
    <Panel title="2D Heatmap" actions={<LearnButton topic="parameter_sweep" />}>
      <div className="space-y-3 text-xs">
        {controls}
        {/* Controls row */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Colormap"
            value={colormap}
            onChange={(e) => setColormap(e.target.value as Colormap)}
            className="min-w-0 max-w-full rounded border border-[var(--border)] bg-[var(--panel)] px-2 py-1"
          >
            {Object.keys(COLORMAPS).map(cm => (
              <option key={cm} value={cm}>{cm}</option>
            ))}
          </select>
          
          <button
            aria-pressed={transpose}
            onClick={() => setTranspose(!transpose)}
            className={`px-2 py-1 rounded border ${transpose ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"}`}
          >
            Transpose
          </button>
          
          <button
            aria-pressed={showCrosshair}
            onClick={() => setShowCrosshair(!showCrosshair)}
            className={`px-2 py-1 rounded border ${showCrosshair ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"}`}
          >
            Cross-sections
          </button>
          
          <button
            aria-pressed={interpolate}
            onClick={() => setInterpolate(!interpolate)}
            className={`px-2 py-1 rounded border ${interpolate ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"}`}
          >
            Smooth
          </button>
          <button type="button" aria-pressed={regionMode} onClick={() => setRegionMode(current => !current)}
            className={`px-2 py-1 rounded border ${regionMode ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)]"}`}>
            Inspect region
          </button>
        </div>

        <div className="space-y-1">
          <p className="break-words text-[0.6875rem] text-[var(--muted)]">Y: {yLabel}</p>
          <div className="flex items-start">
            {/* Y slice (left) - hidden on small screens */}
            {showCrosshair && (
              <div className="mr-2 hidden w-8 shrink-0 sm:block md:w-12">
                <canvas
                  ref={ySliceCanvasRef}
                  aria-label="Vertical cross-section"
                  className="w-full rounded border border-[var(--border)] h-[220px] md:h-[260px]"
                />
              </div>
            )}
            <div className="h-[220px] shrink-0 py-px md:h-[260px]" style={{ width: yTickWidth + 7 }}>
              <div className="relative h-full font-mono text-[0.625rem] text-[var(--muted)]" aria-label={`${yLabel} ticks`}>
                {yTicks.map(tick => (
                  <span key={tick.index} title={String(yValues[tick.index])} style={{ top: `${tick.position * 100}%` }}
                    className="absolute inset-x-0 flex -translate-y-1/2 items-center justify-end gap-1">
                    <span className="truncate">{tick.label}</span>
                    <span className="w-[3px] shrink-0 border-t border-current" aria-hidden="true" />
                  </span>
                ))}
              </div>
            </div>

            {/* Main heatmap */}
            <div className="flex-1 min-w-0">
              <canvas
                ref={mainCanvasRef}
                aria-label="2D sweep heatmap"
                role="img"
                tabIndex={0}
                aria-description="Arrow keys move the crosshair. Shift plus arrow keys select a region."
                className="block w-full rounded border border-[var(--border)] cursor-crosshair h-[220px] md:h-[260px]"
                style={{ touchAction: regionMode ? "none" : "pan-y" }}
                onKeyDown={keyboard}
                onClick={event => {
                  if (suppressClick.current) { suppressClick.current = false; return; }
                  const cell = cellAt(event);
                  if (regionMode) { setRegion({ start: cell, end: cell }); crosshair(cell); }
                  else choose(cell);
                }}
                onPointerDown={event => {
                  if (event.button !== 0) return;
                  suppressClick.current = false;
                  const start = cellAt(event);
                  gesture.current = { pointer: event.pointerId, start, moved: false };
                  event.currentTarget.setPointerCapture(event.pointerId);
                  if (regionMode) setRegion({ start, end: start });
                }}
                onPointerMove={event => {
                  const cell = cellAt(event);
                  setHover(previous => previous?.row === cell.row && previous.column === cell.column ? previous : cell);
                  const active = gesture.current;
                  if (active?.pointer !== event.pointerId) return;
                  active.moved ||= cell.row !== active.start.row || cell.column !== active.start.column;
                  if (regionMode) setRegion({ start: active.start, end: cell });
                  else crosshair(cell);
                }}
                onPointerUp={event => {
                  const active = gesture.current;
                  gesture.current = undefined;
                  if (active?.pointer !== event.pointerId || !active.moved) return;
                  const cell = cellAt(event);
                  suppressClick.current = true;
                  if (regionMode) setRegion({ start: active.start, end: cell });
                  else choose(cell);
                }}
                onPointerCancel={() => { gesture.current = undefined; }}
                onPointerLeave={() => setHover(undefined)}
              />
              <div className="relative mx-px h-5 font-mono text-[0.625rem] text-[var(--muted)]" aria-label={`${xLabel} ticks`}>
                {xTicks.map(tick => {
                  const center = tick.position * plotSize.width;
                  const left = Math.max(0, Math.min(plotSize.width - xTickWidth, center - xTickWidth / 2));
                  return <div key={tick.index} title={String(xValues[tick.index])}>
                    <span className="absolute top-0 h-1 border-l border-current" style={{ left: `${tick.position * 100}%` }} aria-hidden="true" />
                    <span className="absolute top-1 truncate text-center" style={{ left, width: xTickWidth }}>{tick.label}</span>
                  </div>;
                })}
              </div>
              {/* X slice (bottom) */}
              {showCrosshair && (
                <canvas
                  ref={xSliceCanvasRef}
                  aria-label="Horizontal cross-section"
                  className="block w-full rounded border border-[var(--border)] h-[40px] sm:h-[50px]"
                />
              )}
              <p className="mt-1 break-words text-center text-[0.6875rem] text-[var(--muted)]">X: {xLabel}</p>
            </div>

            <div className="ml-2 flex max-w-[25%] shrink-0 flex-col items-center">
              <canvas
                ref={colorbarCanvasRef}
                aria-label="Color scale"
                className="w-4 rounded border border-[var(--border)] h-[220px] md:h-[260px]"
              />
              <div className="max-w-full break-words text-center text-[0.5625rem] text-[var(--muted)] mt-1">
                {contrastMax.toFixed(2)}
              </div>
              <div className="max-w-full break-words text-center text-[0.5625rem] text-[var(--muted)]">
                {contrastMin.toFixed(2)}
              </div>
            </div>
          </div>
        </div>

        {/* Contrast controls */}
        <div className="rounded-md border border-[var(--border)] p-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="text-[var(--muted)]">Contrast</span>
            <div className="flex gap-1">
              <button
                onClick={autoContrast}
                className="px-2 py-0.5 rounded text-[10px] border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
              >
                Auto
              </button>
              <button
                onClick={() => { setContrastMin(fullMin); setContrastMax(fullMax); }}
                className="px-2 py-0.5 rounded text-[10px] border border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
              >
                Full
              </button>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[var(--muted)] w-8">Min</span>
            <input
              type="range"
              aria-label="Minimum contrast"
              min={fullMin}
              max={fullMax}
              step={contrastStep}
              value={contrastMin}
              onChange={(e) => setContrastMin(Math.min(contrastMax - contrastStep, Number(e.target.value)))}
              className="h-1 min-w-0 flex-1 accent-[var(--accent)]"
            />
            <span className="min-w-[4ch] text-right font-mono">{contrastMin.toFixed(2)}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[var(--muted)] w-8">Max</span>
            <input
              type="range"
              aria-label="Maximum contrast"
              min={fullMin}
              max={fullMax}
              step={contrastStep}
              value={contrastMax}
              onChange={(e) => setContrastMax(Math.max(contrastMin + contrastStep, Number(e.target.value)))}
              className="h-1 min-w-0 flex-1 accent-[var(--accent)]"
            />
            <span className="min-w-[4ch] text-right font-mono">{contrastMax.toFixed(2)}</span>
          </div>
        </div>

        {(showCrosshair || hover) && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[0.625rem] text-[var(--muted)]">
            <span className="min-w-0 break-words">X = <span className="font-mono text-[var(--text)]">{formatValue(xValues[cursor.column], 4)}</span></span>
            <span className="min-w-0 break-words">Y = <span className="font-mono text-[var(--text)]">{formatValue(yValues[cursor.row], 4)}</span></span>
            <span className="min-w-0 break-words">{hover ? "Value under pointer" : "Value at crosshair"} <span className="font-mono text-[var(--text)]">{formatValue(data[cursor.row]?.[cursor.column])}</span></span>
          </div>
        )}
        {summary && <div className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--border)] p-2" aria-label="Selected heatmap region">
          <span>{summary.count} {summary.count === 1 ? "point" : "points"}</span>
          {summary.count > 0 && <span className="text-[var(--muted)]">
            Mean {formatValue(summary.mean)} · Min {formatValue(summary.minimum)} · Max {formatValue(summary.maximum)}
          </span>}
          {summary.peak !== null && <button type="button" className="rounded border border-[var(--border)] px-2 py-1"
            onClick={() => { if (summary.peak !== null) onSelect(summary.peak); }}>Open peak point</button>}
          <button type="button" className="rounded border border-[var(--border)] px-2 py-1" onClick={() => setRegion(undefined)}>Clear region</button>
        </div>}
      </div>
    </Panel>
  );
};

export default Heatmap;
