import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import LearnButton from "../common/LearnButton";
import Panel from "../common/Panel";
import { activeRun, type AxisKind, type AxisValue, type Execution, type Recipe, type RecipeFile, type Spacing, type SweepAxis, type SweepRun } from "./sweepData";
import type { SweepDraft, AxisDraft } from "./sweepDrafts";

type SweepAction = "validate" | "save" | "compile" | "run";

interface SweepBuilderProps {
  record: RecipeFile;
  executionOnly?: boolean;
  readiness?: ReactNode;
  experimentPicker: ReactNode;
  run: SweepRun | null;
  busy: boolean;
  draft?: SweepDraft;
  hardwareReview: Execution | null;
  hardwarePreview?: Record<string, unknown>;
  onChange: (axes: AxisDraft[]) => void;
  onRebase: () => void;
  onDiscard: () => void;
  onAction: (action: SweepAction, recipe: Recipe) => void;
  onCancel: () => void;
  onConfirmHardware: () => void;
  onDismissHardware: () => void;
  message: string | null;
  error: string | null;
}

const control = "w-full min-w-0 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1";
const field = "grid min-w-0 gap-1";
const button = "rounded-md border border-[var(--border)] px-2 py-1 text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-50";
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function axisDraft(axis: SweepAxis, id: number): AxisDraft {
  return {
    id,
    initial: axis,
    name: axis.name,
    label: axis.label ?? "",
    unit: axis.unit ?? "",
    type: axis.type ?? "float",
    spacing: axis.spacing ?? "linear",
    start: String(axis.start ?? 0),
    stop: String(axis.stop ?? 1),
    count: String(axis.count ?? 2),
    values: JSON.stringify(axis.values ?? [axis.start ?? 0, axis.stop ?? 1]),
  };
}

function valuesArray(text: string): AxisValue[] {
  try {
    const values: unknown = JSON.parse(text);
    if (Array.isArray(values) && values.length && values.every(value => ["number", "boolean", "string"].includes(typeof value))) {
      return values;
    }
  } catch {
    // The caller can show a single error for malformed or non-array input.
  }
  throw new Error("Explicit points must be a nonempty array of numbers, text, or Boolean values.");
}

function pointCount(axes: AxisDraft[]): number | null {
  try {
    return axes.reduce((total, axis) => {
      const count = axis.spacing === "values" ? valuesArray(axis.values).length
        : decimal.test(axis.count.trim()) ? Number(axis.count) : NaN;
      if (!Number.isInteger(count) || count <= 0) throw new Error();
      return total * count;
    }, 1);
  } catch {
    return null;
  }
}

function toAxis(draft: AxisDraft): SweepAxis {
  const axis: SweepAxis = {
    ...draft.initial,
    name: draft.name.trim(),
    label: draft.label.trim() || draft.name.trim(),
    unit: draft.unit.trim(),
    type: draft.type,
    spacing: draft.spacing,
  };
  if (!axis.name) throw new Error("Every sweep axis needs a parameter name.");
  if (draft.spacing === "values") {
    axis.values = valuesArray(draft.values);
    axis.start = axis.values[0];
    axis.stop = axis.values[axis.values.length - 1];
    axis.count = axis.values.length;
  } else {
    if (![draft.start, draft.stop, draft.count].every(value => decimal.test(value.trim()))) {
      throw new Error("Complete the start, stop, and point count with numbers for each sweep axis.");
    }
    axis.start = Number(draft.start);
    axis.stop = Number(draft.stop);
    axis.count = Number(draft.count);
    if (!Number.isFinite(axis.start) || !Number.isFinite(axis.stop) || !Number.isInteger(axis.count) || axis.count <= 0) {
      throw new Error("Use finite endpoints and a positive point count.");
    }
    delete axis.values;
  }
  delete axis.samples;
  return axis;
}

