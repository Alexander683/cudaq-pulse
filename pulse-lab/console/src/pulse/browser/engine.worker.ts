interface EmscriptenModule {
  ccall: (name: string, result: "number" | null, argumentTypes: string[], args: Array<string | number>) => number;
  UTF8ToString: (address: number) => string;
}

interface EngineModule {
  default: (options: { locateFile: (filename: string) => string }) => Promise<EmscriptenModule>;
}

interface JobRequest { action: string; points: unknown[]; shots?: number; point_offset?: number }
interface JobResponse {
  ok: boolean;
  results?: Array<{ diagnostics?: Array<{ message: string }> }>;
  error?: string;
}

let engine: Promise<EmscriptenModule> | undefined;

async function openEngine(base: string) {
  const entry = new URL("engine/pulse_engine.mjs", base);
  const module = await import(/* @vite-ignore */ entry.href) as EngineModule;
  return module.default({ locateFile: filename => new URL(filename, entry).href });
}

function execute(runtime: EmscriptenModule, request: JobRequest): JobResponse {
  const address = runtime.ccall("pulse_engine_run_json", "number", ["string"], [JSON.stringify(request)]);
  if (!address) throw new Error("The Pulse runtime returned no result.");
  try {
    const response: JobResponse = JSON.parse(runtime.UTF8ToString(address));
    // The pinned engine can schedule allocated transport but its CPU simulator
    // does not evolve site occupation. Refuse to publish those populations.
    if (request.action === "run" && response.results?.some(point =>
      point.diagnostics?.some(item => item.message === "format /1 does not carry qudit moves"))) {
      return { ok: false, error: "Browser simulation cannot evolve qudit motion. Inspect scheduled MLIR in Compile or use a motion-capable host integration." };
    }
    return response;
  } finally {
    runtime.ccall("pulse_engine_free_json", null, ["number"], [address]);
  }
}

self.onmessage = async (message: MessageEvent<{ base: string; request: JobRequest }>) => {
  try {
    engine ??= openEngine(message.data.base);
    const runtime = await engine;
    const request = message.data.request;
    const batchSize = 8;
    if (request.points.length <= batchSize) {
      self.postMessage(execute(runtime, request));
      return;
    }
    const results: NonNullable<JobResponse["results"]> = [];
    for (let start = 0; start < request.points.length; start += batchSize) {
      const points = request.points.slice(start, start + batchSize);
      const part = execute(runtime, { ...request, points, point_offset: (request.point_offset ?? 0) + start });
      if (!part.ok) { self.postMessage(part); return; }
      if (part.results?.length !== points.length) throw new Error("The Pulse runtime returned an incomplete sweep.");
      results.push(...part.results);
      self.postMessage({ progress: results.length });
    }
    self.postMessage({ ok: true, results });
  } catch (reason) {
    self.postMessage({ ok: false, error: reason instanceof Error ? reason.message : String(reason) });
  }
};
