// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { PulseRpcError, rpc } from "../../pulse/rpc";
import { captureRustRecorder } from "../../pulse/browser/rustRecorder";
import { maxRustInputBytes, maxRustSourceBytes, type RustSourceBuild, type RustSourceInput,
  validateRustSourcePaths } from "../../pulse/browser/rustSourceInputs";
import { describeError, type ProjectFile } from "./pulseCompiler";

const button = "rounded-md border border-[var(--border)] px-3 py-1.5 text-xs hover:border-[var(--accent)] disabled:opacity-50";
const field = "min-h-8 min-w-0 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-xs";
const exampleSource = "routines/browser-rust-recorder.rs";
const exampleTarget = "devices/browser-rust-recorder-target.json";
const runtimeRoot = () => new URL("rust-runtime/", new URL(import.meta.env.BASE_URL, location.href));
type Phase = "opening" | "building" | "capturing" | "saving";

type BuildMessage = { id: number; wasm: ArrayBuffer } | { id: number; error: string } | { id: number; progress: string };

function buildSource(worker: Worker, input: RustSourceBuild, signal: AbortSignal, progress: (text: string) => void, reset: () => void) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const timeout = setTimeout(() => fatal("The browser Rust compiler did not finish within eight minutes."), 480_000);
    const clean = () => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      worker.removeEventListener("message", message);
      worker.removeEventListener("error", failed);
    };
    const abort = () => { clean(); reject(signal.reason); };
    const fatal = (message: string) => {
      clean();
      reset();
      reject(new Error(message));
    };
    const failed = (event: ErrorEvent) => fatal(event.message || "The browser Rust compiler stopped.");
    const message = ({ data }: MessageEvent<BuildMessage>) => {
      if (data.id !== input.id) return;
      if ("progress" in data) {
        progress(data.progress);
        return;
      }
      clean();
      if ("error" in data) reject(new Error(data.error));
      else resolve(data.wasm);
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.addEventListener("message", message);
    worker.addEventListener("error", failed);
    worker.postMessage(input, [...input.sources.map(file => file.bytes.buffer), input.target.buffer]);
  });
}

async function openExample(path: string, asset: string) {
  try {
    return await rpc<ProjectFile>("read_file", { path });
  } catch (error) {
    if (!(error instanceof PulseRpcError) || error.code !== "not_found") throw error;
  }
  const response = await fetch(new URL(asset, runtimeRoot()));
  if (!response.ok) throw new Error("The Rust recorder example is unavailable.");
  return rpc<ProjectFile>("create_file", { path, text: await response.text() });
}

async function sourceDigest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

function companionSources(source: string, directory: string, paths: string[]) {
  return paths.filter(path => path !== source && path.startsWith(directory) && /\.rs$/i.test(path)).sort();
}

async function readRustSources(paths: string[], directory: string, draft: string | undefined, signal: AbortSignal) {
  const relative = paths.map(path => path.slice(directory.length));
  validateRustSourcePaths(relative);
  const encoder = new TextEncoder();
  const sources: RustSourceInput[] = [];
  let total = 0;
  for (const [index, path] of paths.entries()) {
    signal.throwIfAborted();
    const text = index === 0 && draft !== undefined ? draft : (await rpc<ProjectFile>("read_file", { path })).text;
    const bytes = encoder.encode(text);
    if (bytes.length > maxRustInputBytes || (index === 0 && !bytes.length)) {
      throw new Error(`Choose a nonempty recorder and Rust source files up to 1 MiB each. Check ${path}.`);
    }
    total += bytes.length;
    if (total > maxRustSourceBytes) throw new Error("The Rust source directory exceeds the 4 MiB browser build limit.");
    sources.push({ path: relative[index], bytes });
  }
  return sources;
}

