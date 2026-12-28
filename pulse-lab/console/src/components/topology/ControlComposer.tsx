// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { rpc } from "../../pulse/rpc";
import { browserRuntime } from "../../pulse/runtimeMode";
import type { Workspace } from "../../pulse/Workspace";
import Panel from "../common/Panel";
import { formatValue, record, requestedControllerPartition, scalar, sharedOutput } from "../controller/recordedTypes";
import type { RecipeFile } from "../sweeps/sweepData";
import ControlWiringCanvas from "./ControlWiringCanvas";
import type { WiringSelection } from "./controlWiring";
import {
  Field, LinesEditor, MeasurementsEditor, PartsEditor, WiresEditor,
  controlButton, controlInput, controlMuted, controlPrimary,
} from "./ControlCompositionFields";
import {
  blankComposition, compositionExtension, createPart, defaultCompositionPath, exampleComposition,
  lineLabels, nextId, parseComposition, renamePart, sharedReadoutExample,
  type Composition, type CompositionPreview, type PartKind,
} from "./controlComposition";

type TextFile = { path: string; text: string; revision: string };
type Saved = { path: string; revision: string; contents: string };
type Sheet = "parts" | "lines" | "wires" | "measurements";
type PreviewState = { scope: string; attachedScope?: string; contents: string; value: CompositionPreview };

const sheets: [Sheet, string][] = [
  ["parts", "Parts"], ["lines", "Analog lines"], ["wires", "Feedback wires"], ["measurements", "Measured delays"],
];

