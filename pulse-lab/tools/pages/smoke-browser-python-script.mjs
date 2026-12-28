// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const results = '[aria-label="Python script results"]';
const scriptPath = "routines/browser-python-mlir.py";

export async function smokePythonScript({ url, navigate, clickButton, evaluate, until, rpc, editPythonValue }) {
  const sourceRoute = path => {
    const route = new URL(url);
    route.hash = "/?" + new URLSearchParams({ source: path });
    return route.href;
  };

  const compiler = new URL(url);
  compiler.hash = "/";
  await navigate(compiler.href);
  await clickButton("Python script example");
  const draft = await editPythonValue(scriptPath, '"GSa/', "s", "s from draft", '"');
  await clickButton("Run Python script");
  await until(async () => {
    const error = await evaluate(`document.querySelector(${JSON.stringify(results + " [role=alert]")})?.innerText`);
    if (error) throw new Error(error);
    return evaluate(`document.querySelector(${JSON.stringify(results + " pre")})?.innerText.includes("GSa/s from draft")`);
  }, "output from the unsaved Python script", 45_000);

  const mlirPath = "routines/chevron.mlir";
  const original = (await rpc("read_file", { path: mlirPath })).text;
  const revision = createHash("sha256").update(draft).digest("hex");
  const pythonRuns = (await rpc("list_runs")).filter(job => job.files?.[scriptPath]?.revision === revision);
  assert.equal(pythonRuns.length, 2, "The Python compile and sweep each retained the draft bytes");
  const compile = await rpc("get_run", { id: pythonRuns.find(run => run.action === "compile").id });
  const simulation = await rpc("get_run", { id: pythonRuns.find(run => run.action === "run").id });

  for (const job of [compile, simulation]) {
    assert.equal(job.status, "succeeded");
    const snapshot = await rpc("read_snapshot_file", { id: job.id, path: scriptPath });
    assert.equal(snapshot.text, draft);
    assert.equal(snapshot.revision, revision);
    assert.equal((await rpc("read_snapshot_file", { id: job.id, path: job.recipe.routine.source })).text, original);
  }
  assert.equal(compile.point_count, 1);
  assert.equal(simulation.point_count, 3);
  assert.equal(compile.schedule.duration_cycles, 64);
  const artifact = (job, name, index) => rpc("read_artifact", { id: job.id, name, index });
  assert.equal((await artifact(compile, "scheduled_mlir", 0)).text, (await artifact(simulation, "scheduled_mlir", 1)).text);
  const controller = JSON.parse((await artifact(compile, "controller", 0)).text);
  assert.equal(controller.format, "cudaq-pulse.controller/2");
  assert.equal(controller.sample_rate_ghz, 4);
  const density = JSON.parse((await artifact(simulation, "density_matrix", 1)).text);
  assert.equal(density.format, "cudaq-pulse.lab.density-matrix/1");
  assert.equal(density.dimension, 2);
  // The native C ABI for the pinned core gives this excited-state population at amplitude 0.115.
  assert(Math.abs(density.row_major[3][0] - 0.774648273884702) < 1e-12);
  await clickButton("Inspect Python simulation");
  await until(() => evaluate(`new URLSearchParams(location.hash.split("?")[1]?.split("#")[0]).get("run") ===
    ${JSON.stringify(simulation.id)} && Boolean(document.getElementById("recorded-run"))`), "the recorded Python simulation");

  const errorPath = "routines/browser-python-script-diagnostic.py";
  await rpc("create_file", { path: errorPath, text: 'print("Python output before failure")\nraise ValueError("Python diagnostic probe")\n' });
  await navigate(sourceRoute(errorPath));
  await until(() => evaluate(`new URLSearchParams(location.hash.split("?")[1]).get("source") === ${JSON.stringify(errorPath)} &&
    [...document.querySelectorAll("button")].some(button => button.textContent === "Run Python script" && !button.disabled)`),
  "the Python diagnostic script");
  await clickButton("Run Python script");
  await until(() => evaluate(`(() => {
    const result = document.querySelector(${JSON.stringify(results)});
    const alert = result?.querySelector('[role="alert"]');
    return result?.querySelector("pre")?.innerText.includes("Python output before failure") &&
      alert?.innerText.includes("Python diagnostic probe") && alert?.innerText.includes(${JSON.stringify(errorPath)});
  })()`), "Python stdout and a source-path traceback");

  const loopPath = "routines/browser-python-script-cancel.py";
  await rpc("create_file", { path: loopPath, text: "while True:\n    pass\n" });
  await navigate(sourceRoute(loopPath));
  await until(() => evaluate(`new URLSearchParams(location.hash.split("?")[1]).get("source") === ${JSON.stringify(loopPath)} &&
    [...document.querySelectorAll("button")].some(button => button.textContent === "Run Python script" && !button.disabled)`),
  "the Python cancellation script");
  await clickButton("Run Python script");
  await clickButton("Cancel Python script");
  await until(() => evaluate(`[...document.querySelectorAll("button")].some(button =>
    button.textContent === "Run Python script" && !button.disabled)`), "the Python worker to terminate");
  console.log("Chrome ran a Python draft against workspace MLIR, verified both captured sources and real compiler artifacts, and checked tracebacks and cancellation.");
}
