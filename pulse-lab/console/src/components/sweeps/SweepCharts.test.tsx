// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { act, fireEvent, render, screen } from "@testing-library/react";
import { cloneElement, useState, type ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, expect, it, vi } from "vitest";
import { history } from "../../design/history";
import { COLORMAP_NAMES, colormapEntries, type Colormap } from "./colormaps";
import Heatmap from "./Heatmap";
import SweepBuilder from "./SweepBuilder";
import SweepResults from "./SweepResults";
import type { RecipeFile, SweepRun } from "./sweepData";
import type { SweepDraft } from "./sweepDrafts";

vi.mock("../../pulse/rpc", () => ({ rpc: vi.fn(() => new Promise(() => {})), scopedUrl: (url: string) => url }));
vi.mock("recharts", async original => {
  const actual = await original<typeof import("recharts")>();
  return { ...actual, ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 400, height: 240 }) };
});
vi.mock("../../stores/experimentStore", () => {
  const state = { setWorkspaceRecipe: vi.fn(), setLearnPanelTopic: vi.fn() };
  return { useExperimentStore: (select: (value: typeof state) => unknown) => select(state) };
});

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

const heatmap = {
  data: [[0, 1], [2, 3], [4, 5]],
  pointIndices: [[0, 1], [2, 3], [4, 5]],
  xName: "amplitude", yName: "detuning",
  xLabel: "Drive amplitude (V)", yLabel: "Detuning (Hz)", xValues: [0, 1], yValues: [10, 20, 30],
};
const projection = { transposed: false, onTranspose: vi.fn(), sliceKey: "{}" };

it("draws continuous colormaps with the origin at the bottom-left", () => {
  const select = vi.fn();
  const { container } = render(<Heatmap {...projection} heatmapData={heatmap} selectedIndex={null} onSelect={select} controls={null} valueLabel="population" />);
  const colormap = screen.getByRole("combobox", { name: "Colormap" });
  expect(colormap).toHaveValue("Viridis");
  expect([...colormap.querySelectorAll("option")].map(option => option.textContent)).toEqual(
    expect.arrayContaining(["Viridis", "Plasma", "Cividis", "Magma", "Diverging", "Blue", "Gray"]));
  expect(screen.getByText("population", { selector: "p" })).toBeInTheDocument();
  const canvas = screen.getByRole("img", { name: "2D sweep heatmap" });
  fireEvent.keyDown(canvas, { key: "ArrowUp" });
  expect(container.textContent).toContain("Y = 30");
  expect(select).toHaveBeenLastCalledWith(5);
  fireEvent.keyDown(canvas, { key: "ArrowDown" });
  fireEvent.keyDown(canvas, { key: "ArrowDown" });
  expect(container.textContent).toContain("Y = 10");
  expect(select).toHaveBeenLastCalledWith(1);
});

function lightness([r, g, b]: readonly [number, number, number]) {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const y = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : y * 24389 / 27;
}

it("builds 256-entry perceptual LUTs that match published endpoints and rise in lightness", () => {
  const published = {
    Viridis: [[68, 1, 84], [253, 231, 37]],
    Plasma: [[13, 8, 135], [240, 249, 33]],
    Cividis: [[0, 32, 77], [255, 234, 70]],
    Magma: [[0, 0, 4], [252, 253, 191]],
  } as const;
  for (const name of COLORMAP_NAMES) expect(colormapEntries(name)).toHaveLength(256);
  for (const [name, [first, last]] of Object.entries(published)) {
    const lut = colormapEntries(name as Colormap);
    expect(lut[0]).toEqual(first);
    expect(lut[255]).toEqual(last);
    const levels = lut.map(lightness);
    levels.slice(1).forEach((level, index) => expect(level, `${name}[${index + 1}]`).toBeGreaterThanOrEqual(levels[index] - 0.05));
    expect(levels[255] - levels[0]).toBeGreaterThan(60);
  }
});

it("selects a 1-D sweep point from its chart dot", () => {
  const axis = { name: "amplitude", label: "Drive amplitude", unit: "V", start: 0, stop: 1, count: 3 };
  const run: SweepRun = {
    id: "line-run", status: "running", action: "run", recipe_path: "experiments/rabi.lab.json", recipe_revision: "r1",
    recipe: { name: "Rabi", target: "device", routine: { kind: "python", source: "rabi.py", entry: "run" }, axes: [axis] },
    point_count: 3, completed_points: 3,
    results: [0, 0.5, 1].map((amplitude, index) => ({ index, point: { amplitude }, metrics: { population: amplitude * 0.8 } })),
  };
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <SweepResults run={run} runs={[run]} experimentMode />
  </MemoryRouter>);
  const point = screen.getByRole("combobox", { name: "Point" });
  expect(point).toHaveValue("");
  const dot = screen.getByRole("button", { name: "Select point 2: Drive amplitude (V) 0.5, population 0.4" });
  fireEvent.click(dot);
  expect(point).toHaveValue("1");
  expect(dot).toHaveAttribute("aria-pressed", "true");
  const last = screen.getByRole("button", { name: /^Select point 3:/ });
  expect(last).toHaveAttribute("tabindex", "0");
  fireEvent.keyDown(last, { key: "Enter" });
  expect(point).toHaveValue("2");
  expect(screen.getByRole("heading", { name: "Point 3" })).toBeInTheDocument();
});

it("picks the diverging map for comparisons", () => {
  render(<Heatmap {...projection} heatmapData={heatmap} selectedIndex={null} onSelect={vi.fn()} controls={null} valueLabel="Δ population" />);
  expect(screen.getByRole("combobox", { name: "Colormap" })).toHaveValue("Diverging");
});

const record: RecipeFile = {
  path: "experiments/rabi.lab.json", revision: "r1",
  recipe: { name: "Rabi", target: "device", routine: { kind: "python", source: "rabi.py", entry: "run" },
    axes: [{ name: "amplitude", label: "Drive amplitude", unit: "V", start: 0, stop: 1, count: 5 }] },
};

function Builder() {
  const [draft, setDraft] = useState<SweepDraft>();
  return <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <SweepBuilder record={record} experimentPicker={null} run={null} busy={false} draft={draft} hardwareReview={null}
      onChange={axes => setDraft({ revision: record.revision, axes })} onRebase={vi.fn()} onDiscard={vi.fn()} onAction={vi.fn()}
      onCancel={vi.fn()} onConfirmHardware={vi.fn()} onDismissHardware={vi.fn()} message={null} error={null} />
  </MemoryRouter>;
}

it("edits axes with ruler handles and undoes them", () => {
  history.clear();
  render(<Builder />);
  const stop = screen.getByRole("slider", { name: "Drive amplitude stop handle" });
  expect(stop).toHaveAttribute("aria-valuenow", "1");
  expect(screen.getByRole("slider", { name: "Drive amplitude start handle" })).toBeInTheDocument();
  fireEvent.keyDown(stop, { key: "ArrowRight" });
  expect(screen.getByLabelText("Stop")).toHaveValue("1.01");
  expect(history.snapshot().undoLabel).toBe("edit Drive amplitude stop");
  act(() => { history.undo(); });
  expect(screen.getByLabelText("Stop")).toHaveValue("1");
  expect(screen.getByRole("button", { name: "Run sweep" })).toHaveAttribute("data-command", "run");
  expect(screen.getByRole("button", { name: "Compile" })).toHaveAttribute("data-command-label", "Compile recipe");
});
