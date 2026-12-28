// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import type { PortableExperiment } from "./portable";

export function captureBrowserPython(source: string, signal: AbortSignal, device?: string): Promise<PortableExperiment> {
  const encoder = new TextEncoder();
  const size = encoder.encode(source).byteLength;
  if (!size || size > 16 * 1024) return Promise.reject(new Error("Choose a Python kernel under 16 KiB."));
  if (device !== undefined && encoder.encode(device).byteLength > 16 * 1024) {
    return Promise.reject(new Error("Choose a Python device profile under 16 KiB."));
  }
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./pythonCapture.worker.ts", import.meta.url), { type: "module" });
    const timer = setTimeout(() => {
      close();
      reject(new Error("The browser Python capture did not finish within 45 seconds."));
    }, 45_000);
    function close() {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      worker.terminate();
    }
    function abort() { close(); reject(signal.reason); }
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<{ result: PortableExperiment } | { error: string }>) => {
      close();
      if ("error" in data) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = event => { close(); reject(new Error(event.message || "Could not start browser Python.")); };
    worker.postMessage({ source, device, base: new URL(import.meta.env.BASE_URL, location.href).href });
  });
}