const SweepBuilder = ({
  record, experimentPicker, run, busy, draft, hardwareReview, hardwarePreview, onChange, onRebase, onDiscard, onAction, onCancel,
  onConfirmHardware, onDismissHardware, message, error, executionOnly = false, readiness,
}: SweepBuilderProps) => {
  const recipe = record.recipe;
  const previewText = hardwarePreview ? JSON.stringify(hardwarePreview, null, 2) : "";
  const draftAxes = executionOnly ? undefined : draft?.axes;
  const axes = draftAxes ?? recipe.axes.map(axisDraft);
  const conflicted = Boolean(draftAxes && draft?.revision !== record.revision);
  const [editAxis, setEditAxis] = useState(Boolean(draftAxes));
  const [localError, setLocalError] = useState<string | null>(null);
  const points = pointCount(axes);
  const running = activeRun(run);
  const hardware = recipe.backend?.startsWith("hardware:");
  const compileOnly = recipe.routine.options?.compile_only === true;
  const completed = run?.completed_points ?? 0;
  const percent = run?.point_count ? Math.round(100 * completed / run.point_count) : 0;

  function update(index: number, fields: Partial<AxisDraft>) {
    setLocalError(null);
    onChange(axes.map((axis, position) => position === index ? { ...axis, ...fields } : axis));
  }

  function changeType(index: number, type: AxisKind) {
    const axis = axes[index];
    const typeFields: Partial<AxisDraft> = { type };
    if (type === "string" || type === "boolean") {
      typeFields.spacing = "values";
      typeFields.unit = "";
      if (axis.type !== type) typeFields.values = type === "boolean" ? "[false, true]" : '["first", "second"]';
    } else if (type === "integer" && axis.spacing === "log") {
      typeFields.spacing = "linear";
    }
    update(index, typeFields);
  }

  function addAxis() {
    const names = new Set([...axes.map(axis => axis.name), ...Object.keys(recipe.parameters ?? {})]);
    let ordinal = axes.length + 1;
    while (names.has("parameter_" + ordinal)) ordinal += 1;
    const id = Math.max(-1, ...axes.map(axis => axis.id)) + 1;
    setLocalError(null);
    onChange([...axes, axisDraft({ name: "parameter_" + ordinal, start: 0, stop: 1, count: 2 }, id)]);
  }

  function removeAxis(id: number) {
    setLocalError(null);
    onChange(axes.filter(axis => axis.id !== id));
  }

  function action(next: SweepAction) {
    try {
      const draftRecipe = draftAxes ? { ...recipe, axes: draftAxes.map(toAxis) } : recipe;
      setLocalError(null);
      onAction(next, draftRecipe);
    } catch (exception) {
      setLocalError(exception instanceof Error ? exception.message : String(exception));
    }
  }

  const displayOrder = axes.map((_, index) => index);
  if (displayOrder.length > 1) [displayOrder[0], displayOrder[1]] = [displayOrder[1], displayOrder[0]];

  return (
    <Panel title={executionOnly ? "Execute experiment" : "Sweep Builder"} actions={executionOnly
      ? <Link className={button} to={`/calibration?${new URLSearchParams({ recipe: record.path })}#builder`}>Configure sweep</Link>
      : <LearnButton topic="parameter_sweep" />}>
      <div className="sweep-form min-w-0 space-y-4 text-xs">
        {experimentPicker}
        {readiness}
        {compileOnly && <p className="text-[var(--muted)]">Compile this motion capture to inspect its schedule.</p>}
        {executionOnly && !compileOnly && <p className="text-[var(--muted)]">Run uses the saved recipe.{draft && " Your unsaved sweep draft is kept in Calibration."}</p>}
        {conflicted && (
          <div className="space-y-2 rounded-md border border-amber-500/50 p-3">
            <p role="alert">The saved recipe changed. Review the saved axes and choose how to continue with your draft.</p>
            <details>
              <summary className="cursor-pointer">Review saved axes</summary>
              <pre className="mt-2 max-h-48 overflow-auto">{JSON.stringify(recipe.axes, null, 2)}</pre>
            </details>
            <p className="text-[var(--muted)]">Keeping the draft applies its axes to the latest recipe for review before saving.</p>
            <button type="button" className={button} disabled={busy || running} onClick={() => {
              setLocalError(null);
              onRebase();
            }}>Keep draft axes</button>
          </div>
        )}
        {!executionOnly && displayOrder.map(index => {
          const axis = axes[index];
          const title = index === 1 ? "Outer Sweep (Y-axis)" : index === 0 ? "Inner Sweep (X-axis)" : "Slice axis " + (index + 1);
          const name = axis.label || axis.name;
          return (
            <fieldset key={axis.id} disabled={busy || running || conflicted} className="min-w-0 rounded-md border border-[var(--border)] p-3">
              <legend className="max-w-full break-words px-1 font-semibold">{title}</legend>
              <p className="mb-2 break-words text-[var(--muted)]">{name}{axis.unit ? " (" + axis.unit + ")" : ""}</p>
              {editAxis && (
                <div className="sweep-fields mb-3 gap-3">
                  <label className={field + " col-span-full"}>Parameter name
                    <input className={control} value={axis.name} onChange={event => update(index, { name: event.target.value })} />
                  </label>
                  <label className={field}>Display label
                    <input className={control} value={axis.label} onChange={event => update(index, { label: event.target.value })} />
                  </label>
                  <label className={field}>Unit
                    <input className={control} value={axis.unit} onChange={event => update(index, { unit: event.target.value })} />
                  </label>
                  <label className={field}>Parameter type
                    <select className={control} value={axis.type} onChange={event => changeType(index, event.target.value as AxisKind)}>
                      <option value="float">Float</option><option value="integer">Integer</option><option value="boolean">Boolean</option><option value="string">Text</option>
                    </select>
                  </label>
                  <label className={field}>Spacing
                    <select className={control} value={axis.spacing} onChange={event => update(index, { spacing: event.target.value as Spacing })}>
                      <option value="linear" disabled={axis.type === "string" || axis.type === "boolean"}>Linear</option>
                      <option value="log" disabled={axis.type !== "float"}>Logarithmic</option>
                      <option value="values">Explicit</option>
                    </select>
                  </label>
                </div>
              )}
              {axis.spacing === "values" ? (
                <label className={field}>Points (JSON array)
                  <textarea className={control + " font-mono"} rows={2} value={axis.values} onChange={event => update(index, { values: event.target.value })} />
                </label>
              ) : (
                <div className="sweep-fields gap-3">
                  <label className={field}>Start
                    <input inputMode={axis.type === "integer" ? "numeric" : "decimal"} className={control + " font-mono"} value={axis.start}
                      onChange={event => update(index, { start: event.target.value })} />
                  </label>
                  <label className={field}>Stop
                    <input inputMode={axis.type === "integer" ? "numeric" : "decimal"} className={control + " font-mono"} value={axis.stop}
                      onChange={event => update(index, { stop: event.target.value })} />
                  </label>
                  <label className={field + " col-span-full"}>Points
                    <input inputMode="numeric" className={control + " max-w-[5rem] font-mono"}
                      value={axis.count} onChange={event => update(index, { count: event.target.value })} />
                  </label>
                </div>
              )}
              {editAxis && <button type="button" className={button + " mt-2"} onClick={() => removeAxis(axis.id)}>Remove axis</button>}
            </fieldset>
          );
        })}
        {!executionOnly && <div className="flex flex-wrap gap-2">
          <button type="button" className={button} aria-expanded={editAxis} onClick={() => setEditAxis(!editAxis)}>{editAxis ? "Done editing axes" : "Edit axes"}</button>
          {editAxis && <button type="button" className={button} disabled={busy || running || conflicted || axes.length >= 12} onClick={addAxis}>Add axis</button>}
        </div>}
        <div className="space-y-2 rounded-md border border-[var(--border)] p-3 text-[var(--muted)]">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><span>Total points</span><span className="min-w-0 break-words font-mono text-[var(--text)]">{points?.toLocaleString() ?? "—"}</span></div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><span>Backend</span><span className="min-w-0 break-words text-[var(--text)]">{recipe.backend ?? "simulator"}</span></div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><span>Shots per point</span><span className="min-w-0 break-words font-mono text-[var(--text)]">{recipe.shots ?? 1}</span></div>
          {run && (
            <div className="mt-2 space-y-2 border-t border-[var(--border)] pt-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><span>{run.status}</span><span className="min-w-0 break-words font-mono text-[var(--text)]">{completed} / {run.point_count} ({percent}%)</span></div>
              <progress aria-label="Sweep progress" max={Math.max(1, run.point_count)} value={completed} className="block h-2 w-full accent-[var(--accent)]" />
              {executionOnly && run.error && !localError && !error && (
                <p role="alert" className="break-words text-[var(--danger)]">{run.error}</p>
              )}
              {executionOnly && (run.status === "succeeded" || completed > 0) && <Link className="inline-block text-[var(--accent)] hover:underline"
                to={{ pathname: "/run", search: new URLSearchParams({ run: run.id }).toString(), hash: "program" }}>Inspect results</Link>}
            </div>
          )}
        </div>
        {hardwareReview && (
          <div className="space-y-2 rounded-md border border-amber-500/50 p-3" role="group" aria-label="Review hardware run">
            <p className="font-semibold">Review hardware run</p>
            <p className="break-words text-[var(--muted)]">{hardwareReview.backend} · {hardwareReview.target}</p>
            <p>{hardwareReview.point_count} points × {hardwareReview.shots} shots</p>
            {previewText && <details className="min-w-0 rounded border border-[var(--border)] p-2">
              <summary className="cursor-pointer font-medium">Adapter request preview</summary>
              <p className="my-2 text-[var(--muted)]">Includes up to three points in the adapter’s input units. Run supplies the snapshot paths and toolchain environment.</p>
              <pre aria-label="Preview of adapter input" className="max-h-48 overflow-auto rounded bg-[var(--bg)] p-2 text-xs">
                {previewText}
              </pre>
              <a className={button + " mt-2 inline-flex items-center"} download="pulse-lab-adapter-preview.json"
                href={`data:application/json;charset=utf-8,${encodeURIComponent(previewText)}`}>Download preview</a>
            </details>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button} onClick={onDismissHardware}>Cancel</button>
              <button type="button" className="rounded-md bg-amber-500 px-2 py-1 font-bold text-black disabled:opacity-50" disabled={busy}
                onClick={onConfirmHardware}>Confirm hardware run</button>
            </div>
          </div>
        )}
        {running ? (
          <button type="button" onClick={onCancel} disabled={busy} className="w-full rounded-md bg-red-600 px-3 py-2 font-bold text-white disabled:opacity-50">Cancel run</button>
        ) : (
          <button type="button" onClick={() => action("run")} disabled={compileOnly || busy || Boolean(draftAxes) || Boolean(hardwareReview)}
            className="w-full rounded-md bg-[var(--accent)] px-3 py-2 font-bold text-black transition-all hover:brightness-110 disabled:opacity-50">
            {hardware ? "Review hardware run" : executionOnly ? "Run experiment" : "Run sweep"}
          </button>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={button} disabled={busy || conflicted} onClick={() => action("validate")}>Validate</button>
          {!executionOnly && <button type="button" className={button} disabled={busy || !draftAxes || conflicted} onClick={() => action("save")}>Save recipe</button>}
          <button type="button" className={button} disabled={busy || Boolean(draftAxes) || running} onClick={() => action("compile")}>Compile</button>
          {draftAxes && <>
            <span className="text-[var(--muted)]">Unsaved sweep draft</span>
            <button type="button" className={button} disabled={busy} onClick={() => {
              setLocalError(null);
              onDiscard();
            }}>Discard draft</button>
          </>}
        </div>
        {(localError || error) && <p className="break-words text-[var(--danger)]" role="alert">{localError || error}</p>}
        {message && !localError && !error && <p className="break-words text-[var(--muted)]" role="status">{message}</p>}
      </div>
    </Panel>
  );
};

export default SweepBuilder;
