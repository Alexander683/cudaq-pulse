import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

assert(process.argv[2], "Usage: node smoke-browser-lab.mjs <packaged lab directory>");
const root = resolve(process.argv[2]);
const release = JSON.parse(await readFile(join(root, "release.json"), "utf8"));
const { base } = release;
assert.equal(release.format, "cudaq-pulse.lab.browser/1");
assert.match(base, /^\/(?:[A-Za-z0-9_-]+\/)*$/);
for (const name of ["pulse_engine.mjs", "pulse_engine.wasm"]) {
  const contents = await readFile(join(root, "engine", name));
  assert.equal(createHash("sha256").update(contents).digest("hex"), release.engine[name], name);
}
for (const name of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES"]) {
  assert((await readFile(join(root, "licenses", "cudaq-pulse-c", name))).length > 0, name);
}

const served = new Set();
const requests = [];
const mime = new Map([
  [".html", "text/html"], [".mjs", "text/javascript"], [".js", "text/javascript"],
  [".wasm", "application/wasm"], [".css", "text/css"], [".json", "application/json"],
  [".svg", "image/svg+xml"], [".woff2", "font/woff2"],
]);
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, "http://127.0.0.1").pathname;
    requests.push({ method: request.method, path });
    if (request.method !== "GET" || !path.startsWith(base)) throw new Error("No resource");
    const file = resolve(root, decodeURIComponent(path.slice(base.length)) || "index.html");
    if (!file.startsWith(root + sep)) throw new Error("No resource");
    const content = await readFile(file);
    served.add(path);
    response.writeHead(200, { "Content-Type": mime.get(extname(file)) ?? "application/octet-stream" }).end(content);
  } catch {
    response.writeHead(404).end();
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = `http://127.0.0.1:${server.address().port}${base}#/run?recipe=experiments%2Fbrowser-chevron.lab.json`;

const profile = await mkdtemp(join(tmpdir(), "pulse-pages-chrome-"));
const chromePath = process.env.CHROME_BIN ?? (process.platform === "darwin"
  ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
const chrome = spawn(chromePath, [
  "--headless", "--disable-background-networking", "--disable-dev-shm-usage", "--disable-gpu",
  "--no-first-run", "--no-default-browser-check", "--remote-debugging-pipe",
  ...(process.platform === "linux" && process.env.CI ? ["--no-sandbox"] : []),
  `--user-data-dir=${profile}`, "about:blank",
], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });

const pending = new Map();
const exceptions = [];
let failure;
let stderr = "";
let fragments = "";
let sequence = 0;
chrome.stderr.setEncoding("utf8").on("data", data => { stderr = (stderr + data).slice(-3000); });
chrome.on("error", error => {
  failure = error;
  for (const handler of pending.values()) handler({ error });
});
chrome.stdio[4].setEncoding("utf8").on("data", data => {
  fragments += data;
  const messages = fragments.split("\0");
  fragments = messages.pop();
  for (const line of messages) {
    const message = JSON.parse(line);
    if (message.method === "Runtime.exceptionThrown") {
      exceptions.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    }
    pending.get(message.id)?.(message);
  }
});

function cdp(method, params = {}, sessionId) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    if (failure) return reject(failure);
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`${method} timed out`));
    }, 10_000);
    pending.set(id, message => {
      clearTimeout(timer);
      pending.delete(id);
      if (message.error) reject(new Error(`${method}: ${message.error.message}`));
      else resolve(message.result);
    });
    chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  });
}

