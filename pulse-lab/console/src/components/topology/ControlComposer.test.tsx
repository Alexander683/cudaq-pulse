import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../../pulse/rpc";
import type { RecipeFile } from "../sweeps/sweepData";
import ControlComposer from "./ControlComposer";
import { exampleComposition } from "./controlComposition";

vi.mock("../../pulse/rpc", () => ({ rpc: vi.fn() }));

const workspace = { name: "Lab", root: "/lab", environment: {} };
const experiment: RecipeFile = {
  path: "experiments/reset.lab.json", revision: "recipe-revision",
  recipe: { name: "Reset", target: "device", axes: [], routine: { kind: "python", source: "routines/reset.py", entry: "reset" } },
};

beforeEach(() => { vi.mocked(rpc).mockReset(); });
beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});
afterAll(() => { vi.unstubAllGlobals(); });

it("edits shared references and measured delay, derives, saves, and attaches the saved composition", async () => {
  const onAttached = vi.fn();
  const attached = { ...experiment, revision: "attached-recipe" };
  vi.mocked(rpc).mockImplementation(async (method, params) => {
    if (method === "list_files") return [] as never;
    if (method === "preview_control_composition") return {
      graph: "wiring graph", explanation: "Derived 28 ns of feedback", control_system: { controllers: [{}] },
      device: { carriers: [0], name: "device", clock_ghz: 2 },
    } as never;
    if (method === "create_file") return { ...params, revision: "new-file" } as never;
    if (method === "attach_control_composition") return attached as never;
    throw new Error(method);
  });
  const { rerender } = render(<ControlComposer workspace={workspace} experiment={experiment} onAttached={onAttached} />);
  fireEvent.click(screen.getByRole("button", { name: "Load one-carrier feedback example" }));
  fireEvent.click(screen.getByRole("button", { name: "sequencer Sequencer" }));
  const id = screen.getByLabelText("ID");
  fireEvent.change(id, { target: { value: "core" } });
  fireEvent.blur(id);
  fireEvent.click(screen.getByRole("button", { name: "Measured delays (0)" }));
  fireEvent.click(screen.getByRole("button", { name: "Add measured delay" }));
  fireEvent.change(screen.getByLabelText("Measured time (ns)"), { target: { value: "28" } });
  expect(screen.getByRole("button", { name: "Attach to experiment" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Derive control system" }));
  expect(await screen.findByLabelText("Timing derivation")).toHaveTextContent("Derived 28 ns of feedback");
  const next = exampleComposition();
  for (const part of next.parts) {
    if (part.id === "sequencer") part.id = "core";
    if (part.fields.sequencer === "sequencer") part.fields.sequencer = "core";
  }
  next.wires[0].target = "core";
  next.measurements = [{ kind: "wire", wire: "feedback", ns: 28 }];
  const path = "devices/one-carrier-feedback.electronics.json";
  expect(rpc).toHaveBeenCalledWith("preview_control_composition", { document: next, recipe_path: experiment.path });
  fireEvent.click(screen.getByRole("button", { name: "Save composition" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Attach to experiment" })).toBeEnabled());
  expect(rpc).toHaveBeenCalledWith("create_file", { path, text: JSON.stringify(next, null, 2) + "\n" });
  fireEvent.click(screen.getByRole("button", { name: "Attach to experiment" }));
  await waitFor(() => expect(onAttached).toHaveBeenCalledOnce());
  expect(rpc).toHaveBeenCalledWith("attach_control_composition", { path: experiment.path, revision: experiment.revision, composition: path });
  rerender(<ControlComposer workspace={workspace} experiment={attached} onAttached={onAttached} />);
  expect(screen.getByLabelText("Timing derivation")).toHaveTextContent("Derived 28 ns of feedback");
  rerender(<ControlComposer workspace={workspace} experiment={{ ...attached, revision: "new-target" }} onAttached={onAttached} />);
  expect(screen.queryByLabelText("Timing derivation")).not.toBeInTheDocument();
});

it("opens an existing minimal document and preserves its revision when saving changes", async () => {
  const path = "devices/custom.electronics.json";
  const document = { version: 1, parts: [{ id: "source", kind: "Reference", fields: { ghz: 1 } }], lines: [] };
  vi.mocked(rpc).mockImplementation(async (method, params) => {
    if (method === "list_files") return [{ path }, { path: "routines/reset.py" }] as never;
    if (method === "read_file") return { path, revision: "file-revision", text: JSON.stringify(document) } as never;
    if (method === "write_file") return { ...params, revision: "updated" } as never;
    throw new Error(method);
  });
  render(<ControlComposer workspace={workspace} experiment={null} />);
  const file = screen.getByLabelText("Saved composition");
  await within(file).findByRole("option", { name: path });
  fireEvent.change(file, { target: { value: path } });
  fireEvent.click(screen.getByRole("button", { name: "Open composition" }));
  const frequency = await screen.findByLabelText("Reference clock (GHz)");
  fireEvent.change(frequency, { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Save composition" }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("write_file", {
    path, revision: "file-revision", text: JSON.stringify({
      ...document, parts: [{ ...document.parts[0], fields: { ghz: 2 } }], wires: [], measurements: [],
    }, null, 2) + "\n",
  }));
  await screen.findByText(`Saved ${path}.`);
  expect(screen.queryByRole("button", { name: "Attach to experiment" })).not.toBeInTheDocument();
});
