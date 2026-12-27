import type { ArchitectureType } from "../stores/experimentStore";

export interface NVQLinkNode {
  id: string;
  name: string;
  type: "qpu" | "gpu" | "switch" | "host" | "laser" | "camera" | "timing" | "detector" | "optics" | "cryomux" | "dac";
  x: number;
  y: number;
  status: "active" | "idle" | "error" | "offline";
  qubits?: number;
  model?: string;
  bandwidth_gbps?: number;
}

export interface NVQLinkConnection {
  source: string;
  target: string;
  bandwidth_gbps: number;
  latency_ns: number;
  utilization: number;
  status: "active" | "idle" | "congested" | "error";
}

const SUPERCONDUCTING_NODES: NVQLinkNode[] = [
  { id: "qpu0", name: "QPU-0", type: "qpu", x: 100, y: 100, status: "active", qubits: 127 },
  { id: "qpu1", name: "QPU-1", type: "qpu", x: 100, y: 220, status: "active", qubits: 127 },
  { id: "qpu2", name: "QPU-2", type: "qpu", x: 100, y: 340, status: "idle", qubits: 127 },
  { id: "sw0", name: "NVSwitch-0", type: "switch", x: 280, y: 160, status: "active", bandwidth_gbps: 900 },
  { id: "sw1", name: "NVSwitch-1", type: "switch", x: 280, y: 280, status: "active", bandwidth_gbps: 900 },
  { id: "gpu0", name: "H100-0", type: "gpu", x: 460, y: 100, status: "active", model: "H100 SXM" },
  { id: "gpu1", name: "H100-1", type: "gpu", x: 460, y: 220, status: "active", model: "H100 SXM" },
  { id: "gpu2", name: "H100-2", type: "gpu", x: 460, y: 340, status: "idle", model: "H100 SXM" },
  { id: "host", name: "Control Host", type: "host", x: 640, y: 220, status: "active" },
];

const SUPERCONDUCTING_CONNECTIONS: NVQLinkConnection[] = [
  { source: "qpu0", target: "sw0", bandwidth_gbps: 100, latency_ns: 45, utilization: 0.72, status: "active" },
  { source: "qpu1", target: "sw0", bandwidth_gbps: 100, latency_ns: 48, utilization: 0.65, status: "active" },
  { source: "qpu1", target: "sw1", bandwidth_gbps: 100, latency_ns: 52, utilization: 0.31, status: "idle" },
  { source: "qpu2", target: "sw1", bandwidth_gbps: 100, latency_ns: 50, utilization: 0.08, status: "idle" },
  { source: "sw0", target: "gpu0", bandwidth_gbps: 450, latency_ns: 12, utilization: 0.85, status: "active" },
  { source: "sw0", target: "gpu1", bandwidth_gbps: 450, latency_ns: 14, utilization: 0.62, status: "active" },
  { source: "sw1", target: "gpu1", bandwidth_gbps: 450, latency_ns: 15, utilization: 0.45, status: "active" },
  { source: "sw1", target: "gpu2", bandwidth_gbps: 450, latency_ns: 13, utilization: 0.12, status: "idle" },
  { source: "gpu0", target: "host", bandwidth_gbps: 200, latency_ns: 180, utilization: 0.55, status: "active" },
  { source: "gpu1", target: "host", bandwidth_gbps: 200, latency_ns: 185, utilization: 0.48, status: "active" },
  { source: "gpu2", target: "host", bandwidth_gbps: 200, latency_ns: 190, utilization: 0.05, status: "idle" },
];

const ION_TRAP_NODES: NVQLinkNode[] = [
  { id: "trap0", name: "QCCD Trap A", type: "qpu", x: 90, y: 140, status: "active", qubits: 32 },
  { id: "trap1", name: "QCCD Trap B", type: "qpu", x: 90, y: 260, status: "idle", qubits: 32 },
  { id: "laser", name: "Laser Rack", type: "laser", x: 260, y: 100, status: "active", model: "729nm/397nm" },
  { id: "timing", name: "Timing FPGA", type: "timing", x: 260, y: 240, status: "active" },
  { id: "camera", name: "Imaging", type: "camera", x: 260, y: 340, status: "active" },
  { id: "host", name: "Control Host", type: "host", x: 520, y: 220, status: "active" },
];

