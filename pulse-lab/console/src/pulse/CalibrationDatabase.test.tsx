import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CalibrationDatabase from "./CalibrationDatabase";
import { calibrationForCarrier, collectDefinitionCalls, parseCalibrationProfile } from "./calibrationData";
import { rpc } from "./rpc";
import systemFile from "./test-fixtures/surface17-system.json";
import targetFile from "./test-fixtures/surface17-target.json";

vi.mock("./rpc", () => ({ rpc: vi.fn() }));
vi.mock("reactflow", () => ({
  default: ({ nodes }: { nodes: { id: string; data: { label: ReactNode } }[] }) =>
    <>{nodes.map(node => <div key={node.id}>{node.data.label}</div>)}</>,
  Background: () => null,
}));

const calls = [{ kind: "definition_call", definition: "x", id: "apply_x", carriers: [0] }];

describe("workspace calibration data", () => {
  // A real two-carrier extract of upstream transmon_surface17 and the tutorial
  // square definitions, saved with QuantumSystem.as_dict() and _target.export().
  it("preserves definitions in both upstream file formats and associates only declared physical calibrations", () => {
    const system = parseCalibrationProfile(systemFile)!;
    const target = parseCalibrationProfile(targetFile)!;
    expect(system.definitions.map(definition => definition.mlir)).toEqual(target.definitions.map(definition => definition.mlir));
    expect(system.topology.carriers?.map(carrier => carrier.id)).toEqual([0, 13]);
    const usages = collectDefinitionCalls({ operations: calls });
    const storage = calibrationForCarrier(system, 0, usages);
    expect(storage.defined.map(row => row.definition.name)).toEqual(["x"]);
    expect(storage.templates.map(row => row.name)).toEqual(["x_q13"]);
    expect(storage.gates.find(gate => gate.gate === "cz")?.carriers).toEqual([13, 0]);
    const neighbor = calibrationForCarrier(system, 13, usages);
    expect(neighbor.defined).toEqual([]);
    expect(neighbor.templates.map(row => row.name)).toEqual(["x_q13"]);
    expect(neighbor.gates.find(gate => gate.gate === "cz")?.carriers).toEqual([13, 0]);
    expect(target.gates.some(gate => gate.gate === "readout" && gate.carriers[0] === 13)).toBe(true);
  });
});

describe("calibration database workspace view", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("filters published rows with the carrier graph and shows exact stored MLIR and revision", async () => {
    const path = "devices/surface17-system.json";
    const recipePath = "experiments/gate.lab.json";
    const revision = "3d20ad998448f63dd2b8bf526130a91d64a49558c2a5051f36fa29f24a1bc7df";
    const saved = {
      list_recipes: [{ name: "Square calibration", path: recipePath }], list_files: [{ path, size: 5427 }],
      read_recipe: { path: recipePath, revision: "recipe", recipe: {
        name: "Square calibration", target: "surface17", axes: [],
        routine: { kind: "visual", source: "visual/gate.pulse.json", entry: "gate", options: { language: "python", system_file: path } },
      } },
      read_file: { path, text: JSON.stringify(systemFile), revision },
      read_visual: { program: { operations: calls } },
    };
    vi.mocked(rpc).mockImplementation(async method => saved[method as keyof typeof saved] as never);
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <CalibrationDatabase workspace={{ name: "Device lab", root: "/lab", default_recipe: recipePath, environment: {} }} />
    </MemoryRouter>);
    const q13 = await screen.findByRole("button", { name: "Carrier 13" });
    expect(screen.getByText(revision)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "x 1 call" })).toBeInTheDocument();
    fireEvent.click(q13);
    expect(screen.getByRole("button", { name: "Carrier 13" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "x 1 call" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "readout q13" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "readout q0" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "cz q13, q0" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "x_q13 Unbound template" }));
    expect(screen.getByLabelText("Stored Pulse MLIR").textContent).toBe(systemFile.calibrations.definitions.x_q13.join("\n"));
    expect(screen.getByText('calibrations.definitions["x_q13"]')).toBeInTheDocument();
  });
});
