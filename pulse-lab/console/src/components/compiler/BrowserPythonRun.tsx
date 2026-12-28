// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { runPythonScript } from "../../pulse/browser/pythonRun";
import example from "../../pulse/browser/examples/mlir-script.py?raw";
import { PulseRpcError, rpc } from "../../pulse/rpc";
import { describeError, type ProjectFile } from "./pulseCompiler";

const examplePath = "routines/browser-python-mlir.py";
const button = "rounded-md border border-[var(--border)] px-3 py-1.5 text-xs hover:border-[var(--accent)] disabled:opacity-50";
type ScriptReport = Awaited<ReturnType<typeof runPythonScript>>;

export default function BrowserPythonRun({ path, paths, source, loading, onCreated }: {
  path: string;
  paths: string[];
  source: string;
  loading: boolean;
  onCreated: (file: ProjectFile) => void;
}) {
  const navigate = useNavigate();
  const active = useRef<AbortController>();
  const [busy, setBusy] = useState<"example" | "script">();
  const [state, setState] = useState<{ path: string; report: ScriptReport }>();
  const report = state?.path === path ? state.report : undefined;
  useEffect(() => () => active.current?.abort(), [path]);

  async function openExample() {
    setState(undefined);
    setBusy("example");
    try {
      let file: ProjectFile;
      try {
        file = await rpc<ProjectFile>("create_file", { path: examplePath, text: example });
      } catch (error) {
        if (!(error instanceof PulseRpcError) || error.code !== "conflict") throw error;
        file = await rpc<ProjectFile>("read_file", { path: examplePath });
      }
      onCreated(file);
    } catch (error) {
      setState({ path, report: { output: "", runs: [], error: describeError(error) } });
    } finally {
      setBusy(undefined);
    }
  }

  async function run() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setState(undefined);
    setBusy("script");
    try {
      const report = await runPythonScript(source, path, controller.signal);
      if (!controller.signal.aborted) setState({ path, report });
    } catch (error) {
      if (!controller.signal.aborted) setState({ path, report: { output: "", runs: [], error: describeError(error) } });
    } finally {
      active.current = undefined;
      setBusy(undefined);
    }
  }

  return <>
    {paths.includes("routines/chevron.mlir") && <button type="button" className={button}
      disabled={loading || !!busy} onClick={() => void openExample()}>Python script example</button>}
    {/\.py$/i.test(path) && <button type="button" className={button} disabled={loading || !source.trim() || !!busy}
      title="Run this editor draft as Python" onClick={() => void run()}>Run Python script</button>}
    {busy === "script" && <>
      <span role="status" className="text-xs text-[var(--muted)]">Running Python script…</span>
      <button type="button" className={button} onClick={() => active.current?.abort()}>Cancel Python script</button>
    </>}
    {report && <section className="w-full" aria-label="Python script results">
      {report.output && <pre className="max-h-40 overflow-auto text-xs">{report.output}</pre>}
      {report.error && <pre role="alert" className="max-h-40 overflow-auto whitespace-pre-wrap text-xs text-[var(--danger)]">{report.error}</pre>}
      {report.runs.map(run => <button key={run.id} type="button" className={button}
        onClick={() => navigate(`/run?${new URLSearchParams({ run: run.id, point: String(run.point) })}#recorded-run`)}>
        {run.action === "compile" ? "Inspect Python compile" : "Inspect Python simulation"}
      </button>)}
    </section>}
  </>;
}