const ION_TRAP_CONNECTIONS: NVQLinkConnection[] = [
  { source: "host", target: "timing", bandwidth_gbps: 40, latency_ns: 120, utilization: 0.45, status: "active" },
  { source: "timing", target: "laser", bandwidth_gbps: 10, latency_ns: 80, utilization: 0.35, status: "active" },
  { source: "laser", target: "trap0", bandwidth_gbps: 5, latency_ns: 60, utilization: 0.55, status: "active" },
  { source: "laser", target: "trap1", bandwidth_gbps: 5, latency_ns: 60, utilization: 0.15, status: "idle" },
  { source: "camera", target: "host", bandwidth_gbps: 10, latency_ns: 140, utilization: 0.4, status: "active" },
];

const NEUTRAL_ATOM_NODES: NVQLinkNode[] = [
  { id: "array0", name: "Atom Array A", type: "qpu", x: 90, y: 160, status: "active", qubits: 64 },
  { id: "array1", name: "Atom Array B", type: "qpu", x: 90, y: 280, status: "idle", qubits: 64 },
  { id: "laser", name: "Laser Rack", type: "laser", x: 260, y: 120, status: "active", model: "Rydberg + Cooling" },
  { id: "timing", name: "Timing FPGA", type: "timing", x: 260, y: 260, status: "active" },
  { id: "camera", name: "Imaging", type: "camera", x: 260, y: 360, status: "active" },
  { id: "host", name: "Control Host", type: "host", x: 520, y: 240, status: "active" },
];

const NEUTRAL_ATOM_CONNECTIONS: NVQLinkConnection[] = [
  { source: "host", target: "timing", bandwidth_gbps: 40, latency_ns: 110, utilization: 0.5, status: "active" },
  { source: "timing", target: "laser", bandwidth_gbps: 10, latency_ns: 70, utilization: 0.4, status: "active" },
  { source: "laser", target: "array0", bandwidth_gbps: 6, latency_ns: 55, utilization: 0.6, status: "active" },
  { source: "laser", target: "array1", bandwidth_gbps: 6, latency_ns: 55, utilization: 0.2, status: "idle" },
  { source: "camera", target: "host", bandwidth_gbps: 10, latency_ns: 130, utilization: 0.35, status: "active" },
];

const PHOTONIC_NODES: NVQLinkNode[] = [
  { id: "chip0", name: "Photonics Chip", type: "qpu", x: 100, y: 180, status: "active", qubits: 24 },
  { id: "laser", name: "Pump Laser", type: "laser", x: 280, y: 120, status: "active" },
  { id: "detector", name: "SNSPD Array", type: "detector", x: 280, y: 260, status: "active" },
  { id: "gpu0", name: "H100-0", type: "gpu", x: 460, y: 120, status: "active", model: "H100 SXM" },
  { id: "host", name: "Control Host", type: "host", x: 460, y: 260, status: "active" },
];

const PHOTONIC_CONNECTIONS: NVQLinkConnection[] = [
  { source: "laser", target: "chip0", bandwidth_gbps: 8, latency_ns: 70, utilization: 0.5, status: "active" },
  { source: "chip0", target: "detector", bandwidth_gbps: 12, latency_ns: 80, utilization: 0.65, status: "active" },
  { source: "detector", target: "host", bandwidth_gbps: 40, latency_ns: 120, utilization: 0.55, status: "active" },
  { source: "host", target: "gpu0", bandwidth_gbps: 200, latency_ns: 150, utilization: 0.4, status: "active" },
];

