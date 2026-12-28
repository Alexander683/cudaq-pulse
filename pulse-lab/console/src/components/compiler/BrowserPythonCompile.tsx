// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PulseRpcError, rpc } from "../../pulse/rpc";
import { captureBrowserPython, MAX_BROWSER_PYTHON_CARRIERS } from "../../pulse/browser/pythonCapture";
import { pythonStarters } from "../../pulse/browser/pythonStarters";
import type { BrowserDeviceProfile } from "../../pulse/browser/workspace";
import waveformExampleSource from "../../pulse/browser/examples/waveform-suite.py?raw";
import fluxExampleSource from "../../pulse/browser/examples/flux-pair.py?raw";
import fluxDeviceSource from "../../pulse/browser/examples/flux-pair-system.json?raw";
import pairExampleSource from "../../pulse/browser/examples/independent-pair.py?raw";
import pairDeviceSource from "../../pulse/browser/examples/independent-pair-system.json?raw";
import synchronizedPairSource from "../../pulse/browser/examples/synchronized-pair.py?raw";
import readoutExampleSource from "../../pulse/browser/examples/terminal-readout.py?raw";
import probeExampleSource from "../../pulse/browser/examples/terminal-probe.py?raw";
import readoutDeviceSource from "../../pulse/browser/examples/terminal-readout-system.json?raw";
import twoArmExampleSource from "../../pulse/browser/examples/two-arm-feedback.py?raw";
import jointReadoutExampleSource from "../../pulse/browser/examples/joint-readout-feedback.py?raw";
import jointReadoutDeviceSource from "../../pulse/browser/examples/joint-readout-system.json?raw";
import resetExampleSource from "../../pulse/browser/examples/active-reset.py?raw";
import replyExampleSource from "../../pulse/browser/examples/inverted-readout-reply.py?raw";
import retainedResetSource from "../../pulse/browser/examples/retained-readout-reset.py?raw";
import retainedProbeSource from "../../pulse/browser/examples/retained-probe-reset.py?raw";
import { describeError, type ProjectFile } from "./pulseCompiler";
import BrowserPythonRun from "./BrowserPythonRun";

