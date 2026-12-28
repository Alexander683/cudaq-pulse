// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PortableExperiment } from "./portable";
import adapter from "./pythonCapture.py?raw";
import { buildPackedMlir } from "./buildPackedMlir";

interface PythonRuntime {
  globals: { set: (name: string, value: string | null) => void };
  runPython: (source: string) => string | undefined;
  unpackArchive: (archive: ArrayBuffer, format: string, options: { extractDir: string }) => void;
  version: string;
}

interface PythonRecording {
  name: string;
  words: string[];
  parameters: Record<string, number>;
  device: { name: string; clock: number; carriers: { frequency: number; scale: number; readout?: number }[] };
  measurement: "readout" | "acquire" | null;
}

async function digest(text: string) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function capture(source: string, base: string, deviceText?: string): Promise<PortableExperiment> {
  const assets = new URL("engine/python/", base);
  const loader = new URL("pyodide.mjs", assets);
  const [module, archive] = await Promise.all([
    import(/* @vite-ignore */ loader.href) as Promise<{
      loadPyodide: (options: { indexURL: string }) => Promise<PythonRuntime>;
    }>,
    fetch(new URL("pulse-frontend.tar.gz", assets)),
  ]);
  if (!archive.ok) throw new Error("This browser build is missing the Python SDK frontend.");
  const python = await module.loadPyodide({ indexURL: assets.href });
  python.unpackArchive(await archive.arrayBuffer(), "gztar", { extractDir: "/sdk" });
  python.runPython('import sys; sys.path.insert(0, "/sdk")');
  python.runPython(adapter);
  python.globals.set("editor_source", source);
  python.globals.set("device_source", deviceText ?? null);
  const json = python.runPython("capture(editor_source, device_source)");
  if (!json) throw new Error("The Python frontend returned no recording.");
  const recording = JSON.parse(json) as PythonRecording | { error: string };
  if ("error" in recording) throw new Error(recording.error);
  const { clock, carriers } = recording.device;
  const mlir = await buildPackedMlir(base, {
    words: recording.words.map(word => BigInt(word)), clock, quditCount: carriers.length, slotCount: 0,
    carriers: carriers.map(({ frequency, readout }) => ({ frequency, readout: readout ?? frequency })),
    parameters: Object.keys(recording.parameters).map(name => ({ name, type: "f64" })),
  });
  const modes = carriers.map((_, index) => index);
  const frequencies = carriers.map(carrier => carrier.frequency);
  const readout = carriers.map(carrier => carrier.readout ?? carrier.frequency);
  const deviceNote = deviceText === undefined ? "" : `// Python device SHA-256 ${await digest(deviceText)}\n`;
  const version = python.runPython("sys.version.split()[0]");
  const experiment: PortableExperiment & { recipe: { version: 1 } } = {
    format: "cudaq-pulse.lab.experiment/1",
    source: `// Python source SHA-256 ${await digest(source)}\n${deviceNote}// CUDA-Q Pulse Python capture, CPython ${version} (Pyodide ${python.version}), packed schema 1.1\n${mlir}`,
    target: deviceText,
    recipe: {
      version: 1, name: `${recording.name} · Browser Python`, target: recording.device.name,
      backend: "simulator", axes: [], parameters: recording.parameters, shots: 0,
      routine: { kind: "mlir", source: "recorded-python.mlir", entry: "main", options: {
        clock_ghz: clock, schedule: "asap", carriers: modes, modes, level_counts: carriers.map(() => 2),
        drive_scale_rad_per_ns: carriers.map(carrier => carrier.scale), dt_ns: 0.025, place_qudits: false,
        qudit_frequency_hz: frequencies, drive_frequencies_hz: frequencies, readout_frequencies_hz: readout,
        ...(recording.measurement && { readout_depletion_ns: carriers.map(() => 0) }),
        ...(recording.measurement === "acquire" && { controller_export: false }),
        ...(carriers.length === 2 && { population_level: 3 }),
      } },
    },
  };
  return experiment;
}

self.onmessage = async ({ data }: MessageEvent<{ source: string; base: string; device?: string }>) => {
  try {
    self.postMessage({ result: await capture(data.source, data.base, data.device) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
