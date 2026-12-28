// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

const assetNames = ["bzimage.bin", "example-target.json", "example.rs", "seabios.bin", "toolchain.tar.gz",
  "v86.mjs", "v86.wasm", "vgabios.bin"];
const sha256 = text => createHash("sha256").update(text).digest("hex");

export async function validateRustSourceCompiler(root, release, revision) {
  const directory = join(root, "rust-runtime");
  const { notices, ...runtime } = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
  assert.deepEqual(runtime, release.rust_source_compiler);
  assert.equal(runtime.format, "cudaq-pulse.lab.rust-source-runtime/1");
  assert.equal(runtime.core_revision, revision);
  assert.equal(runtime.rustc_version, "1.101.0");
  assert.equal(release.licenses.rust_source_compiler, "rust-runtime/licenses/");
  assert.deepEqual(Object.keys(runtime.files).sort(), assetNames);
  assert(Object.hasOwn(notices, "licenses/SOURCES.md"));
  for (const name of Object.keys(notices)) {
    assert(name.startsWith("licenses/") && !name.split("/").some(part => !part || part.startsWith(".")));
  }
  for (const [name, record] of Object.entries({ ...runtime.files, ...notices })) {
    const file = join(directory, name);
    assert.equal((await stat(file)).size, record.bytes, name);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    assert.equal(hash.digest("hex"), record.sha256, name);
  }
}

