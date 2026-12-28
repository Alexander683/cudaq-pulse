// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useId, useState, type ReactNode } from "react";
import {
  lineLabels, measurementLabels, partFields, stageKinds,
  type Composition, type Line, type LineKind, type Measurement, type Part, type PartField, type PartKind, type Wire,
} from "./controlComposition";

export const controlInput = "min-w-0 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 text-xs text-[var(--text)] disabled:opacity-50";
export const controlButton = "touch-manipulation rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-xs font-medium hover:border-[var(--accent)] disabled:opacity-50";
export const controlPrimary = "touch-manipulation rounded-md bg-[var(--accent)] px-3 py-2 text-xs font-bold text-black disabled:opacity-50";
export const controlMuted = "text-xs text-[var(--muted)]";
const card = "min-w-0 space-y-3 rounded-md border border-[var(--border)] bg-[var(--panel)] p-3";
const row = "grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3";

export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`grid min-w-0 content-start gap-1 ${controlMuted} ${className}`}>
    <span>{label}</span>
    {children}
  </label>;
}

function Numeric({ value, label, min, integer, change, placeholder, choices }: {
  value: unknown; label: string; min?: number; integer?: boolean; change: (value: number | null) => void;
  placeholder?: string; choices?: number[];
}) {
  const listId = useId();
  return <Field label={label}>
    <input className={controlInput} type="number" step={integer ? "1" : "any"} min={min}
      list={choices?.length ? listId : undefined} placeholder={placeholder}
      value={typeof value === "number" && Number.isFinite(value) ? value : ""}
      onChange={event => change(Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : null)} />
    {Boolean(choices?.length) && <datalist id={listId}>{choices?.map(choice => <option key={choice} value={choice} />)}</datalist>}
  </Field>;
}

function PartRef({ label, parts, kinds, value, optional, change }: {
  label: string; parts: Part[]; kinds: PartKind[]; value: unknown; optional?: boolean; change: (value: string) => void;
}) {
  const selected = typeof value === "string" ? value : "";
  const choices = parts.filter(part => kinds.includes(part.kind));
  return <Field label={label}>
    <select className={controlInput} value={selected} onChange={event => change(event.target.value)}>
      <option value="">{optional ? "None" : `Choose ${kinds.join(" or ")}`}</option>
      {selected && !choices.some(part => part.id === selected) && <option value={selected}>{selected} (unavailable)</option>}
      {choices.map(part => <option key={part.id} value={part.id}>{part.id}</option>)}
    </select>
  </Field>;
}

