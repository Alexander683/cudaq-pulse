export interface EngineRequest {
  action: "compile" | "run";
  source: string;
  entry: string;
  target?: string;
  shots?: number;
  options: Record<string, unknown>;
  points: Array<Record<string, unknown>>;
}

export interface EnginePoint {
  point?: Record<string, unknown>;
  metrics?: Record<string, unknown>;
  schedule?: Record<string, unknown>;
  artifacts?: Record<string, string>;
}

interface EngineResponse extends EnginePoint {
  ok: boolean;
  error?: string | { message?: string };
  message?: string;
  results?: EnginePoint[];
}

export function runEngine(request: EngineRequest, signal: AbortSignal, progress?: (completed: number) => void): Promise<EnginePoint[]> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const worker = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    function close() {
      signal.removeEventListener("abort", abort);
      worker.terminate();
    }
    function abort() { close(); reject(signal.reason); }
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<EngineResponse | { progress: number }>) => {
      if (data && "progress" in data) { progress?.(data.progress); return; }
      close();
      if (!data?.ok) {
        const reason = typeof data?.error === "string" ? data.error : data?.error?.message;
        reject(new Error(reason || data?.message || "The Pulse WebAssembly runtime failed."));
      } else {
        resolve(data.results ?? [data]);
      }
    };
    worker.onerror = event => { close(); reject(new Error(event.message || "The Pulse WebAssembly worker could not start.")); };
    worker.postMessage({ base: new URL(import.meta.env.BASE_URL, location.href).href, request });
  });
}