export async function smokeRustSource({ clickButton, evaluate, page, rpc, until }) {
  const example = "routines/browser-rust-recorder.rs";
  const directory = "routines/browser-rust-calibration";
  const path = `${directory}/src/recorder.rs`;
  const targetPath = "devices/browser-rust-recorder-target.json";
  const needle = "width.expr(), 0.25";

  await clickButton("Rust source");
  await clickButton("Open editable recorder example");
  await until(() => evaluate(`!document.querySelector('dialog[open]') &&
    new URLSearchParams(location.hash.split('?')[1]).get('source') === ${JSON.stringify(example)}`), "the staged Rust recorder");
  const [fixture, target] = await Promise.all([rpc("read_file", { path: example }), rpc("read_file", { path: targetPath })]);
  const inputs = [
    { path: `${directory}/Cargo.toml`, kind: "Cargo manifest", text: `[package]
name = "calibrated-recorder"
version = "0.2.3-preview.1"
edition = "2021"

[lib]
name = "pulse_calibration"
path = "src/recorder.rs"
crate-type = ["cdylib"]

[dependencies]
cudaq-pulse = { path = "../cudaq-pulse/rust/cudaq-pulse" }
serde_json = "1.0.120"
` },
    { path: `${directory}/assets/gain profile.json`, kind: "workspace data", text: '{"amplitude": 0.175}\n' },
    { path: `${directory}/assets/profile.txt`, kind: "workspace data", text: "room temperature\n" },
    { path: `${directory}/src/calibration.rs`, kind: "workspace source", text: 'include!("calibration/drive parameters.rs");\n' },
    { path: `${directory}/src/calibration/drive parameters.rs`, kind: "workspace source", text: `
pub fn amplitude() -> Result<f64, String> {
    let settings = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/assets/gain profile.json"));
    let profile = include_bytes!("../../assets/profile.txt");
    if profile != b"room temperature\\n"
        || env!("CARGO_PKG_NAME") != "calibrated-recorder"
        || env!("CARGO_PKG_VERSION") != "0.2.3-preview.1"
        || env!("CARGO_PKG_VERSION_PRE") != "preview.1"
    {
        return Err("Wrong Cargo package or calibration asset".into());
    }
    let data: serde_json::Value = serde_json::from_str(settings).map_err(|error| error.to_string())?;
    data["amplitude"].as_f64().ok_or_else(|| "Expected numeric amplitude".into())
}
` },
  ];
  const primary = fixture.text.replace("use std::cell::RefCell;", "mod calibration;\n\nuse std::cell::RefCell;")
    .replace("[0.125, 6]", "[calibration::amplitude()?, 6]");
  assert(primary.includes("mod calibration;") && primary.includes("calibration::amplitude()?"));
  const [saved] = await Promise.all([
    rpc("create_file", { path, text: primary }),
    ...inputs.map(({ path, text }) => rpc("create_file", { path, text })),
    rpc("create_file", { path: "routines/calibration.rs", text: "pub const DEFAULT_AMPLITUDE: f64 = 0.9;\n" }),
  ]);
  await evaluate(`location.hash = ${JSON.stringify("/?" + new URLSearchParams({ source: path }))}`);
  await until(() => evaluate(`new URLSearchParams(location.hash.split('?')[1]).get('source') === ${JSON.stringify(path)} &&
    [...document.querySelectorAll('.pulse-compiler-source [aria-pressed="true"]')].some(button => button.title === ${JSON.stringify(path)})`),
    "the workspace Rust recorder");
  const draft = saved.text.replace(needle, "width.expr(), 0.30");
  assert.notEqual(draft, saved.text, "The recorder fixture must include the drive amplitude to be edited");

  // Select the numeric literal so Monaco handles the change as normal typed input.
  await until(() => evaluate(`(() => {
    const root = document.querySelector('.pulse-compiler-source .monaco-editor');
    for (let node = root; node; node = node.parentElement) {
      const key = Object.keys(node).find(name => name.startsWith('__reactFiber$'));
      for (let fiber = key && node[key]; fiber; fiber = fiber.return) {
        for (let hook = fiber.memoizedState; hook && typeof hook === 'object'; hook = hook.next) {
          const editor = hook.memoizedState?.current;
          if (!root || editor?.getDomNode?.() !== root) continue;
          const lines = editor.getModel().getLinesContent();
          if (!lines.includes("mod calibration;")) return false;
          const row = lines.findIndex(line => line.includes(${JSON.stringify(needle)}));
          if (row < 0) return false;
          const column = lines[row].indexOf(${JSON.stringify(needle)}) + ${needle.length - 3};
          editor.setSelection({ startLineNumber: row + 1, endLineNumber: row + 1, startColumn: column, endColumn: column + 4 });
          editor.focus();
          return editor.hasTextFocus();
        }
      }
    }
    return false;
  })()`), "the Rust drive amplitude selected in Monaco");
  await page("Input.insertText", { text: "0.30" });
  await until(() => evaluate('document.querySelector(".pulse-compiler-source")?.textContent.includes("Draft")'), "the edited Rust draft");
  assert.equal((await rpc("read_file", { path })).text, saved.text);

  await clickButton("Rust source");
  await until(() => evaluate('document.querySelector("dialog[open]")?.textContent.includes("Using the current editor draft.")'),
    "the Rust dialog set to the editor draft");
  const started = Date.now();
  await clickButton("Build and import");
  const importedPath = await until(async () => {
    const error = await evaluate('document.querySelector("dialog[open] [role=alert]")?.textContent');
    if (error) throw new Error(error);
    return evaluate(`location.hash.startsWith('#/run?') && new URLSearchParams(location.hash.split('?')[1]).get('recipe')`);
  }, "the browser-compiled Rust experiment", 480_000);

  const imported = await rpc("read_recipe", { path: importedPath });
  const recorded = await rpc("read_file", { path: imported.recipe.routine.source });
  assert.deepEqual(imported.recipe.parameters, { amplitude: 0.175, width_cycles: 6 });
  assert.equal(imported.recipe.name, "calibrated-recorder");
  assert.match(recorded.text, /Rust Wasm recorder SHA-256 [a-f0-9]{64}/);
  assert(recorded.text.includes(`Rust source SHA-256 ${sha256(draft)}`));
  assert(recorded.text.includes(`Rust target JSON SHA-256 ${sha256(target.text)}`));
  const companionDigests = recorded.text.split("\n").filter(line => /^\/\/ Rust (Cargo manifest|workspace (source|data)) SHA-256 /.test(line));
  assert.deepEqual(companionDigests, inputs.map(file =>
    `// Rust ${file.kind} SHA-256 ${sha256(file.text)} ${JSON.stringify(file.path)}`));
  assert.equal((await rpc("read_file", { path })).text, saved.text);

  const gain = await rpc("read_file", { path: inputs[1].path });
  await rpc("write_file", { path: gain.path, revision: gain.revision, text: '{"amplitude": 0.9}\n' });
  const { id } = await rpc("submit", { path: importedPath, action: "run" });
  const run = await until(async () => {
    const run = await rpc("get_run", { id });
    assert.notEqual(run.status, "failed", run.error);
    return run.status === "succeeded" && run;
  }, "simulation of the browser-compiled Rust experiment", 65_000);
  const captured = [{ path, text: draft }, ...inputs, { path: targetPath, text: target.text }];
  assert.deepEqual(run.source_inputs, captured.map(({ path, text }) => ({
    path, revision: sha256(text), size: Buffer.byteLength(text),
  })));
  for (const input of captured) {
    const snapshot = await rpc("read_snapshot_file", { id, path: input.path, source_input: true });
    assert.equal(snapshot.text, input.text, input.path);
  }
  const portable = await rpc("export_browser_experiment", { path: importedPath });
  assert(!portable.captured_sources && !portable.source_inputs && !portable.source.includes(draft));
  const point = await rpc("get_point", { id, index: 0 });
  const schedule = JSON.parse((await rpc("read_artifact", { id, index: 0, name: "schedule" })).text);
  const timed = schedule.events.map(event => [event.operation, event.line, event.start_cycles, event.duration_cycles]);
  assert.deepEqual(timed, [["drive", 0, 0, 20], ["wait", 1, 0, 8], ["drive", 1, 8, 6]]);
  const expected = Math.sin(0.175 * 10 / 2) ** 2 * Math.sin(0.30 * 3 / 2) ** 2;
  assert(Math.abs(point.metrics.population - expected) < 1e-10);
  console.log(`Chrome built and simulated an unsaved Cargo library draft with saved modules and data assets in ${((Date.now() - started) / 1000).toFixed(1)} s and verified every captured input.`);
}