function OrderedChoices({ label, values, parts, kinds, change }: {
  label: string; values: string[]; parts: Part[]; kinds: PartKind[]; change: (values: string[]) => void;
}) {
  const [selected, setSelected] = useState("");
  const choices = parts.filter(part => kinds.includes(part.kind) && !values.includes(part.id));
  const current = choices.some(part => part.id === selected) ? selected : "";
  function move(index: number, shift: number) {
    const next = values.slice();
    [next[index], next[index + shift]] = [next[index + shift], next[index]];
    change(next);
  }
  return <fieldset className="min-w-0 space-y-2 sm:col-span-full">
    <legend className={controlMuted}>{label}</legend>
    {values.length > 0 && <ol className="space-y-1">
      {values.map((id, index) => <li key={`${id}:${index}`} className="flex min-w-0 flex-wrap items-center gap-1 text-xs">
        <span className="mr-auto break-all font-mono">{id}{!parts.some(part => part.id === id && kinds.includes(part.kind)) && " (unavailable)"}</span>
        <button type="button" className={controlButton} onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Move ${id} earlier`}>↑</button>
        <button type="button" className={controlButton} onClick={() => move(index, 1)} disabled={index === values.length - 1} aria-label={`Move ${id} later`}>↓</button>
        <button type="button" className={controlButton} onClick={() => change(values.filter((_, i) => i !== index))} aria-label={`Remove ${id} from ${label}`}>Remove</button>
      </li>)}
    </ol>}
    <div className="flex items-center gap-2">
      <select className={controlInput} aria-label={`Choose for ${label}`} value={current} onChange={event => setSelected(event.target.value)}>
        <option value="">Choose {kinds.join(", ")}</option>
        {choices.map(part => <option key={part.id} value={part.id}>{part.id}</option>)}
      </select>
      <button type="button" className={controlButton} disabled={!current} onClick={() => {
        change([...values, current]);
        setSelected("");
      }}>Add</button>
    </div>
  </fieldset>;
}

function Identifier({ value, rename }: { value: string; rename: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const commit = () => {
    if (draft.trim() !== value) rename(draft.trim());
    setDraft(value);
  };
  return <Field label="ID">
    <input className={`${controlInput} font-mono`} value={draft} onChange={event => setDraft(event.target.value)}
      onBlur={commit} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
  </Field>;
}

function PartEditorField({ field, part, parts, change }: { field: PartField; part: Part; parts: Part[]; change: (value: unknown) => void }) {
  const value = part.fields[field.name];
  if (field.type === "number") return <Numeric label={field.label} value={value} min={field.min} integer={field.integer}
    placeholder={String(field.initial)} change={next => change(next ?? undefined)} />;
  if (field.type === "ref") return <PartRef label={field.label} parts={parts} kinds={field.kinds} value={value}
    optional={field.optional} change={next => change(next || undefined)} />;
  if (field.type === "refs") return <OrderedChoices label={field.label} values={Array.isArray(value) ? value.filter(id => typeof id === "string") : []}
    parts={parts} kinds={field.kinds} change={change} />;
  const limits: unknown[] = Array.isArray(value) ? value : [];
  function setLimit(index: number, next: number | null) {
    const values = [limits[0] ?? null, limits[1] ?? null];
    values[index] = next;
    change(values.every(item => item === null) ? undefined : values);
  }
  return <fieldset className="grid min-w-0 gap-2 sm:col-span-full sm:grid-cols-2">
    <legend className={controlMuted}>{field.label}</legend>
    <Numeric label="Low edge" value={limits[0]} min={0} change={next => setLimit(0, next)} />
    <Numeric label="High edge" value={limits[1]} min={0} change={next => setLimit(1, next)} />
  </fieldset>;
}

export function PartsEditor({ parts, selected, select, change, rename, remove }: {
  parts: Part[]; selected?: string; select: (id: string) => void; change: (part: Part) => void;
  rename: (current: string, next: string) => boolean; remove: (id: string) => void;
}) {
  const part = parts.find(part => part.id === selected) ?? parts[0];
  return <div className="grid min-w-0 items-start gap-3 md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
      <ul aria-label="Parts" className="max-h-60 min-w-0 space-y-1 overflow-auto">
        {parts.map(item => <li key={item.id}>
          <button type="button" className={`flex w-full min-w-0 justify-between gap-2 rounded-md border px-2 py-1.5 text-left text-xs ${
            item === part ? "border-[var(--accent)] bg-[var(--bg)]" : "border-transparent hover:border-[var(--border)]"
          }`} aria-pressed={item === part} onClick={() => select(item.id)}>
            <span className="break-all font-mono">{item.id}</span><span className="shrink-0 text-[var(--muted)]">{item.kind}</span>
          </button>
        </li>)}
      </ul>
    {part && <div key={part.id} role="group" aria-label={`Part ${part.id}`} className={card}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold">{part.kind}</h3>
        <button type="button" className={controlButton} onClick={() => remove(part.id)}>Remove part</button>
      </div>
      <div className={row}>
        <Identifier value={part.id} rename={id => { if (rename(part.id, id)) select(id); }} />
        {partFields[part.kind].map(field => <PartEditorField key={field.name} field={field} part={part} parts={parts} change={value => {
          const fields = { ...part.fields };
          if (value === undefined) delete fields[field.name];
          else fields[field.name] = value;
          change({ ...part, fields });
        }} />)}
      </div>
    </div>}
  </div>;
}

function LineEditor({ line, parts, carriers, change, rename, remove }: {
  line: Line; parts: Part[]; carriers: number[]; change: (line: Line) => void;
  rename: (value: string) => void; remove: () => void;
}) {
  return <fieldset className={card} aria-label={`Line ${line.id}`}>
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-xs font-semibold">{lineLabels[line.kind]} · {line.id}</h3>
      <button type="button" className={controlButton} onClick={remove}>Remove line</button>
    </div>
    <div className={row}>
      <Identifier value={line.id} rename={rename} />
      <Field label="Line kind">
        <select className={controlInput} value={line.kind} onChange={event => {
          const kind = event.target.value as LineKind;
          const terminal = kind === "return" ? "Input" : "Output";
          change({ ...line, kind, terminal: parts.some(part => part.id === line.terminal && part.kind === terminal) ? line.terminal : "" });
        }}>
          {Object.entries(lineLabels).map(([kind, title]) => <option value={kind} key={kind}>{title}</option>)}
        </select>
      </Field>
      <Numeric label="Physical carrier ID" min={0} integer value={line.carrier} choices={carriers} change={carrier => change({ ...line, carrier })} />
      <PartRef label={line.kind === "return" ? "Input" : "Output"} parts={parts} kinds={[line.kind === "return" ? "Input" : "Output"]}
        value={line.terminal} change={terminal => change({ ...line, terminal })} />
      <OrderedChoices label="Analog stages in signal order" parts={parts} kinds={stageKinds} values={line.stages}
        change={stages => change({ ...line, stages })} />
    </div>
  </fieldset>;
}

export function LinesEditor({ document, carriers, selected, select, add, replace, rename, remove }: {
  document: Composition; carriers: number[]; add: (kind: LineKind) => void; replace: (line: Line) => void;
  selected?: string; select: (id: string) => void;
  rename: (current: string, value: string) => void; remove: (id: string) => void;
}) {
  const current = document.lines.find(line => line.id === selected);
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      {Object.entries(lineLabels).map(([kind, label]) => <button type="button" className={controlButton}
        key={kind} onClick={() => add(kind as LineKind)}>Add {label.toLowerCase()} line</button>)}
    </div>
    {current && <Field label="Analog lines"><select className={controlInput} value={current.id} onChange={event => select(event.target.value)}>
      <option value="">All analog lines</option>
      {document.lines.map(line => <option key={line.id} value={line.id}>{lineLabels[line.kind]} · {line.id}</option>)}
    </select></Field>}
    {(current ? [current] : document.lines).map(line => <LineEditor key={line.id} line={line} parts={document.parts} carriers={carriers}
      change={replace} rename={value => rename(line.id, value)} remove={() => remove(line.id)} />)}
  </div>;
}

export function WiresEditor({ document, selected, select, add, replace, rename, remove }: {
  document: Composition; add: () => void; replace: (wire: Wire) => void;
  selected?: string; select: (id: string) => void;
  rename: (current: string, value: string) => void; remove: (id: string) => void;
}) {
  const current = document.wires.find(wire => wire.id === selected);
  return <div className="space-y-3">
    <button type="button" className={controlButton} onClick={add}>Add feedback wire</button>
    {current && <Field label="Feedback wires"><select className={controlInput} value={current.id} onChange={event => select(event.target.value)}>
      <option value="">All feedback wires</option>
      {document.wires.map(wire => <option key={wire.id} value={wire.id}>{wire.id}</option>)}
    </select></Field>}
    {(current ? [current] : document.wires).map(wire => <fieldset key={wire.id} className={card} aria-label={`Wire ${wire.id}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold">{wire.id}</h3>
        <button type="button" className={controlButton} onClick={() => remove(wire.id)}>Remove wire</button>
      </div>
      <div className={row}>
        <Identifier value={wire.id} rename={value => rename(wire.id, value)} />
        <PartRef label="Source" parts={document.parts} kinds={["Input", "Discriminator"]} value={wire.source}
          change={source => replace({ ...wire, source })} />
        <PartRef label="Target" parts={document.parts} kinds={["Sequencer", "Output"]} value={wire.target}
          change={target => replace({ ...wire, target })} />
        <PartRef label="Digital link" parts={document.parts} kinds={["DigitalLink"]} value={wire.via} optional
          change={via => replace({ ...wire, via: via || undefined })} />
      </div>
    </fieldset>)}
  </div>;
}

export function MeasurementsEditor({ document, carriers, add, replace, remove }: {
  document: Composition; carriers: number[]; add: () => void;
  replace: (index: number, measurement: Measurement) => void; remove: (index: number) => void;
}) {
  return <div className="space-y-3">
    <button type="button" className={controlButton} onClick={add}>Add measured delay</button>
    {document.measurements.map((measurement, index) => <fieldset key={index} className={card} aria-label={`Measured delay ${index + 1}`}>
      <div className="flex justify-end gap-2">
        <button type="button" className={controlButton} onClick={() => remove(index)}>Remove measured delay</button>
      </div>
      <div className={row}>
        <Field label="Measurement kind">
          <select className={controlInput} value={measurement.kind} onChange={event => {
            const kind = event.target.value as Measurement["kind"];
            replace(index, kind === "wire" ? { kind, ns: measurement.ns, wire: "" }
              : { kind, ns: measurement.ns, carrier: measurement.kind === "wire" ? 0 : measurement.carrier });
          }}>
            {Object.entries(measurementLabels).map(([kind, title]) => <option value={kind} key={kind}>{title}</option>)}
          </select>
        </Field>
        {measurement.kind === "wire" ? <Field label="Feedback wire">
          <select className={controlInput} value={measurement.wire} onChange={event => replace(index, { ...measurement, wire: event.target.value })}>
            <option value="">Choose a wire</option>
            {measurement.wire && !document.wires.some(wire => wire.id === measurement.wire) &&
              <option value={measurement.wire}>{measurement.wire} (unavailable)</option>}
            {document.wires.map(wire => <option key={wire.id}>{wire.id}</option>)}
          </select>
        </Field> : <Numeric label="Physical carrier ID" min={0} integer value={measurement.carrier} choices={carriers}
          change={carrier => replace(index, { ...measurement, carrier })} />}
        <Numeric label="Measured time (ns)" min={0} value={measurement.ns} change={ns => replace(index, { ...measurement, ns })} />
      </div>
    </fieldset>)}
  </div>;
}
