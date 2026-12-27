import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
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

beforeEach(() => {
  savedFile = { path: source, text: original, revision: "source1" };
  vi.mocked(rpc).mockImplementation(async (method, params) => {
    switch (method) {
      case "workspace": return { default_recipe: recipePath };
      case "list_recipes": return [{ path: recipePath, name: "Pulse", source, kind: "python" }];
      case "list_files": return [{ path: source }, { path: other }];
      case "read_recipe": return recipe;
      case "read_file": return params?.path === source ? savedFile : { path: other, text: "fn pulse() {}", revision: "other1" };
      case "list_runs": return [];
      case "write_file": return new Promise(resolve => { finishSave = resolve; });
      default: throw new Error(`Unexpected RPC ${method}`);
    }
  });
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