const SPIN_QUBIT_NODES: NVQLinkNode[] = [
  { id: "qpu0", name: "Si/SiGe Chip A", type: "qpu", x: 80, y: 120, status: "active", qubits: 12 },
  { id: "qpu1", name: "Si/SiGe Chip B", type: "qpu", x: 80, y: 260, status: "active", qubits: 12 },
  { id: "cryomux", name: "Cryo-CMOS Mux", type: "cryomux", x: 230, y: 190, status: "active", model: "Horse Ridge II" },
  { id: "dac", name: "DC DAC Array", type: "dac", x: 380, y: 120, status: "active", model: "24-ch 20-bit" },
  { id: "rfmod", name: "RF Reflectometry", type: "detector", x: 380, y: 260, status: "active" },
  { id: "fpga", name: "FPGA Sequencer", type: "timing", x: 530, y: 120, status: "active" },
  { id: "gpu0", name: "H100-0", type: "gpu", x: 530, y: 260, status: "active", model: "H100 SXM" },
  { id: "host", name: "Control Host", type: "host", x: 680, y: 190, status: "active" },
];

const SPIN_QUBIT_CONNECTIONS: NVQLinkConnection[] = [
  { source: "qpu0", target: "cryomux", bandwidth_gbps: 2, latency_ns: 15, utilization: 0.6, status: "active" },
  { source: "qpu1", target: "cryomux", bandwidth_gbps: 2, latency_ns: 15, utilization: 0.45, status: "active" },
  { source: "cryomux", target: "dac", bandwidth_gbps: 8, latency_ns: 40, utilization: 0.55, status: "active" },
  { source: "cryomux", target: "rfmod", bandwidth_gbps: 4, latency_ns: 50, utilization: 0.5, status: "active" },
  { source: "dac", target: "fpga", bandwidth_gbps: 20, latency_ns: 30, utilization: 0.65, status: "active" },
  { source: "rfmod", target: "fpga", bandwidth_gbps: 10, latency_ns: 35, utilization: 0.4, status: "active" },
  { source: "fpga", target: "host", bandwidth_gbps: 100, latency_ns: 120, utilization: 0.5, status: "active" },
  { source: "fpga", target: "gpu0", bandwidth_gbps: 200, latency_ns: 80, utilization: 0.35, status: "active" },
  { source: "gpu0", target: "host", bandwidth_gbps: 200, latency_ns: 150, utilization: 0.3, status: "active" },
];

const CAT_QUBIT_NODES: NVQLinkNode[] = [
  { id: "cav0", name: "Cavity Module A", type: "qpu", x: 80, y: 130, status: "active", qubits: 8 },
  { id: "cav1", name: "Cavity Module B", type: "qpu", x: 80, y: 270, status: "active", qubits: 8 },
  { id: "pump", name: "Parametric Pump", type: "laser", x: 250, y: 100, status: "active", model: "2-photon drive" },
  { id: "readout", name: "Readout Chain", type: "detector", x: 250, y: 300, status: "active" },
  { id: "fpga", name: "Control FPGA", type: "timing", x: 420, y: 130, status: "active" },
  { id: "gpu0", name: "H100-0", type: "gpu", x: 420, y: 270, status: "active", model: "H100 SXM" },
  { id: "host", name: "Control Host", type: "host", x: 590, y: 200, status: "active" },
];

const CAT_QUBIT_CONNECTIONS: NVQLinkConnection[] = [
  { source: "pump", target: "cav0", bandwidth_gbps: 6, latency_ns: 30, utilization: 0.7, status: "active" },
  { source: "pump", target: "cav1", bandwidth_gbps: 6, latency_ns: 30, utilization: 0.55, status: "active" },
  { source: "cav0", target: "readout", bandwidth_gbps: 8, latency_ns: 40, utilization: 0.6, status: "active" },
  { source: "cav1", target: "readout", bandwidth_gbps: 8, latency_ns: 40, utilization: 0.45, status: "active" },
  { source: "fpga", target: "pump", bandwidth_gbps: 20, latency_ns: 25, utilization: 0.65, status: "active" },
  { source: "readout", target: "fpga", bandwidth_gbps: 15, latency_ns: 50, utilization: 0.5, status: "active" },
  { source: "fpga", target: "gpu0", bandwidth_gbps: 200, latency_ns: 80, utilization: 0.4, status: "active" },
  { source: "fpga", target: "host", bandwidth_gbps: 100, latency_ns: 130, utilization: 0.45, status: "active" },
  { source: "gpu0", target: "host", bandwidth_gbps: 200, latency_ns: 160, utilization: 0.3, status: "active" },
];

