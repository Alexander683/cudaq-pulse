import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import HardwareTab from "../../components/topology/HardwareTab";

vi.mock("../../components/topology/NVQLinkView", () => ({
  default: () => <div>NVQLinkView</div>,
}));
vi.mock("../../components/topology/ControlStackDiagram", () => ({
  default: () => <div>ControlStackDiagram</div>,
}));
vi.mock("../../components/topology/QubitGraph", () => ({
  default: () => <div>QubitGraph</div>,
}));
vi.mock("../../components/topology/DeviceAnalytics", () => ({
  default: () => <div>DeviceAnalytics</div>,
}));
vi.mock("../../components/topology/GpuEnergyDashboard", () => ({
  default: () => <div>GpuEnergyDashboard</div>,
}));
vi.mock("../../components/topology/TransmonChipView", () => ({
  default: () => <div>TransmonChipView</div>,
}));
vi.mock("../../components/topology/QCCDTrapView", () => ({
  default: () => <div>QCCDTrapView</div>,
}));
vi.mock("../../components/topology/TweezerArrayView", () => ({
  default: () => <div>TweezerArrayView</div>,
}));
vi.mock("../../components/topology/PhotonicChipView", () => ({
  default: () => <div>PhotonicChipView</div>,
}));
vi.mock("../../components/topology/SpinQubitChipView", () => ({
  default: () => <div>SpinQubitChipView</div>,
}));
vi.mock("../../components/topology/CatQubitChipView", () => ({
  default: () => <div>CatQubitChipView</div>,
}));
vi.mock("../../components/topology/NVCenterChipView", () => ({
  default: () => <div>NVCenterChipView</div>,
}));
vi.mock("../../components/topology/DiamondProcessorChipView", () => ({
  default: () => <div>DiamondProcessorChipView</div>,
}));
vi.mock("../../components/topology/TopologicalChipView", () => ({
  default: () => <div>TopologicalChipView</div>,
}));
vi.mock("../../components/topology/ElectronHeliumChipView", () => ({
  default: () => <div>ElectronHeliumChipView</div>,
}));

describe("HardwareTab", () => {
  it("renders educational intro header", () => {
    render(<HardwareTab />);
    expect(screen.getByText("Hardware")).toBeInTheDocument();
  });

  it("renders core hardware panels", () => {
    render(<HardwareTab />);
    expect(screen.getByText("ControlStackDiagram")).toBeInTheDocument();
    expect(screen.getByText("QubitGraph")).toBeInTheDocument();
  });

  it("renders NVQLink in a collapsible section", () => {
    render(<HardwareTab />);
    expect(screen.getByText("NVQLink Network")).toBeInTheDocument();
  });

  it("renders advanced lab in a collapsible section", () => {
    render(<HardwareTab />);
    expect(screen.getByText("Advanced Lab")).toBeInTheDocument();
  });
});
