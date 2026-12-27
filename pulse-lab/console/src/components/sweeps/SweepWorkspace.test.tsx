import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../../pulse/rpc";
import SweepResults from "./SweepResults";
import SweepsTab from "./SweepsTab";
import type { RecipeFile, SweepRun } from "./sweepData";

vi.mock("../../pulse/rpc", () => ({ rpc: vi.fn(), scopedUrl: (url: string) => url }));
vi.mock("./Heatmap", () => ({ default: ({ controls }: { controls: ReactNode }) => <>{controls}</> }));
vi.mock("../../stores/experimentStore", () => {
  const state = { setWorkspaceRecipe: vi.fn(), setLearnPanelTopic: vi.fn() };
  return { useExperimentStore: (select: (value: typeof state) => unknown) => select(state) };
});

const recipe: RecipeFile = {
  path: "experiments/real.lab.json",
  revision: "revision",
  recipe: { name: "Real experiment", target: "device", axes: [], routine: { kind: "python", source: "routines/real.py", entry: "run" } },
};

function open(path: string, children: ReactNode) {
  render(<MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    {children}
  </MemoryRouter>);
}

beforeEach(() => { vi.mocked(rpc).mockReset(); });

it("blocks execution for a missing explicit recipe and lets the user pick a valid recipe", async () => {
  const failedRun: SweepRun = {
    id: "failed-run", status: "failed", action: "run", recipe_path: recipe.path, recipe_revision: recipe.revision,
    recipe: recipe.recipe, point_count: 1, completed_points: 0, error: "The selected interpreter cannot import cudaq_pulse.",
  };
  vi.mocked(rpc).mockImplementation(async (method) => {
    if (method === "workspace") return { default_recipe: recipe.path } as never;
    if (method === "list_recipes") return [{ path: recipe.path, name: recipe.recipe.name }] as never;
    if (method === "list_runs") return [failedRun] as never;
    if (method === "read_recipe") return recipe as never;
    if (method === "get_run") return failedRun as never;
    throw new Error(method);
  });
  open("/run?recipe=experiments/missing.lab.json", <SweepsTab mode="experiment" embedded renderInspection={() => null} />);

  expect(await screen.findByRole("alert")).toHaveTextContent("Experiment not found: experiments/missing.lab.json");
  expect(screen.queryByRole("button", { name: "Run experiment" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Compile" })).not.toBeInTheDocument();
  expect(rpc).not.toHaveBeenCalledWith("read_recipe", { path: recipe.path });

  fireEvent.change(screen.getByRole("combobox", { name: "Recipe to execute" }), { target: { value: recipe.path } });
  expect(await screen.findByRole("button", { name: "Run experiment" })).toBeEnabled();
  expect(rpc).toHaveBeenCalledWith("read_recipe", { path: recipe.path });
  const diagnostic = await screen.findByRole("alert");
  expect(diagnostic).toHaveTextContent(failedRun.error!);
  expect(diagnostic.parentElement).toContainElement(screen.getByRole("progressbar", { name: "Sweep progress" }));
});

it("keeps a pinned inspection and the working recipe independent in Run", async () => {
  const earlier: RecipeFile = {
    ...recipe, path: "experiments/earlier.lab.json", recipe: { ...recipe.recipe, name: "Earlier experiment" },
  };
  const prior: SweepRun = {
    id: "recorded", status: "failed", action: "run", recipe_path: earlier.path, recipe_revision: earlier.revision,
    recipe: earlier.recipe, point_count: 1, completed_points: 0, error: "Earlier simulation failed.",
  };
  vi.mocked(rpc).mockImplementation(async (method, params) => {
    if (method === "workspace") return { default_recipe: recipe.path } as never;
    if (method === "list_recipes") return [recipe, earlier].map(item => ({ path: item.path, name: item.recipe.name })) as never;
    if (method === "list_runs") return [prior] as never;
    if (method === "read_recipe") return (params?.path === recipe.path ? recipe : earlier) as never;
    if (method === "get_run") return prior as never;
    throw new Error(method);
  });
  open(`/run?run=${prior.id}`, <SweepsTab mode="experiment" embedded renderInspection={({ run, selectRun }) => <>
    <p>{run?.recipe.name}</p>
    <button type="button" onClick={() => selectRun(prior.id)}>Inspect earlier run</button>
  </>} />);

  const picker = await screen.findByRole("combobox", { name: "Recipe to execute" });
  expect(picker).toHaveValue(earlier.path);
  expect(screen.getByText(earlier.recipe.name, { selector: "p" })).toBeInTheDocument();
  fireEvent.change(picker, { target: { value: recipe.path } });
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Recipe to execute" })).toHaveValue(recipe.path));
  expect(screen.getByText(earlier.recipe.name, { selector: "p" })).toBeInTheDocument();
  expect(screen.queryByText(prior.error!)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Inspect earlier run" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Run experiment" })).toBeEnabled());
  expect(screen.getByRole("combobox", { name: "Recipe to execute" })).toHaveValue(recipe.path);
});