const NV_CENTER_NODES: NVQLinkNode[] = [
  { id: "nv0", name: "NV Chip A", type: "qpu", x: 80, y: 130, status: "active", qubits: 6 },
  { id: "nv1", name: "NV Chip B", type: "qpu", x: 80, y: 270, status: "active", qubits: 6 },
  { id: "laser", name: "Laser Source", type: "laser", x: 250, y: 100, status: "active", model: "532 / 637 nm" },
  { id: "spad", name: "SPAD Array", type: "detector", x: 250, y: 300, status: "active" },
  { id: "photon-bsm", name: "Photon BSM", type: "optics", x: 400, y: 200, status: "active" },
  { id: "fpga", name: "Sequencer FPGA", type: "timing", x: 530, y: 130, status: "active" },
  { id: "gpu0", name: "H100-0", type: "gpu", x: 530, y: 270, status: "active", model: "H100 SXM" },
  { id: "host", name: "Control Host", type: "host", x: 680, y: 200, status: "active" },
];

const NV_CENTER_CONNECTIONS: NVQLinkConnection[] = [
  { source: "laser", target: "nv0", bandwidth_gbps: 3, latency_ns: 50, utilization: 0.55, status: "active" },
  { source: "laser", target: "nv1", bandwidth_gbps: 3, latency_ns: 50, utilization: 0.4, status: "active" },
  { source: "nv0", target: "photon-bsm", bandwidth_gbps: 1, latency_ns: 30, utilization: 0.35, status: "active" },
  { source: "nv1", target: "photon-bsm", bandwidth_gbps: 1, latency_ns: 30, utilization: 0.3, status: "active" },
  { source: "nv0", target: "spad", bandwidth_gbps: 2, latency_ns: 20, utilization: 0.6, status: "active" },
  { source: "nv1", target: "spad", bandwidth_gbps: 2, latency_ns: 20, utilization: 0.45, status: "active" },
  { source: "spad", target: "fpga", bandwidth_gbps: 10, latency_ns: 60, utilization: 0.5, status: "active" },
  { source: "fpga", target: "gpu0", bandwidth_gbps: 200, latency_ns: 80, utilization: 0.35, status: "active" },
  { source: "fpga", target: "host", bandwidth_gbps: 100, latency_ns: 120, utilization: 0.4, status: "active" },
  { source: "gpu0", target: "host", bandwidth_gbps: 200, latency_ns: 150, utilization: 0.25, status: "active" },
];

const DIAMOND_NODES: NVQLinkNode[] = [
  { id: "mod0", name: "Diamond Mod A", type: "qpu", x: 80, y: 140, status: "active", qubits: 8 },
  { id: "mod1", name: "Diamond Mod B", type: "qpu", x: 80, y: 280, status: "active", qubits: 8 },
  { id: "laser", name: "Shared Laser", type: "laser", x: 250, y: 110, status: "active", model: "532 nm CW" },
  { id: "optics", name: "Photonic Link", type: "optics", x: 250, y: 210, status: "active" },
  { id: "detector", name: "Detector Array", type: "detector", x: 250, y: 310, status: "active" },
  { id: "fpga", name: "Control FPGA", type: "timing", x: 420, y: 140, status: "active" },
  { id: "gpu0", name: "H100-0", type: "gpu", x: 420, y: 280, status: "active", model: "H100 SXM" },
  { id: "host", name: "Control Host", type: "host", x: 590, y: 210, status: "active" },
];

