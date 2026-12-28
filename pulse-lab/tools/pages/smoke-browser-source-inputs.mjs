// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const digest = text => createHash("sha256").update(text).digest("hex");

export async function smokeSourceInputs({ url, navigate, rpc, evaluate, until, page, clickButton }) {
  const workspace = new URL(url);
  workspace.searchParams.set("workspace", "transmon-rabi");
  workspace.hash = "/run?recipe=experiments/browser-rabi.lab.json";
  await navigate(workspace.href);
  await until(() => evaluate('location.search === "?workspace=transmon-rabi" && Boolean(document.querySelector("#run"))'),
    "the source-input test workspace");

  const saved = await rpc("read_recipe", { path: "experiments/browser-rabi.lab.json" });
  const source = await rpc("read_file", { path: saved.recipe.routine.source });
  const target = await rpc("read_file", { path: saved.recipe.routine.options.target_profile });
  const inputs = [
    { path: "routines/captured-rabi.py", text: "CAPTURED_GAIN = 0.125\n" },
    { path: "calibration/captured-rabi.py", text: "CALIBRATION_OFFSET = 0.03125\n" },
    { path: target.path, text: target.text },
  ];
  const payload = JSON.stringify({ format: "cudaq-pulse.lab.experiment/1", recipe: { ...saved.recipe, name: "Rabi with source inputs" },
    source: source.text, target: target.text });
  await assert.rejects(rpc("import_browser_experiment", { payload, captured_sources: [inputs[0], inputs[0]] }), /Duplicate captured source/);
  await assert.rejects(rpc("import_browser_experiment", { payload, captured_sources: [{ path: "../outside.py", text: "x" }] }), /project-relative/);

  const working = await rpc("create_file", inputs[0]);
  const { path } = await rpc("import_browser_experiment", { payload, captured_sources: inputs });
  assert.equal((await rpc("import_browser_experiment", { payload, captured_sources: inputs })).path, path);
  const distinct = await rpc("import_browser_experiment", { payload, captured_sources: [{ ...inputs[0], text: "CAPTURED_GAIN = 0.25\n" }] });
  assert.notEqual(distinct.path, path);
  assert(!(await rpc("list_files")).some(file => file.path === inputs[1].path));
  const portable = await rpc("export_browser_experiment", { path });
  assert.equal(portable.source, source.text);
  assert(!JSON.stringify(portable).includes("CAPTURED_GAIN"));

  const { id } = await rpc("submit", { path, action: "run" });
  async function completed(id) {
    return until(async () => {
      const run = await rpc("get_run", { id });
      if (run.status === "failed") throw new Error(run.error);
      return run.status === "succeeded" && run;
    }, "recorded source-input simulation", 35_000);
  }
  const run = await completed(id);
  const expected = inputs.map(({ path, text }) => ({ path, revision: digest(text), size: Buffer.byteLength(text) }));
  assert.deepEqual(run.source_inputs, expected);
  for (const input of inputs) {
    const captured = await rpc("read_snapshot_file", { id, path: input.path, source_input: true });
    assert.equal(captured.text, input.text);
    assert.equal(captured.revision, digest(input.text));
  }

  const updated = { ...inputs[0], text: "CAPTURED_GAIN = 0.5\n" };
  await rpc("write_file", { ...updated, revision: working.revision });
  const replacement = await rpc("reproduce_run", { id, input_revision: run.input_revision });
  const replay = await completed(replacement.id);
  assert.deepEqual(replay.source_inputs, expected);
  assert.deepEqual(replay.results[0].metrics, run.results[0].metrics);

  const imported = await rpc("read_recipe", { path });
  const mlir = await rpc("read_file", { path: imported.recipe.routine.source });
  const draft = await rpc("compile_source", { path, source: mlir.path, source_revision: mlir.revision,
    text: mlir.text + "\n// Edited generated Pulse MLIR\n" });
  const compiled = await completed(draft.id);
  assert.equal(compiled.source_inputs, undefined, "Edited MLIR must not acquire the original authoring files as active inputs");
  const changedMlir = mlir.text + "\n// Saved change to generated Pulse MLIR\n";
  await rpc("write_file", { path: mlir.path, revision: mlir.revision, text: changedMlir });
  const recaptured = await rpc("import_browser_experiment", { payload, captured_sources: inputs });
  assert.notEqual(recaptured.path, path);
  const fresh = await rpc("read_recipe", { path: recaptured.path });
  assert.equal((await rpc("read_file", { path: fresh.recipe.routine.source })).text, mlir.text);
  assert.equal((await rpc("read_file", { path: mlir.path })).text, changedMlir);

  workspace.hash = "/run?" + new URLSearchParams({ run: id, recipe: path, point: "0" }) + "#program";
  await navigate(workspace.href);
  const capture = 'details:has(ul[aria-label="Captured source inputs"])';
  await until(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(capture)}))`), "captured source input list");
  await evaluate(`document.querySelector(${JSON.stringify(capture)}).open = true`);
  await evaluate(`document.querySelector(${JSON.stringify(capture + " a")}).click()`);
  const editorShows = value => evaluate(`(() => {
    const editor = document.querySelector(".pulse-compiler-source");
    return editor?.textContent.replace(/\\s/g, "").includes(${JSON.stringify(value)});
  })()`);
  await until(() => editorShows("CAPTURED_GAIN=0.125"), "read-only captured source in Compiler Explorer");
  assert(await evaluate(`location.hash.includes("source_input=1") &&
    document.querySelector(".pulse-compiler-source").textContent.includes("Working file")`));
  const capturedUrl = await evaluate("location.href");
  await page("Page.reload");
  await until(() => editorShows("CAPTURED_GAIN=0.125"), "captured source after browser reload");
  await clickButton("Working file");
  await until(() => editorShows("CAPTURED_GAIN=0.5"), "working source after browsing its captured revision");
  await navigate(capturedUrl);
  await until(() => editorShows("CAPTURED_GAIN=0.125"), "the captured source available for reuse");
  await clickButton("Use captured text as draft");
  await until(async () => await editorShows("CAPTURED_GAIN=0.125") &&
    await evaluate('document.querySelector(".pulse-compiler-source")?.textContent.includes("Draft")'),
  "the captured source restored as an editor draft");
  assert.equal((await rpc("read_file", { path: inputs[0].path })).text, updated.text);
  await clickButton("Save");
  await until(async () => (await rpc("read_file", { path: inputs[0].path })).text === inputs[0].text &&
    await evaluate('!document.querySelector(".pulse-compiler-source")?.textContent.includes("Draft")'),
  "the restored draft saved to the working source");
  console.log("Chrome reopened and restored recorded source inputs as drafts, replayed the capture, and kept source text out of portable downloads.");
}
