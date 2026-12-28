// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PulseRpcError, rpc } from "../../pulse/rpc";
import { captureBrowserPython } from "../../pulse/browser/pythonCapture";
import type { BrowserDeviceProfile } from "../../pulse/browser/workspace";
import pairExampleSource from "../../pulse/browser/examples/independent-pair.py?raw";
import pairDeviceSource from "../../pulse/browser/examples/independent-pair-system.json?raw";
import readoutExampleSource from "../../pulse/browser/examples/terminal-readout.py?raw";
import probeExampleSource from "../../pulse/browser/examples/terminal-probe.py?raw";
import readoutDeviceSource from "../../pulse/browser/examples/terminal-readout-system.json?raw";
import { describeError, type ProjectFile } from "./pulseCompiler";

const examplePath = "routines/browser-python-drive.py";
const pairExamplePath = "routines/browser-python-independent-pair.py";
const pairDevicePath = "devices/browser-python-independent-pair.json";
const readoutExamplePath = "routines/browser-python-readout.py";
const probeExamplePath = "routines/browser-python-probe.py";
const readoutDevicePath = "devices/browser-python-readout.json";
const exampleDevices: Record<string, string> = {
  [pairExamplePath]: pairDevicePath,
  [readoutExamplePath]: readoutDevicePath,
  [probeExamplePath]: readoutDevicePath,
};
const exampleSource = `# SPDX-License-Identifier: Apache-2.0
import cudaq_pulse as pulse


@pulse.kernel(schedule="asap")
def repeated_drive(q: pulse.Qudit, amplitude: float = 0.125):
    port = get_drive_line(q)
    for _ in range(3):
        drive(port, square(8, amplitude))
        wait(port, 4)
`;
const button = "rounded-md border border-[var(--border)] px-3 py-1.5 text-xs hover:border-[var(--accent)] disabled:opacity-50";

async function stageFile(path: string, text: string) {
  try {
    return await rpc<ProjectFile>("read_file", { path });
  } catch (reason) {
    if (!(reason instanceof PulseRpcError) || reason.code !== "not_found") throw reason;
  }
  try {
    return await rpc<ProjectFile>("create_file", { path, text });
  } catch (reason) {
    if (!(reason instanceof PulseRpcError) || reason.code !== "conflict") throw reason;
    return rpc<ProjectFile>("read_file", { path });
  }
}

export default function BrowserPythonCompile({ path, paths, source, loading, onOpen, onCreated }: {
  path: string;
  paths: string[];
  source: string;
  loading: boolean;
  onOpen: (path: string) => void;
  onCreated: (file: ProjectFile) => void;
}) {
  const navigate = useNavigate();
  const active = useRef<AbortController>();
  const [phase, setPhase] = useState<"example" | "capture" | "save">();
  const [error, setError] = useState("");
  const [recipe, setRecipe] = useState("");
  const [profiles, setProfiles] = useState<BrowserDeviceProfile[]>([]);
  const [deviceBySource, setDeviceBySource] = useState<Record<string, string>>({});
  const pythonSource = /\.py$/i.test(path);
  const devicePath = deviceBySource[path] ?? exampleDevices[path] ?? "";
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!pythonSource) return;
    let current = true;
    rpc<BrowserDeviceProfile[]>("browser_device_profiles").then(result => {
      if (current) setProfiles(result.filter(profile => profile.format === "cudaq-pulse.system/1" &&
        profile.carriers.length >= 1 && profile.carriers.length <= 2));
    }).catch(reason => { if (current) setError(describeError(reason)); });
    return () => { current = false; };
  }, [paths, pythonSource]);

  async function openExample(kind: "drive" | "pair" | "measure") {
    setError("");
    setRecipe("");
    if (kind === "drive" && paths.includes(examplePath)) { onOpen(examplePath); return; }
    setPhase("example");
    try {
      let file: ProjectFile;
      if (kind === "pair") {
        await stageFile(pairDevicePath, pairDeviceSource);
        setDeviceBySource(previous => ({ ...previous, [pairExamplePath]: pairDevicePath }));
        file = await stageFile(pairExamplePath, pairExampleSource);
      } else if (kind === "measure") {
        await stageFile(readoutDevicePath, readoutDeviceSource);
        await stageFile(probeExamplePath, probeExampleSource);
        setDeviceBySource(previous => ({ ...previous, [readoutExamplePath]: readoutDevicePath, [probeExamplePath]: readoutDevicePath }));
        file = await stageFile(readoutExamplePath, readoutExampleSource);
      } else {
        file = await stageFile(examplePath, exampleSource);
      }
      onCreated(file);
    } catch (reason) { setError(describeError(reason)); }
    finally { setPhase(undefined); }
  }

  async function compile() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setRecipe("");
    setPhase("capture");
    try {
      const device = devicePath ? await rpc<ProjectFile>("read_file", { path: devicePath }) : undefined;
      controller.signal.throwIfAborted();
      const document = await captureBrowserPython(source, controller.signal, device?.text);
      controller.signal.throwIfAborted();
      setPhase("save");
      const result = await rpc<{ path: string }>("import_browser_experiment", { payload: JSON.stringify(document) });
      if (!controller.signal.aborted) setRecipe(result.path);
    } catch (reason) {
      if (!controller.signal.aborted) setError(describeError(reason));
    } finally {
      active.current = undefined;
      setPhase(undefined);
    }
  }

  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" className={button} disabled={loading || !!phase} onClick={() => void openExample("drive")}>Python example</button>
    {pythonSource && <>
      <button type="button" className={button} disabled={loading || !!phase} onClick={() => void openExample("pair")}>Two-carrier example</button>
      <button type="button" className={button} disabled={loading || !!phase} onClick={() => void openExample("measure")}>Measurement example</button>
      <select aria-label="Python device profile" className="max-w-[14rem] rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-xs"
        value={devicePath} disabled={loading || !!phase} onChange={event => {
          const next = event.target.value;
          setDeviceBySource(previous => ({ ...previous, [path]: next }));
          setRecipe("");
          setError("");
        }}>
        <option value="">Built-in single carrier</option>
        {devicePath && !profiles.some(profile => profile.path === devicePath) && <option value={devicePath}>{devicePath}</option>}
        {profiles.map(profile => <option key={profile.path} value={profile.path} title={profile.path}>{profile.name ?? profile.path}</option>)}
      </select>
      <button type="button" className={button} disabled={loading || !source.trim() || !!phase}
        title="Capture this editor draft with the browser Python runtime" onClick={() => void compile()}>Compile Python</button>
    </>}
    {phase && <span role="status" className="text-xs text-[var(--muted)]">
      {phase === "capture" ? "Compiling Python draft…" : phase === "save" ? "Saving the Pulse MLIR experiment…" : "Opening Python example…"}
    </span>}
    {phase === "capture" && <button type="button" className={button} onClick={() => active.current?.abort()}>Cancel Python capture</button>}
    {error && <p role="alert" className="max-w-[32rem] text-xs text-[var(--danger)]">{error}</p>}
    {recipe && <button type="button" className={button} onClick={() => navigate(`/run?${new URLSearchParams({ recipe })}`)}>
      Open Python experiment
    </button>}
  </div>;
}