export default function BrowserRustSourceBuild({ path, paths, drafts, visible, editorSource, loading, onCreated }: {
  path: string;
  paths: string[];
  drafts: string[];
  visible: boolean;
  editorSource: string;
  loading: boolean;
  onCreated: (file: ProjectFile) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const worker = useRef<Worker>();
  const active = useRef<AbortController>();
  const operation = useRef(0);
  const navigate = useNavigate();
  const [source, setSource] = useState("");
  const [target, setTarget] = useState("");
  const [cycles, setCycles] = useState("20");
  const [phase, setPhase] = useState<Phase>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const sourcePaths = [...new Set([...paths, path])].filter(name => /\.rs$/i.test(name));
  const sourceDirectory = source.slice(0, source.lastIndexOf("/") + 1);
  const targetPaths = paths.filter(name => /\.json$/i.test(name) && !/\.lab\.json$/i.test(name) && name !== "pulse-lab.json");
  const useEditorSource = source === path;
  const waitingForEditor = useEditorSource && loading;
  const usingEditorDraft = useEditorSource && drafts.includes(source);
  const usingSavedRevision = (!useEditorSource && drafts.includes(source)) || drafts.includes(target) ||
    (source && companionSources(source, sourceDirectory, drafts).length > 0);

  useEffect(() => () => {
    active.current?.abort();
    worker.current?.terminate();
  }, []);

  useEffect(() => {
    if (!visible && active.current) {
      active.current.abort();
      worker.current?.terminate();
      worker.current = undefined;
    }
  }, [visible]);

  function open() {
    setSource(sourcePaths.includes(path) ? path : sourcePaths.includes(exampleSource) ? exampleSource : "");
    setTarget(targetPaths.includes(exampleTarget) ? exampleTarget : "");
    setError("");
    dialog.current?.showModal();
  }

  async function addExample() {
    setPhase("opening");
    setError("");
    try {
      const [example] = await Promise.all([
        openExample(exampleSource, "example.rs"), openExample(exampleTarget, "example-target.json"),
      ]);
      dialog.current?.close();
      onCreated(example);
    } catch (error) { setError(describeError(error)); }
    finally { setPhase(undefined); }
  }

  function cancel() {
    if (!active.current) {
      dialog.current?.close();
      return;
    }
    active.current.abort();
    worker.current?.terminate();
    worker.current = undefined;
  }

  async function build(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (phase || waitingForEditor || !source || !target) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setPhase("building");
    setStatus("Preparing the recorder source and target…");
    try {
      const latest = await rpc<Array<{ path: string }>>("list_files");
      const companions = companionSources(source, sourceDirectory, latest.map(file => file.path));
      const sourceFiles = [source, ...companions];
      const [sources, device] = await Promise.all([
        readRustSources(sourceFiles, sourceDirectory, useEditorSource ? editorSource : undefined, controller.signal),
        rpc<ProjectFile>("read_file", { path: target }),
      ]);
      const targetBytes = new TextEncoder().encode(device.text);
      if (!targetBytes.length || targetBytes.length > maxRustInputBytes) {
        throw new Error("Choose a nonempty Rust target JSON file up to 1 MiB.");
      }
      const [targetSha256, ...sourceDigests] = await Promise.all([
        sourceDigest(targetBytes), ...sources.map(file => sourceDigest(file.bytes)),
      ]);
      controller.signal.throwIfAborted();
      const compiler = worker.current ?? (worker.current =
        new Worker(new URL("../../pulse/browser/rustSourceBuild.worker.ts", import.meta.url), { type: "module" }));
      const input = { id: ++operation.current, runtime: runtimeRoot().href, sources, target: targetBytes };
      const wasm = await buildSource(compiler, input, controller.signal, setStatus, () => {
        compiler.terminate();
        worker.current = undefined;
      });
      setPhase("capturing");
      setStatus("Capturing the pulse program…");
      const name = source.split("/").pop()?.replace(/\.rs$/i, "").slice(0, 120) || "Rust recorder";
      const recording = await captureRustRecorder(new File([wasm], name + ".wasm"), Number(cycles), controller.signal);
      controller.signal.throwIfAborted();
      setPhase("saving");
      setStatus("Saving the recorded experiment…");
      const sourceNotes = companions.map((path, index) =>
        `// Rust workspace source SHA-256 ${sourceDigests[index + 1]} ${JSON.stringify(path)}\n`).join("");
      const document = {
        format: "cudaq-pulse.lab.experiment/1",
        source: `// Rust source SHA-256 ${sourceDigests[0]}\n// Rust target JSON SHA-256 ${targetSha256}\n${sourceNotes}${recording.source}`,
        recipe: {
          version: 1, name, target: recording.target, backend: "simulator", shots: 0, axes: [],
          parameters: recording.parameters,
          routine: { kind: "mlir", source: "recorded-rust.mlir", entry: "main", options: recording.options },
        },
      };
      const imported = await rpc<{ path: string }>("import_browser_experiment", { payload: JSON.stringify(document) });
      controller.signal.throwIfAborted();
      dialog.current?.close();
      navigate({ pathname: "/run", search: new URLSearchParams({ recipe: imported.path }).toString() });
    } catch (error) {
      if (!controller.signal.aborted) setError(describeError(error));
    } finally {
      active.current = undefined;
      setPhase(undefined);
    }
  }

  if (!visible) return null;

  return <>
    <button type="button" className={button} aria-haspopup="dialog" onClick={open}>Rust source</button>
    <dialog ref={dialog} aria-label="Build a browser Rust recorder"
      onCancel={event => { event.preventDefault(); if (phase !== "opening" && phase !== "saving") cancel(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-lg space-y-4 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-4 text-[var(--text)] backdrop:bg-black/60">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Build a Rust recorder</h2>
        <button type="button" className={button} disabled={phase === "opening" || phase === "saving"} onClick={cancel}>
          {phase ? "Cancel" : "Close"}
        </button>
      </div>
      <p className="text-xs text-[var(--muted)]">
        Compile a recorder with the bundled CUDA-Q Pulse Rust SDK. The first build loads the local Rust toolchain and may take a few minutes.
      </p>
      <button type="button" className={button} disabled={!!phase} onClick={() => void addExample()}>Open editable recorder example</button>
      <form className="space-y-3 text-xs" onSubmit={event => void build(event)}>
        <label className="grid gap-1">Recorder source
          <select className={field} required value={source} disabled={!!phase} onChange={event => setSource(event.target.value)}>
            <option value="">Choose a Rust file</option>
            {sourcePaths.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="grid gap-1">Target JSON
          <select className={field} required value={target} disabled={!!phase} onChange={event => setTarget(event.target.value)}>
            <option value="">Choose a target file</option>
            {targetPaths.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="grid gap-1">Recording duration in cycles
          <input className={field} type="number" min={1} max={1024} step={1} required value={cycles}
            disabled={!!phase} onChange={event => setCycles(event.target.value)} />
        </label>
        {usingEditorDraft && <p className="text-[var(--muted)]">Using the current editor draft.</p>}
        {usingSavedRevision && <p className="text-[var(--muted)]">Other workspace files use their saved revisions.</p>}
        <button type="submit" className={button} disabled={!!phase || waitingForEditor || !source || !target}>Build and import</button>
      </form>
      {phase && <p role="status" className="text-xs">{phase === "opening" ? "Opening the editable example…" : status}</p>}
      {error && <pre role="alert" className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs text-[var(--danger)]">{error}</pre>}
    </dialog>
  </>;
}