async function until(callback, label, timeout = 18_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await callback();
    if (value) return value;
    await delay(80);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const recentJob = (recipe, workspace = "", index = 0) => `new Promise((resolve, reject) => {
  const request = indexedDB.open("cudaq-pulse-lab", 1);
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const db = request.result;
    const prefix = location.pathname + ${JSON.stringify("\0" + (workspace ? workspace + "\0" : "") + "job/")};
    const jobs = db.transaction("documents").objectStore("documents").getAll(IDBKeyRange.bound(prefix, prefix + "\\uffff"));
    jobs.onerror = () => { db.close(); reject(jobs.error); };
    jobs.onsuccess = () => {
      db.close();
      const job = jobs.result.find(item => item.status.recipe_path === ${JSON.stringify(recipe)});
      const midpoint = job?.results[${index}];
      resolve(job && { status: job.status, points: job.results.length,
        midpoint: midpoint && { point: midpoint.point, population: midpoint.metrics.population,
          duration_ns: midpoint.schedule.duration_ns, pulse_mlir: midpoint.artifacts.scheduled_mlir,
          metrics: midpoint.metrics, branch_count: midpoint.branch_count,
          records: midpoint.artifacts.shot_records && JSON.parse(midpoint.artifacts.shot_records).records.length },
        realizedDurations: job.results.map(row => row.metrics?.simulated_duration_ns) });
    };
  };
})`;

try {
  const { targetId } = await cdp("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params) => cdp(method, params, sessionId);
  const evaluate = async expression => {
    const { result, exceptionDetails } = await page("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  await page("Runtime.enable");
  await page("Page.enable");
  await page("Emulation.setDeviceMetricsOverride", { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  await page("Page.navigate", { url });
  await until(() => evaluate(`Boolean(document.body.textContent.includes("Browser CPU") && document.body.textContent.includes("Rabi chevron"))`),
    "the Browser CPU chevron recipe");

  const startRun = () => until(() => evaluate(`(() => {
    const button = [...document.querySelectorAll("button")].find(el => el.textContent.trim() === "Run experiment" && !el.disabled && el.getClientRects().length);
    if (!button) return false;
    button.click();
    return true;
  })()`), "the Run experiment button");

  const waitRun = (query, label) => until(async () => {
    const latest = await evaluate(query);
    if (latest?.status.status === "failed") throw new Error(latest.status.error);
    return latest?.status.status === "succeeded" && latest;
  }, label, 65_000);

  const chevron = recentJob("experiments/browser-chevron.lab.json", "", 76);
  await startRun();
  const job = await waitRun(chevron, "the WebAssembly sweep");
  assert.equal(job.points, 153);
  assert.deepEqual(job.midpoint.point, { amplitude: 0.16, detuning_hz: 0 });
  assert.equal(job.midpoint.duration_ns, 32);
  assert(Math.abs(job.midpoint.population - 0.9728894835546423) < 1e-8, "chevron midpoint disagrees with the native reference");
  assert.match(job.midpoint.pulse_mlir, /schedule_state<timed>/);

  await page("Page.reload");
  await until(async () => (await evaluate(chevron))?.status?.id === job.status.id, "persisted run after reload");

  const cat = new URL(url);
  cat.searchParams.set("workspace", "cat-qubits");
  cat.hash = "/run?recipe=experiments%2Fstorage-checkpoints.lab.json";
  await page("Page.navigate", { url: cat.href });
  await until(() => evaluate(`document.querySelector("#run select")?.value.endsWith("storage-checkpoints.lab.json")`),
    "the storage oscillator checkpoints");
  await startRun();
  const checkpoints = await waitRun(recentJob("experiments/storage-checkpoints.lab.json", "cat-qubits"), "WebAssembly Number and Parity");
  assert.equal(checkpoints.points, 1);
  const { metrics } = checkpoints.midpoint;
  for (const [name, value] of Object.entries({ vacuum_number: 0, vacuum_parity: 1,
    driven_number: 0.0625, driven_parity: Math.exp(-0.125), restored_number: 0, restored_parity: 1 })) {
    assert(Math.abs(metrics[name] - value) < 1e-8, `${name} (${metrics[name]}) disagrees with the oscillator reference (${value})`);
  }

  async function runTransmon(recipe, label) {
    const route = new URL(url);
    const path = `experiments/${recipe}.lab.json`;
    route.hash = "/run?" + new URLSearchParams({ recipe: path });
    await page("Page.navigate", { url: route.href });
    await until(() => evaluate(`document.querySelector("#run select")?.value === ${JSON.stringify(path)}`), label);
    await startRun();
    return waitRun(recentJob(path), label);
  }

  const feedback = await runTransmon("browser-classical-reset", "seeded classical feedback");
  assert.equal(feedback.midpoint.branch_count, 9);
  assert.equal(feedback.midpoint.records, 64);
  assert(Math.abs(feedback.midpoint.population - 0.01386674928327) < 1e-8);
  const visualReset = await runTransmon("browser-visual-reset", "calibrated visual reset");
  assert.equal(visualReset.midpoint.duration_ns, 680);
  assert.equal(visualReset.midpoint.branch_count, 9);
  assert.equal(visualReset.midpoint.records, 64);
  assert(Math.abs(visualReset.midpoint.population - 0.998702086616831) < 1e-10);
  const wait = await runTransmon("browser-classical-wait", "allocated MLIR adaptive delay sweep");
  assert.equal(wait.points, 2);
  assert.deepEqual(wait.realizedDurations, [206.5, 218.5]);
  const visualWait = await runTransmon("browser-visual-wait", "visual adaptive delay sweep");
  assert.deepEqual(visualWait.realizedDurations, wait.realizedDurations);

  const workspaceModule = (await readdir(join(root, "assets"))).find(name => /^workspace-.*\.js$/.test(name));
  assert(workspaceModule, "Missing browser workspace module");
  const motionSource = `module attributes {pulse.moves, pulse.control_system = #pulse.control_system<clock_period_fs = 1000000>, pulse.qudit_count = 1 : i64} {
    func.func @main() {
      %q = pulse.qudit_alloc {qudit = 0 : i64} : !pulse.qudit
      %line = pulse.get_move_line {line = 0 : i64} : !pulse.move_line
      %ticks = arith.constant 40000 : i64
      %time = pulse.duration_from_int %ticks : (i64) -> !pulse.duration
      %moved = pulse.move %line, %time, %q {from_sites = array<i64: 0>, to_sites = array<i64: 4>} : (!pulse.move_line, !pulse.duration, !pulse.qudit) -> !pulse.move_line
      return
    }
  }`;
  const motionRecipe = {
    name: "Browser transport boundary", target: "transport", axes: [],
    routine: { kind: "mlir", source: "routines/transport-proof.mlir", entry: "main",
      options: { place_qudits: false, clock_ghz: 1, carriers: [0], modes: [0], level_counts: [2], dt_ns: 1 } },
  };
  const motionPath = "experiments/transport-proof.lab.json";
  await evaluate(`(async () => {
    const { browserRpc } = await import(${JSON.stringify(base + "assets/" + workspaceModule)});
    await browserRpc("create_file", {path: ${JSON.stringify(motionRecipe.routine.source)}, text: ${JSON.stringify(motionSource)}});
    const recipe = await browserRpc("create_recipe", {path: ${JSON.stringify(motionPath)}, recipe: ${JSON.stringify(motionRecipe)}});
    await browserRpc("submit", {path: recipe.path, revision: recipe.revision, action: "run"});
  })()`);
  const motion = await until(async () => {
    const job = await evaluate(recentJob(motionPath));
    return job && job.status.status !== "running" && job;
  }, "the qudit transport simulation diagnostic");
  assert.equal(motion.status.status, "failed");
  assert.match(motion.status.error, /cannot evolve qudit motion/);

  const resetRecipe = "experiments/browser-visual-reset.lab.json";
  const resetGraph = "routines/visual_active_reset.pulse.json";
  const compiler = new URL(url);
  compiler.hash = "/?" + new URLSearchParams({ recipe: resetRecipe, source: resetGraph });
  await page("Page.navigate", { url: compiler.href });
  const insideBuilder = expression => evaluate(`(() => {
    const frame = document.querySelector('iframe[title="Pulse Builder"]');
    const doc = frame?.contentDocument;
    if (!doc) return false;
    const click = label => {
      const button = [...doc.querySelectorAll("button")].find(el => el.textContent.trim() === label);
      if (!button || button.disabled) return false;
      button.click();
      return true;
    };
    return (${expression});
  })()`);
  await until(() => insideBuilder(
    `doc.querySelector(".visual-toolbar p")?.textContent.includes(${JSON.stringify(resetGraph)}) && click("Preview source")`),
    "open the calibrated graph preview");
  await until(() => insideBuilder(`Boolean(doc.querySelector(".visual-output-disclosure[open] .visual-code")?.textContent.includes("pulse.drag") &&
    doc.querySelector(".visual-toolbar")?.getBoundingClientRect().top >= 0)`), "show generated MLIR with the Builder toolbar visible");
  assert(await insideBuilder(`(doc.querySelector(".visual-output-disclosure > summary").click(), true)`));
  await until(() => insideBuilder(`Boolean(doc.querySelector(".visual-channel-strip")?.getClientRects().length)`), "return to the Builder sequence");

  const device = new URL(url);
  device.hash = "/device?" + new URLSearchParams({ recipe: resetRecipe });
  await page("Page.navigate", { url: device.href });
  await until(() => evaluate(`Boolean(document.querySelector('[aria-label="Browser device setup"]') &&
    document.querySelector("#control-composition"))`), "the calibrated graph device setup and electronics composer");
  const compose = label => evaluate(`(() => {
    const button = [...document.querySelectorAll("#control-composition button")]
      .find(item => item.textContent.trim() === ${JSON.stringify(label)} && !item.disabled);
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert(await compose("Load one-carrier feedback example"));
  assert(await compose("Save composition"));
  await until(() => evaluate(`[...document.querySelectorAll('#control-composition [role="status"]')]
    .some(item => item.textContent.includes("Saved devices/one-carrier-feedback.electronics.json"))`),
    "saved browser electronics composition");

  for (const [workspace, checks] of [["transmon-rabi", 8], ["neutral-atoms", 6], ["cat-qubits", 2]]) {
    const qec = new URL(url);
    qec.searchParams.set("workspace", workspace);
    qec.hash = "/qec";
    await page("Page.navigate", { url: qec.href });
    await until(() => evaluate(`document.querySelectorAll('table[aria-label="Simulated detector syndromes"] tbody tr').length === ${checks}`),
      `${workspace} stock stabilizer supports`);
    assert(await evaluate(`document.querySelector('#detector-examples [role="status"]').textContent.includes("2 detector events")`));
  }

  assert(served.has(base + "engine/pulse_engine.wasm"), "Chrome did not fetch the packaged WebAssembly engine");
  assert(!requests.some(({ method, path }) => method !== "GET" || path === "/api" || path.startsWith("/api/")), "The static runtime attempted a host API request");
  assert.deepEqual(exceptions, []);
  console.log(`Chrome ran ${job.points} WebAssembly sweep points at ${base}, verified calibrated graph preview, device setup, checkpoints, seeded feedback and adaptive waits, and loaded all three QEC workspaces.`);
} catch (error) {
  console.error(stderr);
  throw error;
} finally {
  if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
    const stopped = once(chrome, "exit");
    chrome.kill();
    await Promise.race([stopped, delay(3000).then(() => chrome.kill("SIGKILL"))]);
  }
  await new Promise(done => server.close(done));
  await rm(profile, { recursive: true, force: true });
}
