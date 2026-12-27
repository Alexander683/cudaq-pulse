import QubitGraph from "./QubitGraph";
import ControlStackDiagram from "./ControlStackDiagram";
import DeviceAnalytics from "./DeviceAnalytics";
import NVQLinkView from "./NVQLinkView";
import GpuEnergyDashboard from "./GpuEnergyDashboard";
import QCCDTrapView from "./QCCDTrapView";
import TransmonChipView from "./TransmonChipView";
import TweezerArrayView from "./TweezerArrayView";
import PhotonicChipView from "./PhotonicChipView";
import SpinQubitChipView from "./SpinQubitChipView";
import CatQubitChipView from "./CatQubitChipView";
import NVCenterChipView from "./NVCenterChipView";
import DiamondProcessorChipView from "./DiamondProcessorChipView";
import TopologicalChipView from "./TopologicalChipView";
import ElectronHeliumChipView from "./ElectronHeliumChipView";
import { useExperimentStore } from "../../stores/experimentStore";

const HARDWARE_VIEW: Record<string, { component: JSX.Element; label: string; desc: string }> = {
  superconducting: { component: <TransmonChipView />, label: "Transmon QPU", desc: "Chip layout and drive lines" },
  "ion-trap": { component: <QCCDTrapView />, label: "QCCD Trap", desc: "Ion trap zones and shuttling" },
  "neutral-atom": { component: <TweezerArrayView />, label: "Tweezer Array", desc: "Optical tweezer sites and Rydberg interactions" },
  photonic: { component: <PhotonicChipView />, label: "Photonic Chip", desc: "Waveguide circuit and photon routing" },
  "spin-qubit": { component: <SpinQubitChipView />, label: "Si/SiGe QPU", desc: "Quantum dot array and gate electrodes" },
  "cat-qubit": { component: <CatQubitChipView />, label: "Cat Qubit Processor", desc: "3D cavity array with transmon ancillas" },
  "nv-center": { component: <NVCenterChipView />, label: "NV Center (Single Defect)", desc: "Single NV in diamond with confocal readout and nuclear registers" },
  diamond: { component: <DiamondProcessorChipView />, label: "Diamond Processor (Multi-NV)", desc: "Engineered multi-NV array with MW multiplexing" },
  topological: { component: <TopologicalChipView />, label: "Topological QPU", desc: "Majorana nanowire T-junction array" },
  "electron-helium": { component: <ElectronHeliumChipView />, label: "Electron-on-Helium", desc: "Electrons on superfluid helium surface" },
};

/**
 * Hardware topology tab with architecture-specific views.
 *
 * @returns Topology tab layout.
 */
const TopologyTab = () => {
  const architecture = useExperimentStore((state) => state.architecture);
  const hwView = HARDWARE_VIEW[architecture] ?? HARDWARE_VIEW.superconducting;

  return (
    <div className="space-y-6">
      <section id="hardware" className="scroll-mt-24">
        <div className="mb-2">
          <div className="text-xs uppercase tracking-wide text-[var(--muted)]">
            {hwView.label}
          </div>
          <div className="text-sm font-semibold">{hwView.desc}</div>
        </div>
        {hwView.component}
      </section>

      <section id="nvqlink" className="scroll-mt-24">
        <div className="mb-2">
          <div className="text-xs uppercase tracking-wide text-[var(--muted)]">
            NVQLink Network
          </div>
          <div className="text-sm font-semibold">Multi-QPU interconnect</div>
        </div>
        <NVQLinkView />
      </section>

      <div className="grid grid-cols-12 gap-4 md:gap-5 xl:gap-6">
        <section
          id="control-stack"
          className="col-span-12 lg:col-span-7 xl:col-span-8 scroll-mt-24"
        >
          <div className="mb-2">
            <div className="text-xs uppercase tracking-wide text-[var(--muted)]">
              Control Stack
            </div>
            <div className="text-sm font-semibold">Hardware components</div>
          </div>
          <ControlStackDiagram />
        </section>

        <section
          id="qubit-graph"
          className="col-span-12 lg:col-span-5 xl:col-span-4 scroll-mt-24"
        >
          <div className="mb-2">
            <div className="text-xs uppercase tracking-wide text-[var(--muted)]">
              Qubit Graph
            </div>
            <div className="text-sm font-semibold">Connectivity map</div>
          </div>
          <QubitGraph />
        </section>
      </div>

      <section id="analytics" className="scroll-mt-24">
        <div className="mb-2">
          <div className="text-xs uppercase tracking-wide text-[var(--muted)]">
            Device Analytics
          </div>
          <div className="text-sm font-semibold">Call statistics and timing</div>
        </div>
        <DeviceAnalytics />
      </section>

      <section id="gpu-energy" className="scroll-mt-24">
        <div className="mb-2">
          <div className="text-xs uppercase tracking-wide text-[var(--muted)]">
            GPU & Energy
          </div>
          <div className="text-sm font-semibold">Resource utilization</div>
        </div>
        <GpuEnergyDashboard />
      </section>
    </div>
  );
};

export default TopologyTab;
