import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../../pulse/rpc";
import type { RecordedRun } from "./recordedTypes";
import RecordedSimulationRun from "./RecordedSimulationRun";

vi.mock("../../pulse/rpc", () => ({ rpc: vi.fn() }));

const run: RecordedRun = {
  id: "captured", action: "run", status: "succeeded", input_revision: "captured-inputs",
  execution: { mode: "simulator", backend: "simulator" },
};

function open(record: RecordedRun, refresh = vi.fn()) {
  render(<MemoryRouter initialEntries={["/run?recipe=experiments/working.lab.json&run=captured&point=2#measurements"]}
    future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <RecordedSimulationRun run={record} disabled={false} refresh={refresh} />
  </MemoryRouter>);
}

beforeEach(() => { vi.mocked(rpc).mockReset(); });

it("launches at the captured input revision and links the new run without reusing the inspected point", async () => {
  const refresh = vi.fn();
  vi.mocked(rpc).mockResolvedValue({ id: "reproduced" });
  open(run, refresh);
  fireEvent.click(screen.getByRole("button", { name: "Reproduce simulation" }));

  const result = await screen.findByRole("link", { name: "Inspect new run" });
  expect(rpc).toHaveBeenCalledWith("reproduce_run", { id: run.id, input_revision: run.input_revision });
  expect(result).toHaveAttribute("href", "/run?run=reproduced&recipe=experiments%2Fworking.lab.json#program");
  expect(refresh).toHaveBeenCalledOnce();
});

it.each([
  { action: "compile" }, { status: "running" }, { input_revision: undefined }, { execution: { mode: "hardware" } },
])("keeps reproduction unavailable for ineligible records (%j)", (change) => {
  open({ ...run, ...change });
  expect(screen.queryByRole("button", { name: "Reproduce simulation" })).not.toBeInTheDocument();
  expect(rpc).not.toHaveBeenCalled();
});

it("links a reproduction to its captured source run", () => {
  open({ ...run, id: "reproduced", reproduced_from: run.id });
  expect(screen.getByRole("link", { name: "Inspect source run captured" }))
    .toHaveAttribute("href", "/run?run=captured&recipe=experiments%2Fworking.lab.json#program");
});