function isCompositionPath(path: string) {
  return path.endsWith(compositionExtension) && !path.startsWith("/");
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function recipeScope(experiment: RecipeFile | null) {
  return experiment ? JSON.stringify([experiment.path, experiment.revision]) : "";
}

function ConnectionRow({ label, chain }: { label: string; chain: string[] }) {
  return <li className="grid min-w-0 gap-1 rounded-md border border-[var(--border)] p-2 sm:grid-cols-[minmax(0,8rem)_minmax(0,1fr)]">
    <span className="break-words text-xs font-semibold">{label}</span>
    <ol className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label={label}>
      {chain.map((node, index) => <li key={`${node}:${index}`} className="flex min-w-0 items-center gap-1.5 text-xs">
        {index > 0 && <span aria-hidden="true" className="text-[var(--accent)]">→</span>}
        <span className="min-w-0 break-all rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 font-mono">{node}</span>
      </li>)}
    </ol>
  </li>;
}

function Connections({ document }: { document: Composition }) {
  if (!document.lines.length && !document.wires.length) return null;
  return <ul aria-label="Signal paths" className="grid min-w-0 gap-2">
    {document.lines.map(line => {
      const endpoint = `Carrier ${line.carrier ?? "—"}`;
      const terminal = line.terminal || (line.kind === "return" ? "Choose input" : "Choose output");
      const chain = line.kind === "return" ? [endpoint, ...line.stages, terminal] : [terminal, ...line.stages, endpoint];
      return <ConnectionRow key={`line:${line.id}`} label={`${lineLabels[line.kind]} · ${line.id}`} chain={chain} />;
    })}
    {document.wires.map(wire => <ConnectionRow key={`wire:${wire.id}`} label={`Feedback · ${wire.id}`}
      chain={[wire.source || "Choose source", ...(wire.via ? [wire.via] : []), wire.target || "Choose target"]} />)}
  </ul>;
}

function RackControllers({ controllers, experiment }: { controllers: unknown[]; experiment: RecipeFile | null }) {
  const options = experiment?.recipe.routine.options;
  const requested = requestedControllerPartition(options);
  let selection = requested === undefined ? "Automatic" : `Controller ${requested}`;
  if (options?.controller_export === false) selection = "Disabled";
  else if (record(options?.controller).version === 2) selection = "v2 · Single controller required";
  return <div className="space-y-2 border-y border-[var(--border)] py-2">
    <ul aria-label="Controller sample rates" className="grid max-w-2xl gap-x-4 gap-y-1 sm:grid-cols-2">
      {controllers.map((value, index) => {
        const controller = record(value);
        const model = typeof controller.model === "string" ? controller.model.trim() : "";
        const rate = scalar(controller.sample_rate_ghz ?? controller.clock_ghz);
        return <li className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-xs" key={index}>
          <span className="min-w-0 break-words">Controller {index}{model && ` · ${model}`}</span>
          <span className="shrink-0 font-mono text-[var(--muted)]">
            {rate === undefined ? "Unreported" : `${formatValue(rate)} GSa/s`}
          </span>
        </li>;
      })}
    </ul>
    {experiment && <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
      <dl className="flex flex-wrap gap-x-2">
        <dt className="text-[var(--muted)]">Controller export</dt>
        <dd>{selection}</dd>
      </dl>
      <Link className="text-[var(--accent)] underline underline-offset-2" to={{
        pathname: "/", search: new URLSearchParams({ recipe: experiment.path, edit: "experiment" }).toString(),
      }}>Edit in Compiler</Link>
    </div>}
  </div>;
}

function DerivedOutputs({ controllers, role }: { controllers: unknown[]; role: "drive" | "readout" }) {
  const outputs = controllers.flatMap((value, controller) => {
    const lines = record(value)[`${role}_lines`];
    if (!Array.isArray(lines)) return [];
    return lines.flatMap((value, index) => {
      const line = record(value);
      const output = sharedOutput(line);
      if (!output) return [];
      const fallback = role === "drive" ? "Drive line" : "Readout line";
      const name = typeof line.name === "string" && line.name.trim() ? line.name.trim() : `${fallback} ${index}`;
      const returned = line.return_delay_ns;
      const delays = role === "readout" ? output.qudits.flatMap(qudit => {
        const ns = scalar(returned) ?? scalar(record(returned)[qudit]);
        return ns === undefined ? [] : [`q${qudit} · ${ns} ns`];
      }) : [];
      return [{ ...output, controller, index, name, delays }];
    });
  });
  if (!outputs.length) return null;
  return <div className="space-y-1 border-y border-[var(--border)] py-2 text-xs">
    <h4 className="font-semibold">Shared {role} outputs</h4>
    <ul aria-label={`Derived shared ${role} outputs`} className="space-y-1">
      {outputs.map(output => <li className="flex min-w-0 flex-wrap items-baseline gap-x-3" key={`${output.controller}:${output.index}`}>
        <span className="min-w-0 break-words">Controller {output.controller} · {output.name}</span>
        <span className="min-w-0 break-words font-mono">{output.qudits.map(qudit => `q${qudit}`).join(", ")}</span>
        <span className="text-[var(--muted)]">Up to {output.toneCapacity} {output.toneCapacity === 1 ? "tone" : "tones"} at once</span>
        {output.delays.length > 0 && <span className="basis-full text-[var(--muted)]">Return delays · {output.delays.join(", ")}</span>}
      </li>)}
    </ul>
  </div>;
}

function DerivedSystem({ preview, experiment }: { preview: CompositionPreview; experiment: RecipeFile | null }) {
  const [copyStatus, setCopyStatus] = useState("");
  const controllers = preview.control_system.controllers;
  const controllerCount = controllers?.length;
  const device = preview.device;
  return <div className="min-w-0 space-y-3 rounded-md border border-[var(--border)] bg-[var(--bg)] p-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="text-xs font-semibold">Derived control system</h3>
      {device && <p className={controlMuted}>{device.name} · {device.clock_ghz} GHz</p>}
    </div>
    {controllerCount !== undefined && <p className={controlMuted}>{controllerCount} {controllerCount === 1 ? "controller" : "controllers"}
      {preview.control_system.reference_clock_ghz !== undefined && ` · Shared reference ${preview.control_system.reference_clock_ghz} GHz`}</p>}
    {controllers && controllers.length > 1 && <RackControllers controllers={controllers} experiment={experiment} />}
    {controllers && <>
      <DerivedOutputs controllers={controllers} role="drive" />
      <DerivedOutputs controllers={controllers} role="readout" />
    </>}
    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs" aria-label="Timing derivation">{preview.explanation}</pre>
    <details className="space-y-2">
      <summary className="cursor-pointer text-xs font-medium">Wiring graph and control system JSON</summary>
      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words text-xs" aria-label="Wiring graph">{preview.graph}</pre>
      <pre className="max-h-72 overflow-auto text-xs" aria-label="Control system JSON">{JSON.stringify(preview.control_system, null, 2)}</pre>
    </details>
    {preview.mlir && <details className="space-y-2">
      <summary className="cursor-pointer text-xs font-medium">{browserRuntime ? "Checked Pulse MLIR" : "Pulse MLIR"}</summary>
      {navigator.clipboard && <div className="flex items-center gap-2">
        <button type="button" className={controlButton} onClick={() => {
          void navigator.clipboard.writeText(preview.mlir ?? "").then(() => setCopyStatus("Copied Pulse MLIR."),
            cause => setCopyStatus(errorText(cause)));
        }}>Copy Pulse MLIR</button>
        {copyStatus && <p className={controlMuted} role="status">{copyStatus}</p>}
      </div>}
      <pre tabIndex={0} className="max-h-80 overflow-auto text-xs" aria-label="Pulse MLIR">{preview.mlir}</pre>
    </details>}
  </div>;
}

export default function ControlComposer({ workspace, experiment, onAttached, deviceCarriers }: {
  workspace: Workspace; experiment: RecipeFile | null; onAttached?: () => void; deviceCarriers?: number[];
}) {
  const [document, setDocument] = useState(blankComposition);
  const [sheet, setSheet] = useState<Sheet>("parts");
  const [selection, setSelection] = useState<WiringSelection>();
  const [focusToken, setFocusToken] = useState(0);
  const editors = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState(defaultCompositionPath);
  const [saved, setSaved] = useState<Saved>();
  const [files, setFiles] = useState<string[]>([]);
  const [chosen, setChosen] = useState("");
  const [pending, setPending] = useState<"load" | "import" | "save" | "preview" | "attach">();
  const working = useRef(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [filesError, setFilesError] = useState("");
  const [preview, setPreview] = useState<PreviewState>();
  const [documentVersion, setDocumentVersion] = useState(0);
  const options = experiment?.recipe.routine.options;
  const attached = typeof options?.control_composition === "string" ? options.control_composition : "";
  const kind = experiment?.recipe.routine.kind;
  const adapter = kind === "visual" ? options?.language : kind;
  const rustNeedsSystem = !browserRuntime && adapter === "rust" && !(typeof options?.system_file === "string" && options.system_file.trim());
  const browserBackend = experiment?.recipe.backend ?? "simulator";
  const eligible = browserRuntime
    ? browserBackend === "simulator" && !options?.concrete &&
      (kind === "mlir" || (kind === "visual" && adapter === "mlir" && options?.place_qudits !== false))
    : adapter === "rust" ? !rustNeedsSystem : adapter === "python" && options?.mode !== "protocol";
  const contents = JSON.stringify(document);
  const destination = path.trim();
  const isSaved = saved?.path === destination && saved.contents === contents;
  const dirty = saved ? !isSaved : contents !== JSON.stringify(blankComposition());
  const scope = recipeScope(eligible ? experiment : null);
  const previewForDevice = preview?.scope === scope || preview?.attachedScope === scope ? preview : undefined;
  const result = previewForDevice?.contents === contents ? previewForDevice.value : undefined;
  const carriers = previewForDevice?.value.device?.carriers ?? deviceCarriers ?? [];

  useEffect(() => {
    let active = true;
    rpc<Array<{ path: string }>>("list_files").then(entries => {
      if (active) setFiles(entries.map(entry => entry.path).filter(isCompositionPath).sort());
    }).catch(cause => {
      if (active) setFilesError(errorText(cause));
    });
    return () => { active = false; };
  }, [workspace.root]);

  useEffect(() => {
    if (focusToken) editors.current?.focus({ preventScroll: true });
  }, [focusToken]);

  function edit(next: Composition) {
    setDocument(next);
    setError("");
    setNotice("");
  }

  async function work(action: NonNullable<typeof pending>, operation: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setPending(action);
    setError("");
    setNotice("");
    try {
      await operation();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      working.current = false;
      setPending(undefined);
    }
  }

  function open(file: string) {
    if (!file || (dirty && !window.confirm("Open another composition and discard this draft?"))) return;
    void work("load", async () => {
      const opened = await rpc<TextFile>("read_file", { path: file });
      const next = parseComposition(opened.text);
      edit(next);
      setPath(opened.path);
      setSaved({ path: opened.path, revision: opened.revision, contents: JSON.stringify(next) });
      setChosen(opened.path);
      setPreview(undefined);
      setSheet("parts");
      setSelection(undefined);
      setDocumentVersion(version => version + 1);
      setNotice(`Opened ${opened.path}.`);
    });
  }

  function importComposition(file: File) {
    if (dirty && !window.confirm("Import a composition and discard this draft?")) return;
    void work("import", async () => {
      if (file.size > 2 * 1024 * 1024) throw new Error("Choose an electronics file of at most 2 MiB.");
      const next = parseComposition(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
      edit(next);
      setPath(file.name.endsWith(compositionExtension) ? "devices/" + file.name : defaultCompositionPath);
      setSaved(undefined);
      setChosen("");
      setPreview(undefined);
      setSheet("parts");
      setSelection(undefined);
      setDocumentVersion(version => version + 1);
      setNotice("Imported as a draft.");
    });
  }

  function useExample(shared = false) {
    if (dirty && !window.confirm("Load the example and discard this draft?")) return;
    const first = carriers[0] ?? 0;
    const second = carriers[1] ?? (first === 0 ? 1 : 0);
    const sample = shared ? sharedReadoutExample(first, second) : exampleComposition();
    if (!shared && first !== 0) sample.lines = sample.lines.map(line => ({ ...line, carrier: first }));
    edit(sample);
    setSaved(undefined);
    setChosen("");
    setPath(shared ? "devices/shared-readout.electronics.json" : "devices/one-carrier-feedback.electronics.json");
    setPreview(undefined);
    setSheet("parts");
    setSelection(undefined);
    setDocumentVersion(version => version + 1);
  }

  function startBlank() {
    if (dirty && !window.confirm("Start a blank composition and discard this draft?")) return;
    edit(blankComposition());
    setSaved(undefined);
    setChosen("");
    setPath(defaultCompositionPath);
    setPreview(undefined);
    setSheet("parts");
    setSelection(undefined);
    setDocumentVersion(version => version + 1);
  }

  function save() {
    void work("save", async () => {
      if (!isCompositionPath(destination)) throw new Error("Save to a project-relative path ending in .electronics.json.");
      const text = JSON.stringify(document, null, 2) + "\n";
      const existing = saved?.path === destination ? saved.revision : undefined;
      const written = await rpc<TextFile>(existing ? "write_file" : "create_file", {
        path: destination, text, ...(existing ? { revision: existing } : {}),
      });
      setSaved({ path: written.path, revision: written.revision, contents });
      setPath(written.path);
      setChosen(written.path);
      setFiles(current => [...new Set([...current, written.path])].sort());
      setNotice(`Saved ${written.path}.`);
    });
  }

  function validate() {
    void work("preview", async () => {
      setPreview(undefined);
      const value = await rpc<CompositionPreview>("preview_control_composition", {
        document, ...(eligible && experiment ? { recipe_path: experiment.path } : {}),
      });
      setPreview({ scope, contents, value });
    });
  }

  function attach() {
    if (!eligible || !experiment || !isSaved) return;
    void work("attach", async () => {
      const updated = await rpc<RecipeFile>("attach_control_composition", {
        path: experiment.path, revision: experiment.revision, composition: destination, composition_revision: saved?.revision,
      });
      setPreview(current => current?.scope === scope && current.contents === contents
        ? { ...current, attachedScope: recipeScope(updated) } : current);
      setNotice(`Attached to ${experiment.recipe.name}.`);
      onAttached?.();
    });
  }

  function checkId(value: string, entries: Array<{ id: string }>) {
    if (!value || /[\p{C}]/u.test(value)) {
      setError("Enter a nonempty ID using printable characters.");
      return false;
    }
    if (entries.some(item => item.id === value)) {
      setError(`The ID ${value} is already in use.`);
      return false;
    }
    return true;
  }

  function addPart(kind: PartKind) {
    const id = nextId(kind.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase(), document);
    edit({ ...document, parts: [...document.parts, createPart(kind, id)] });
    choose({ kind: "parts", id });
    return id;
  }

  function choose(next: WiringSelection, focus = false) {
    setSheet(next.kind);
    setSelection(next.id ? next : undefined);
    if (focus) setFocusToken(token => token + 1);
  }

  const listed = [...new Set([...files, ...(attached ? [attached] : [])])].sort();
  return <Panel title="Control electronics">
    <fieldset className="min-w-0 space-y-4" disabled={Boolean(pending)}>
      <div className="grid min-w-0 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <Field label="Saved composition">
          <select className={controlInput} value={chosen} onChange={event => setChosen(event.target.value)}>
            <option value="">Choose an electronics file</option>
            {listed.map(file => <option value={file} key={file}>{file}{attached === file ? " (attached)" : ""}</option>)}
          </select>
        </Field>
        <button type="button" className={controlButton} disabled={!chosen} onClick={() => open(chosen)}>Open composition</button>
      </div>
      {filesError && <p className="text-xs text-[var(--danger)]" role="alert">{filesError}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={controlButton} onClick={startBlank}>New blank composition</button>
        <button type="button" className={controlButton} onClick={() => useExample()}>Load one-carrier feedback example</button>
        <button type="button" className={controlButton} onClick={() => useExample(true)}>Load shared readout example</button>
        <label className={`${controlButton} cursor-pointer focus-within:outline`}>
          Import electronics file
          <input type="file" accept=".json,application/json" className="sr-only" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) importComposition(file);
          }} />
        </label>
        {attached && attached !== saved?.path && <button type="button" className={controlButton}
          onClick={() => open(attached)}>Open attached composition</button>}
      </div>

      <ControlWiringCanvas key={documentVersion} document={document} knownCarriers={carriers} busy={Boolean(pending)}
        selection={selection} onAddPart={addPart} onSelect={next => choose(next, true)}
        onCarrier={carrier => choose({ kind: "lines", id: document.lines.find(line => line.carrier === carrier)?.id ?? "" }, true)}
        onConnect={(next, selected) => { edit(next); choose(selected); }} />

      <div className="flex flex-wrap gap-2" role="group" aria-label="Electronics editors">
        {sheets.map(([name, title]) => <button type="button" key={name} aria-pressed={sheet === name} onClick={() => {
          setSheet(name);
          setSelection(undefined);
        }}
          className={`${controlButton} ${sheet === name ? "border-[var(--accent)] text-[var(--accent)]" : "text-[var(--muted)]"}`}>
          {title} ({document[name].length})
        </button>)}
      </div>
      <div key={`${documentVersion}:${sheet}`} ref={editors} tabIndex={-1} role="region" aria-label="Selected electronics editor"
        className="min-w-0 rounded-md focus:outline focus:outline-1 focus:outline-offset-4 focus:outline-[var(--accent)]">
        {sheet === "parts" && <PartsEditor parts={document.parts} selected={selection?.id} select={id => choose({ kind: "parts", id })}
          change={part => edit({ ...document, parts: document.parts.map(item => item.id === part.id ? part : item) })}
          rename={(current, value) => {
            if (!checkId(value, document.parts)) return false;
            edit(renamePart(document, current, value));
            return true;
          }} remove={id => edit({ ...document, parts: document.parts.filter(item => item.id !== id) })} />}
        {sheet === "lines" && <LinesEditor document={document} carriers={carriers} selected={selection?.id} select={id => choose({ kind: "lines", id })}
          add={kind => {
            const id = nextId(kind, document);
            edit({ ...document, lines: [...document.lines, { id, kind, carrier: carriers[0] ?? 0, terminal: "", stages: [] }] });
            choose({ kind: "lines", id });
          }}
          replace={line => edit({ ...document, lines: document.lines.map(item => item.id === line.id ? line : item) })}
          rename={(current, value) => {
            if (checkId(value, document.lines)) {
              edit({ ...document, lines: document.lines.map(line => line.id === current ? { ...line, id: value } : line) });
              if (selection?.id === current) choose({ kind: "lines", id: value });
            }
          }} remove={id => edit({ ...document, lines: document.lines.filter(line => line.id !== id) })} />}
        {sheet === "wires" && <WiresEditor document={document} selected={selection?.id} select={id => choose({ kind: "wires", id })}
          add={() => {
            const id = nextId("feedback", document);
            edit({ ...document, wires: [...document.wires, { id, source: "", target: "" }] });
            choose({ kind: "wires", id });
          }}
          replace={wire => edit({ ...document, wires: document.wires.map(item => item.id === wire.id ? wire : item) })}
          rename={(current, value) => {
            if (!checkId(value, document.wires)) return;
            edit({ ...document,
              wires: document.wires.map(wire => wire.id === current ? { ...wire, id: value } : wire),
              measurements: document.measurements.map(measurement => measurement.kind === "wire" && measurement.wire === current
                ? { ...measurement, wire: value } : measurement),
            });
            if (selection?.id === current) choose({ kind: "wires", id: value });
          }} remove={id => edit({ ...document, wires: document.wires.filter(wire => wire.id !== id) })} />}
        {sheet === "measurements" && <MeasurementsEditor document={document} carriers={carriers}
          add={() => edit({ ...document, measurements: [...document.measurements,
            { kind: "wire", wire: document.wires[0]?.id ?? "", ns: null }] })}
          replace={(index, measurement) => edit({ ...document, measurements: document.measurements.map((item, i) => i === index ? measurement : item) })}
          remove={index => edit({ ...document, measurements: document.measurements.filter((_, i) => i !== index) })} />}
      </div>

      {(document.lines.length > 0 || document.wires.length > 0) && <details className="space-y-2">
        <summary className="cursor-pointer text-xs font-medium">Signal paths as text</summary>
        <Connections document={document} />
      </details>}
      <div className="flex flex-wrap items-end gap-2 border-t border-[var(--border)] pt-3">
        <Field label="Composition path" className="flex-1 basis-64">
          <input className={`${controlInput} font-mono`} value={path} placeholder={defaultCompositionPath}
            spellCheck={false} onChange={event => { setPath(event.target.value); setNotice(""); }} />
        </Field>
        <button type="button" className={controlButton} disabled={isSaved || !destination} onClick={save}>Save composition</button>
        {browserRuntime && <a className={controlButton}
          href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(document, null, 2) + "\n")}`}
          download={destination.split("/").pop() || "control.electronics.json"}>Download composition</a>}
        <button type="button" className={controlPrimary} disabled={!document.lines.length} onClick={validate}>Derive control system</button>
        {eligible && attached !== destination && <button type="button" className={controlButton} disabled={!isSaved} onClick={attach}>Attach to experiment</button>}
      </div>
      {browserRuntime && experiment && !eligible && <p className={controlMuted}>
        Choose a browser simulator experiment with a visual Pulse graph or Pulse MLIR that still needs scheduling to attach this composition.
      </p>}
      {rustNeedsSystem && <p className={controlMuted}>Select a quantum system file for this Rust experiment to attach a composition.</p>}
      {attached && attached === destination && !notice && <p className={controlMuted}>Attached to {experiment?.recipe.name}.</p>}
      {pending && <p className={controlMuted} role="status">{
        { load: "Opening composition…", import: "Reading composition…", save: "Saving composition…", preview: "Deriving with CUDA-Q Pulse…", attach: "Validating and attaching…" }[pending]
      }</p>}
      {notice && <p role="status" className="break-words text-xs text-[var(--accent)]">{notice}</p>}
      {error && <p role="alert" className="whitespace-pre-wrap break-words text-xs text-[var(--danger)]">{error}</p>}
      {result && <DerivedSystem preview={result} experiment={eligible ? experiment : null} />}
    </fieldset>
  </Panel>;
}