it("keeps the hardware preview attached to its working recipe when recorded history changes", async () => {
  const hardware = { ...recipe, recipe: { ...recipe.recipe, backend: "hardware:instrument" } };
  const records: SweepRun[] = ["first", "second"].map(id => ({
    id, status: "succeeded", action: "run", recipe_path: "experiments/recorded.lab.json", recipe_revision: recipe.revision,
    recipe: { ...recipe.recipe, name: id }, point_count: 1, completed_points: 1,
  }));
  vi.mocked(rpc).mockImplementation(async (method, params) => {
    if (method === "workspace") return { default_recipe: hardware.path } as never;
    if (method === "list_recipes") return [{ path: hardware.path, name: hardware.recipe.name }] as never;
    if (method === "list_runs") return records as never;
    if (method === "read_recipe") return hardware as never;
    if (method === "get_run") return records.find(item => item.id === params?.id) as never;
    if (method === "hardware_preflight") return { approval: "preview", execution: {
      mode: "hardware", backend: "instrument", target: "device", point_count: 1, shots: 2, total_shots: 2,
    } } as never;
    throw new Error(method);
  });
  open(`/run?recipe=${hardware.path}&run=first`, <SweepsTab mode="experiment" embedded renderInspection={({ run, selectRun }) => <>
    <p>Inspecting {run?.id}</p>
    <button type="button" onClick={() => selectRun("second")}>Inspect second run</button>
  </>} />);

  fireEvent.click(await screen.findByRole("button", { name: "Review hardware run" }));
  expect(await screen.findByRole("button", { name: "Confirm hardware run" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Inspect second run" }));
  expect(await screen.findByText("Inspecting second")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Confirm hardware run" })).toBeEnabled();
  expect(rpc).toHaveBeenCalledWith("hardware_preflight", { path: hardware.path, revision: hardware.revision });
  expect(rpc).not.toHaveBeenCalledWith("submit", expect.anything());
});

it("passes the displayed sweep slice to both analysis and proposal without requiring a selected point", async () => {
  const run: SweepRun = {
    id: "sweep", status: "succeeded", action: "run", recipe_path: recipe.path, recipe_revision: recipe.revision,
    recipe: { ...recipe.recipe, axes: [{ name: "amplitude" }, { name: "detuning" }, { name: "bias", label: "Bias" }] },
    point_count: 4, completed_points: 4,
    results: [0, 1, 2, 3].map(index => ({
      index, point: { amplitude: index % 2, detuning: 0, bias: index < 2 ? 0 : 1 }, metrics: { population: index / 4 },
    })),
  };
  const fit = { method: "peak", value: 1, fixed: { bias: 1 } };
  vi.mocked(rpc).mockImplementation(async method => {
    if (method === "analyze_run") return fit as never;
    if (method === "propose_calibration") return { id: "proposal", status: "proposed", parameter: "amplitude", analysis: fit } as never;
    throw new Error(method);
  });
  open("/calibration", <SweepResults run={run} runs={[]} experimentMode={false} />);

  expect(screen.getByText("Fixed slice · bias 0")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("combobox", { name: "Bias" }), { target: { value: "1" } });
  expect(screen.getByText("Fixed slice · bias 1")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Find peak" }));
  expect(await screen.findByText("Peak coordinate 1")).toBeInTheDocument();
  const scope = { id: run.id, axis: "amplitude", metric: "population", method: "peak", fixed: { bias: 1 } };
  expect(rpc).toHaveBeenCalledWith("analyze_run", expect.objectContaining(scope));
  fireEvent.click(screen.getByRole("button", { name: "Propose calibration" }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("propose_calibration", expect.objectContaining({ ...scope, parameter: "amplitude" })));
});