const DIAMOND_CONNECTIONS: NVQLinkConnection[] = [
  { source: "laser", target: "mod0", bandwidth_gbps: 4, latency_ns: 40, utilization: 0.6, status: "active" },
  { source: "laser", target: "mod1", bandwidth_gbps: 4, latency_ns: 40, utilization: 0.5, status: "active" },
  { source: "mod0", target: "optics", bandwidth_gbps: 2, latency_ns: 25, utilization: 0.45, status: "active" },
  { source: "mod1", target: "optics", bandwidth_gbps: 2, latency_ns: 25, utilization: 0.35, status: "active" },
  { source: "mod0", target: "detector", bandwidth_gbps: 3, latency_ns: 30, utilization: 0.55, status: "active" },
  { source: "mod1", target: "detector", bandwidth_gbps: 3, latency_ns: 30, utilization: 0.4, status: "active" },
  { source: "detector", target: "fpga", bandwidth_gbps: 15, latency_ns: 50, utilization: 0.5, status: "active" },
  { source: "fpga", target: "gpu0", bandwidth_gbps: 200, latency_ns: 80, utilization: 0.4, status: "active" },
  { source: "fpga", target: "host", bandwidth_gbps: 100, latency_ns: 110, utilization: 0.45, status: "active" },
  { source: "gpu0", target: "host", bandwidth_gbps: 200, latency_ns: 150, utilization: 0.3, status: "active" },
];

const TOPOLOGICAL_NODES: NVQLinkNode[] = [
  { id: "wire0", name: "Wire Module A", type: "qpu", x: 80, y: 130, status: "active", qubits: 6 },
  { id: "wire1", name: "Wire Module B", type: "qpu", x: 80, y: 270, status: "active", qubits: 6 },
  { id: "sc-bus", name: "SC Bus", type: "switch", x: 250, y: 200, status: "active", bandwidth_gbps: 50 },
  { id: "parity", name: "Parity Readout", type: "detector", x: 400, y: 130, status: "active" },
  { id: "fpga", name: "Braiding FPGA", type: "timing", x: 400, y: 270, status: "active" },
  { id: "gpu0", name: "H100-0", type: "gpu", x: 560, y: 130, status: "active", model: "H100 SXM" },
  { id: "host", name: "Control Host", type: "host", x: 560, y: 270, status: "active" },
];

const TOPOLOGICAL_CONNECTIONS: NVQLinkConnection[] = [
  { source: "wire0", target: "sc-bus", bandwidth_gbps: 10, latency_ns: 20, utilization: 0.5, status: "active" },
  { source: "wire1", target: "sc-bus", bandwidth_gbps: 10, latency_ns: 20, utilization: 0.4, status: "active" },
  { source: "sc-bus", target: "parity", bandwidth_gbps: 15, latency_ns: 35, utilization: 0.55, status: "active" },
  { source: "sc-bus", target: "fpga", bandwidth_gbps: 20, latency_ns: 40, utilization: 0.5, status: "active" },
  { source: "parity", target: "fpga", bandwidth_gbps: 10, latency_ns: 30, utilization: 0.45, status: "active" },
  { source: "fpga", target: "gpu0", bandwidth_gbps: 200, latency_ns: 80, utilization: 0.35, status: "active" },
  { source: "fpga", target: "host", bandwidth_gbps: 100, latency_ns: 120, utilization: 0.4, status: "active" },
  { source: "gpu0", target: "host", bandwidth_gbps: 200, latency_ns: 150, utilization: 0.25, status: "active" },
];

