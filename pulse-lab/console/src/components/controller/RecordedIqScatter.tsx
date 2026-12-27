import { useEffect, useMemo, useRef, useState } from "react";
import { formatValue, record, type RecordedArtifact } from "./recordedTypes";

type IqSample = [i: number, q: number, level: number];

interface ReadoutWindow {
  readout: number;
  qudit: number;
  iteration: number[];
  start_ns: number;
  end_ns: number;
}

const palette = ["#76b900", "#38bdf8", "#fb923c", "#c084fc", "#f472b6", "#2dd4bf", "#facc15", "#a3a3a3"];
const colorFor = (level: number) => palette[level] ?? `hsl(${(level * 137.508) % 360} 70% 55%)`;
const tickText = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4, useGrouping: false });
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const index = (value: unknown): value is number => finite(value) && Number.isSafeInteger(value) && value >= 0;
const measurement = (value: unknown): value is ReadoutWindow => {
  const item = record(value);
  return index(item.readout) && index(item.qudit) && Array.isArray(item.iteration) && item.iteration.every(index) &&
    finite(item.start_ns) && finite(item.end_ns) && item.end_ns >= item.start_ns;
};
const sample = (value: unknown): value is IqSample => Array.isArray(value) && value.length === 3 &&
  finite(value[0]) && finite(value[1]) && index(value[2]);

function readIq(artifact?: RecordedArtifact) {
  if (artifact?.encoding !== "utf-8") return;
  try {
    const { format, measurements, shots } = record(JSON.parse(artifact.text));
    if (format !== "pulse-lab.readout-iq/1" || !Array.isArray(measurements) || !measurements.every(measurement) ||
        !Array.isArray(shots) || !shots.every(row => Array.isArray(row) && row.length === measurements.length &&
          row.every(cell => cell === null || sample(cell)))) return;
    return { measurements, shots: shots as Array<Array<IqSample | null>> };
  } catch { /* The saved artifact remains available for download. */ }
}

function drawScatter(canvas: HTMLCanvasElement, samples: IqSample[]) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width < 180 || height < 150) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  const density = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = width * density;
  canvas.height = height * density;
  context.scale(density, density);

  const left = 72, right = width - 30, top = 14, bottom = height - 40;
  const plotWidth = right - left, plotHeight = bottom - top;
  let minI = Infinity, maxI = -Infinity, minQ = Infinity, maxQ = -Infinity;
  for (const [i, q] of samples) {
    minI = Math.min(minI, i); maxI = Math.max(maxI, i);
    minQ = Math.min(minQ, q); maxQ = Math.max(maxQ, q);
  }
  const magnitude = Math.max(Math.abs(minI), Math.abs(maxI), Math.abs(minQ), Math.abs(maxQ)) || 1;
  const middleI = (minI / magnitude + maxI / magnitude) / 2;
  const middleQ = (minQ / magnitude + maxQ / magnitude) / 2;
  const minimumSpan = 0.05;
  const stretch = Math.max((maxI / magnitude - minI / magnitude) / plotWidth,
    (maxQ / magnitude - minQ / magnitude) / plotHeight, minimumSpan / Math.min(plotWidth, plotHeight)) * 1.18;
  const centerX = (left + right) / 2, centerY = (top + bottom) / 2;
  const styles = getComputedStyle(canvas);
  const ink = styles.getPropertyValue("--muted").trim() || "#94a3b8";
  const grid = styles.getPropertyValue("--border").trim() || "#64748b";
  context.font = "11px ui-monospace, monospace";
  context.textBaseline = "middle";
  for (let tick = 0; tick <= 4; tick++) {
    const x = left + plotWidth * tick / 4;
    const y = bottom - plotHeight * tick / 4;
    context.strokeStyle = grid;
    context.beginPath();
    context.moveTo(x, top); context.lineTo(x, bottom);
    context.moveTo(left, y); context.lineTo(right, y);
    context.stroke();
    context.fillStyle = ink;
    context.textAlign = "center";
    context.fillText(tickText.format((middleI + (x - centerX) * stretch) * magnitude), x, bottom + 12);
    context.textAlign = "right";
    context.fillText(tickText.format((middleQ + (centerY - y) * stretch) * magnitude), left - 7, y);
  }
  context.textAlign = "center";
  context.fillText("I", centerX, height - 8);
  context.fillText("Q", 12, centerY);
  context.globalAlpha = samples.length > 200 ? 0.46 : 0.82;
  for (const [i, q, level] of samples) {
    context.fillStyle = colorFor(level);
    context.beginPath();
    context.arc(centerX + (i / magnitude - middleI) / stretch, centerY - (q / magnitude - middleQ) / stretch, 2.4, 0, 2 * Math.PI);
    context.fill();
  }
}

