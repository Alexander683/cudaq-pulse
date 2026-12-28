// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../../pulse/rpc";
import { type ProjectFile, usePulseCompiler } from "./pulseCompiler";

vi.mock("../../pulse/rpc", () => ({ rpc: vi.fn() }));

const source = "routines/pulse.py";
const other = "routines/other.rs";
const recipePath = "experiments/pulse.lab.json";
const original = "original pulse";
const changed = "changed pulse";
const recipe = {
  path: recipePath,
  revision: "recipe1",
  recipe: { name: "Pulse", axes: [], routine: { source, kind: "python" } },
};

function start() {
  const wrapper = ({ children }: { children: ReactNode }) =>
    <MemoryRouter initialEntries={[`/?recipe=${recipePath}`]}>{children}</MemoryRouter>;
  return renderHook(usePulseCompiler, { wrapper });
}

let savedFile: ProjectFile;
let finishSave: (file: ProjectFile) => void;
let rejectSave: (error: Error) => void;
let externalRecipe: typeof recipe | undefined;

beforeEach(() => {
  savedFile = { path: source, text: original, revision: "source1" };
  externalRecipe = undefined;
  vi.mocked(rpc).mockImplementation(async (method, params) => {
    switch (method) {
      case "workspace": return { default_recipe: recipePath };
      case "list_recipes": return [recipe, ...(externalRecipe ? [externalRecipe] : [])].map(current => ({
        path: current.path, name: current.recipe.name, ...current.recipe.routine,
      }));
      case "list_files": return [{ path: source }, { path: other }];
      case "read_recipe": return externalRecipe && params?.path === externalRecipe.path ? externalRecipe : recipe;
      case "read_file": return params?.path === source ? savedFile : { path: other, text: "fn pulse() {}", revision: "other1" };
      case "list_runs": return [];
      case "write_file": return new Promise((resolve, reject) => { finishSave = resolve; rejectSave = reject; });
      default: throw new Error(`Unexpected RPC ${method}`);
    }
  });
});

it("reloads workspace recipes when Compiler reopens a routine added by another client", async () => {
  const wrapper = ({ children }: { children: ReactNode }) =>
    <MemoryRouter initialEntries={[`/?recipe=${recipePath}`]}>{children}</MemoryRouter>;
  const { result } = renderHook(() => ({ compiler: usePulseCompiler(), navigate: useNavigate() }), { wrapper });
  await waitFor(() => expect(result.current.compiler.canCompile).toBe(true));
  act(() => result.current.navigate("/run"));
  const imported = { path: "experiments/external.lab.json", revision: "external1",
    recipe: { name: "External routine", axes: [], routine: { source: other, kind: "rust" } } };
  externalRecipe = imported;
  act(() => result.current.navigate(`/?${new URLSearchParams({ recipe: imported.path, source: other })}`));
  await waitFor(() => expect(result.current.compiler.path).toBe(other));
  expect(result.current.compiler.error).toBe("");
  expect(result.current.compiler.canCompile).toBe(true);
});

it("clears stale source and compilation when an explicit recipe cannot be opened", async () => {
  const { result } = start();
  await waitFor(() => expect(result.current.canCompile).toBe(true));
  act(() => result.current.selectRecipe("experiments/missing.lab.json"));
  await waitFor(() => expect(result.current.error).toContain("Experiment not found"));
  expect(result.current.canCompile).toBe(false);
  expect(result.current.path).toBe("");
  await act(() => result.current.compile());
  expect(rpc).not.toHaveBeenCalledWith("compile_source", expect.anything());
});

it("keeps the user's restored text when an earlier save completes after a file switch", async () => {
  const { result } = start();
  await waitFor(() => expect(result.current.canCompile).toBe(true));
  act(() => result.current.edit(changed));
  let save: Promise<void>;
  act(() => { save = result.current.save(); });
  act(() => result.current.edit(original));
  act(() => result.current.selectPath(other));
  await waitFor(() => expect(result.current.path).toBe(other));

  await act(async () => {
    savedFile = { path: source, text: changed, revision: "source2" };
    finishSave(savedFile);
    await save;
  });
  act(() => result.current.selectPath(source));
  await waitFor(() => expect(result.current.path).toBe(source));
  expect(result.current.text).toBe(original);
  expect(result.current.revision).toBe("source2");
  expect(result.current.dirty).toBe(true);
  act(() => result.current.edit(changed));
});

it("refreshes a clean source editor when Builder saves the same file", async () => {
  const { result } = start();
  await waitFor(() => expect(result.current.canCompile).toBe(true));
  savedFile = { path: source, text: changed, revision: "source2" };
  act(() => result.current.refreshSavedGraph(savedFile));
  await waitFor(() => expect(result.current.revision).toBe("source2"));
  expect(result.current.text).toBe(changed);
  expect(result.current.dirty).toBe(false);
});

it("keeps a draft and the conflict from a competing editor save when Builder writes first", async () => {
  const { result } = start();
  await waitFor(() => expect(result.current.canCompile).toBe(true));
  act(() => result.current.edit("editor draft"));
  let save: Promise<void>;
  act(() => { save = result.current.save(); });
  savedFile = { path: source, text: changed, revision: "source2" };
  act(() => result.current.refreshSavedGraph(savedFile));
  expect(result.current.notice).toContain("The working file changed");
  await act(async () => {
    rejectSave(new Error("Source revision conflict"));
    await save;
  });
  expect(result.current.error).toBe("Source revision conflict");
  expect(result.current.text).toBe("editor draft");
  expect(result.current.revision).toBe("source1");
  expect(result.current.dirty).toBe(true);
  act(() => result.current.edit(original));
});