const ELECTRON_HELIUM_NODES: NVQLinkNode[] = [
  { id: "trap0", name: "Trap Array A", type: "qpu", x: 80, y: 140, status: "active", qubits: 9 },
  { id: "trap1", name: "Trap Array B", type: "qpu", x: 80, y: 280, status: "active", qubits: 9 },
  { id: "shuttle", name: "Shuttle Channel", type: "switch", x: 250, y: 210, status: "active", bandwidth_gbps: 20 },
  { id: "cavity", name: "Cavity Bus", type: "detector", x: 400, y: 140, status: "active" },
  { id: "fpga", name: "Trap FPGA", type: "timing", x: 400, y: 280, status: "active" },
  { id: "gpu0", name: "H100-0", type: "gpu", x: 560, y: 140, status: "active", model: "H100 SXM" },
  { id: "host", name: "Control Host", type: "host", x: 560, y: 280, status: "active" },
];

const ELECTRON_HELIUM_CONNECTIONS: NVQLinkConnection[] = [
  { source: "trap0", target: "shuttle", bandwidth_gbps: 5, latency_ns: 25, utilization: 0.5, status: "active" },
  { source: "trap1", target: "shuttle", bandwidth_gbps: 5, latency_ns: 25, utilization: 0.4, status: "active" },
  { source: "trap0", target: "cavity", bandwidth_gbps: 8, latency_ns: 35, utilization: 0.55, status: "active" },
  { source: "trap1", target: "cavity", bandwidth_gbps: 8, latency_ns: 35, utilization: 0.4, status: "active" },
  { source: "cavity", target: "fpga", bandwidth_gbps: 15, latency_ns: 45, utilization: 0.5, status: "active" },
  { source: "shuttle", target: "fpga", bandwidth_gbps: 10, latency_ns: 30, utilization: 0.35, status: "active" },
  { source: "fpga", target: "gpu0", bandwidth_gbps: 200, latency_ns: 80, utilization: 0.35, status: "active" },
  { source: "fpga", target: "host", bandwidth_gbps: 100, latency_ns: 120, utilization: 0.4, status: "active" },
  { source: "gpu0", target: "host", bandwidth_gbps: 200, latency_ns: 150, utilization: 0.25, status: "active" },
];

export const ARCH_TOPOLOGY: Record<
  ArchitectureType,
  { title: string; nodes: NVQLinkNode[]; connections: NVQLinkConnection[] }
> = {
  superconducting: {
    title: "NVQLink Network",
    nodes: SUPERCONDUCTING_NODES,
    connections: SUPERCONDUCTING_CONNECTIONS,
  },
  "ion-trap": {
    title: "Ion Trap Control Network",
    nodes: ION_TRAP_NODES,
    connections: ION_TRAP_CONNECTIONS,
  },
  "neutral-atom": {
    title: "Neutral Atom Control Network",
    nodes: NEUTRAL_ATOM_NODES,
    connections: NEUTRAL_ATOM_CONNECTIONS,
  },
  photonic: {
    title: "Photonic Control Network",
    nodes: PHOTONIC_NODES,
    connections: PHOTONIC_CONNECTIONS,
  },
  "spin-qubit": {
    title: "Spin Qubit Control Network",
    nodes: SPIN_QUBIT_NODES,
    connections: SPIN_QUBIT_CONNECTIONS,
  },
  "cat-qubit": {
    title: "Cat Qubit Control Network",
    nodes: CAT_QUBIT_NODES,
    connections: CAT_QUBIT_CONNECTIONS,
  },
  "nv-center": {
    title: "NV Center Photonic Link Network",
    nodes: NV_CENTER_NODES,
    connections: NV_CENTER_CONNECTIONS,
  },
  diamond: {
    title: "Diamond Multi-NV Processor Network",
    nodes: DIAMOND_NODES,
    connections: DIAMOND_CONNECTIONS,
  },
  topological: {
    title: "Topological Qubit Network",
    nodes: TOPOLOGICAL_NODES,
    connections: TOPOLOGICAL_CONNECTIONS,
  },
  "electron-helium": {
    title: "Electron-on-Helium Network",
    nodes: ELECTRON_HELIUM_NODES,
    connections: ELECTRON_HELIUM_CONNECTIONS,
  },
};