export default function RecordedIqScatter({ artifact, download, loading, error }: {
  artifact?: RecordedArtifact;
  download?: string;
  loading: boolean;
  error?: string;
}) {
  const payload = useMemo(() => readIq(artifact), [artifact]);
  const [selected, setSelected] = useState(0);
  const active = Math.min(selected, (payload?.measurements.length ?? 1) - 1);
  const series = useMemo(() => {
    const points: IqSample[] = [];
    const counts = new Map<number, number>();
    let skipped = 0;
    for (const row of payload?.shots ?? []) {
      const point = row[active];
      if (point) {
        points.push(point);
        counts.set(point[2], (counts.get(point[2]) ?? 0) + 1);
      } else {
        skipped++;
      }
    }
    return { points, counts: [...counts].sort(([a], [b]) => a - b), skipped };
  }, [payload, active]);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const display = canvas.current;
    if (!display) return;
    const redraw = () => drawScatter(display, series.points);
    const size = new ResizeObserver(redraw);
    const theme = new MutationObserver(redraw);
    size.observe(display);
    theme.observe(document.documentElement, { attributes: true });
    redraw();
    return () => { size.disconnect(); theme.disconnect(); };
  }, [series]);

  return <section aria-label="Recorded IQ samples" className="space-y-3 border-t border-[var(--border)] pt-3 text-xs">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="font-semibold text-[var(--text)]">IQ samples</h3>
        <p className="mt-0.5 text-[var(--muted)]">CUDA-Q Pulse CPU simulation</p>
      </div>
      {download && <a className="text-[var(--accent)] underline underline-offset-2" href={download}>Download IQ samples</a>}
    </div>
    {error ? <p role="alert" className="break-words text-rose-400">Could not read IQ samples. {error}</p> :
      loading ? <p role="status" className="text-[var(--muted)]">Loading recorded IQ samples…</p> :
      !payload ? <p className="text-[var(--muted)]">IQ samples cannot be plotted from this export.</p> :
      !payload.measurements.length ? <p className="text-[var(--muted)]">No measurements are recorded in the IQ artifact.</p> : <>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="grid min-w-0 max-w-full gap-1 text-[var(--muted)]">
            Measurement
            <select className="min-w-0 max-w-full rounded border border-[var(--border)] bg-[var(--bg)] p-1.5 text-[var(--text)]"
              value={active} onChange={event => setSelected(Number(event.target.value))}>
              {payload.measurements.map((item, position) => <option key={position} value={position}>
                {position + 1}. Readout {item.readout} · qudit {item.qudit} · {formatValue(item.start_ns)}–{formatValue(item.end_ns)} ns
                {item.iteration.length ? ` · iteration ${item.iteration.join(".")}` : ""}
              </option>)}
            </select>
          </label>
          <p role="status" className="text-[var(--muted)]">
            {series.points.length.toLocaleString()} recorded · {series.skipped.toLocaleString()} skipped
          </p>
        </div>
        {series.points.length ? <>
          <canvas ref={canvas} role="img" aria-label={`I and Q scatter for measurement ${active + 1}`}
            className="block h-72 w-full rounded border border-[var(--border)] bg-[var(--bg)] sm:h-96" />
          <ul aria-label="Reported levels" className="flex flex-wrap gap-x-4 gap-y-2 text-[var(--muted)]">
            {series.counts.map(([level, count]) => <li key={level} className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colorFor(level) }} />
              Level {level} · {count.toLocaleString()}
            </li>)}
          </ul>
        </> : <p className="text-[var(--muted)]">No IQ samples were recorded for this measurement.</p>}
      </>}
  </section>;
}
