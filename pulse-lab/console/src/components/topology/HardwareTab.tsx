import type { ReactNode } from "react";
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
import SectionHeader from "../common/SectionHeader";
import CollapsibleSection from "../common/CollapsibleSection";
import { getArchitectureInfo } from "../../config/architectureRegistry";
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

const HardwareTab = ({ actions }: { actions?: ReactNode }) => {
  const architecture = useExperimentStore((state) => state.architecture);
  const hwView = HARDWARE_VIEW[architecture] ?? HARDWARE_VIEW.superconducting;
  const archInfo = getArchitectureInfo(architecture);

  return (
    <div className="space-y-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <h1 className="text-lg font-black tracking-tight">Hardware</h1>
        {actions}
      </div>

      <section id="hardware" className="scroll-mt-24">
        <SectionHeader label={archInfo.hardwareLabel} title={archInfo.hardwareDesc} />
        {hwView.component}
      </section>

      <div className="grid grid-cols-12 gap-4 md:gap-5 xl:gap-6">
        <section id="control-stack" className="col-span-12 lg:col-span-7 scroll-mt-24">
          <SectionHeader label="Control Stack" title="Hardware components" />
          <ControlStackDiagram />
        </section>
        <section id="qubit-graph" className="col-span-12 lg:col-span-5 scroll-mt-24">
          <SectionHeader label="Qubit Graph" title="Connectivity map" />
          <QubitGraph />
        </section>
      </div>

      <section id="nvqlink" className="scroll-mt-24">
        <CollapsibleSection title="NVQLink Network">
          <NVQLinkView />
        </CollapsibleSection>
      </section>

      <section id="advanced-lab" className="scroll-mt-24">
        <CollapsibleSection title="Advanced Lab">
          <div className="space-y-6">
            <DeviceAnalytics />
            <GpuEnergyDashboard />
          </div>
        </CollapsibleSection>
      </section>
    </div>
  );
};

export default HardwareTab;