const examplePath = "routines/browser-python-drive.py";
const waveformExamplePath = "routines/browser-python-waveform-suite.py";
const fluxExamplePath = "routines/browser-python-flux-pair.py";
const fluxDevicePath = "devices/browser-python-flux-pair.json";
const pairExamplePath = "routines/browser-python-independent-pair.py";
const synchronizedPairPath = "routines/browser-python-synchronized-pair.py";
const pairDevicePath = "devices/browser-python-independent-pair.json";
const readoutExamplePath = "routines/browser-python-readout.py";
const probeExamplePath = "routines/browser-python-probe.py";
const twoArmExamplePath = "routines/browser-python-two-arm-feedback.py";
const jointReadoutExamplePath = "routines/browser-python-joint-readout-feedback.py";
const jointReadoutDevicePath = "devices/browser-python-joint-readout.json";
const resetExamplePath = "routines/browser-python-active-reset.py";
const replyExamplePath = "routines/browser-python-inverted-reply.py";
const retainedResetPath = "routines/browser-python-retained-reset.py";
const retainedProbePath = "routines/browser-python-retained-probe.py";
const readoutDevicePath = "devices/browser-python-readout.json";
const exampleDevices: Record<string, string> = {
  [pairExamplePath]: pairDevicePath,
  [synchronizedPairPath]: pairDevicePath,
  [fluxExamplePath]: fluxDevicePath,
  [readoutExamplePath]: readoutDevicePath,
  [probeExamplePath]: readoutDevicePath,
  [resetExamplePath]: readoutDevicePath,
  [twoArmExamplePath]: readoutDevicePath,
  [jointReadoutExamplePath]: jointReadoutDevicePath,
  [replyExamplePath]: readoutDevicePath,
  [retainedResetPath]: readoutDevicePath,
  [retainedProbePath]: readoutDevicePath,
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
  const [bindingsBySource, setBindingsBySource] = useState<Record<string, string>>({});
  const pythonSource = /\.py$/i.test(path);
  const starter = pythonStarters.get(path);
  const defaultDevice = starter && paths.includes(starter.device) ? starter.device : exampleDevices[path];
  const devicePath = deviceBySource[path] ?? defaultDevice ?? "";
  const bindingsText = bindingsBySource[path] ?? "";
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!pythonSource) return;
    let current = true;
    rpc<BrowserDeviceProfile[]>("browser_device_profiles").then(result => {
      if (current) setProfiles(result.filter(profile => profile.format === "cudaq-pulse.system/1" &&
        profile.carriers.length >= 1 && profile.carriers.length <= MAX_BROWSER_PYTHON_CARRIERS));
    }).catch(reason => { if (current) setError(describeError(reason)); });
    return () => { current = false; };
  }, [paths, pythonSource]);

  async function openExample(kind: "drive" | "pair" | "measure" | "flux" | "waveform") {
    setError("");
    setRecipe("");
    if (kind === "drive" && paths.includes(examplePath)) { onOpen(examplePath); return; }
    setPhase("example");
    try {
      let file: ProjectFile;
      if (kind === "waveform") {
        file = await stageFile(waveformExamplePath, waveformExampleSource);
      } else if (kind === "flux") {
        await stageFile(fluxDevicePath, fluxDeviceSource);
        file = await stageFile(fluxExamplePath, fluxExampleSource);
      } else if (kind === "pair") {
        await stageFile(pairDevicePath, pairDeviceSource);
        await stageFile(synchronizedPairPath, synchronizedPairSource);
        setDeviceBySource(previous => ({ ...previous, [pairExamplePath]: pairDevicePath }));
        file = await stageFile(pairExamplePath, pairExampleSource);
      } else if (kind === "measure") {
        await stageFile(readoutDevicePath, readoutDeviceSource);
        await stageFile(probeExamplePath, probeExampleSource);
        await stageFile(resetExamplePath, resetExampleSource);
        await stageFile(twoArmExamplePath, twoArmExampleSource);
        await stageFile(jointReadoutDevicePath, jointReadoutDeviceSource);
        await stageFile(jointReadoutExamplePath, jointReadoutExampleSource);
        await stageFile(replyExamplePath, replyExampleSource);
        await stageFile(retainedResetPath, retainedResetSource);
        await stageFile(retainedProbePath, retainedProbeSource);
        setDeviceBySource(previous => ({ ...previous, [readoutExamplePath]: readoutDevicePath,
          [probeExamplePath]: readoutDevicePath, [resetExamplePath]: readoutDevicePath, [replyExamplePath]: readoutDevicePath,
          [retainedResetPath]: readoutDevicePath, [retainedProbePath]: readoutDevicePath }));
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
      const preset = starter?.device === devicePath ? starter : undefined;
      const overrides: unknown = bindingsText.trim() ? JSON.parse(bindingsText) : {};
      if (!overrides || typeof overrides !== "object" || Array.isArray(overrides) ||
          !Object.values(overrides).every(value => typeof value === "number" && Number.isFinite(value))) {
        throw new Error("Python parameter bindings use JSON names and finite numbers.");
      }
      const bindings = { ...preset?.bindings, ...overrides };
      const [device, inventory] = await Promise.all([
        devicePath ? rpc<ProjectFile>("read_file", { path: devicePath }) : undefined,
        preset?.inventory ? rpc<ProjectFile>("read_file", { path: preset.inventory }) : undefined,
      ]);
      controller.signal.throwIfAborted();
      const { experiment, sources } = await captureBrowserPython({
        source, path, device: device?.text, inventory: inventory?.text, bindings,
        recipe: preset && {
          target: preset.target, projection: preset.projection, metricLevel: preset.metricLevel, dt: preset.dt,
          axes: preset.axes.filter(axis => !Object.prototype.hasOwnProperty.call(overrides, axis.name)),
        },
      }, controller.signal);
      controller.signal.throwIfAborted();
      setPhase("save");
      const result = await rpc<{ path: string }>("import_browser_experiment", {
        payload: JSON.stringify(experiment),
        captured_sources: [...sources, ...[device, inventory].flatMap(input => input ? [{ path: input.path, text: input.text }] : [])],
      });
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
      <button type="button" className={button} disabled={loading || !!phase} onClick={() => void openExample("waveform")}>Waveform example</button>
      <button type="button" className={button} disabled={loading || !!phase} onClick={() => void openExample("flux")}>Flux tuning example</button>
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
      <details className="text-xs">
        <summary className="cursor-pointer">Python parameter bindings</summary>
        <label className="mt-1 grid gap-1">Fixed values (JSON)
          <input className="min-w-0 rounded border border-[var(--border)] bg-[var(--bg)] p-1.5 font-mono"
            value={bindingsText} placeholder={'{"amplitude": 0.15}'} disabled={loading || !!phase}
            onChange={event => {
              const value = event.currentTarget.value;
              setBindingsBySource(previous => ({ ...previous, [path]: value }));
              setRecipe("");
              setError("");
            }} />
        </label>
      </details>
      <button type="button" className={button} disabled={loading || !source.trim() || !!phase}
        title="Capture this editor draft with the browser Python runtime" onClick={() => void compile()}>Compile Python</button>
    </>}
    <BrowserPythonRun path={path} paths={paths} source={source} loading={loading || !!phase} onCreated={onCreated} />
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
