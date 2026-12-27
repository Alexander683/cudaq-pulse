import { lazy, Suspense, useState } from "react";
import ScheduleTimeline from "./ScheduleTimeline";
import WaveformViewer from "./WaveformViewer";
import ControlPanel from "./ControlPanel";
import CircuitView from "./CircuitView";
import QecMonitor from "../acquisition/QecMonitor";
import SectionHeader from "../common/SectionHeader";
import BlochSphere from "../acquisition/BlochSphere";
import PopulationMonitor from "../acquisition/PopulationMonitor";
import { getArchitectureInfo } from "../../config/architectureRegistry";
import { useExperimentStore } from "../../stores/experimentStore";

const READOUT_COMPONENTS: Record<
  string,
  React.LazyExoticComponent<React.ComponentType<object>>
> = {
  superconducting: lazy(() => import("../acquisition/IQScatterPlot")),
  "ion-trap": lazy(() => import("../acquisition/IonImageryView")),
  "neutral-atom": lazy(() => import("../acquisition/FluorescenceImaging")),
  photonic: lazy(() => import("../acquisition/PhotonDetection")),
  "spin-qubit": lazy(() => import("../acquisition/RfReflectometryView")),
  "cat-qubit": lazy(() => import("../acquisition/CavityReadoutView")),
  "nv-center": lazy(() => import("../acquisition/PLReadoutView")),
  diamond: lazy(() => import("../acquisition/DiamondReadoutView")),
  topological: lazy(() => import("../acquisition/MajoranaReadoutView")),
  "electron-helium": lazy(() => import("../acquisition/HeliumReadoutView")),
};

const ReadoutFallback = () => (
  <div className="min-h-[260px] rounded-lg border border-[var(--border)] bg-[var(--panel)] animate-pulse" />
);

const ExperimentTab = () => {
  const architecture = useExperimentStore((s) => s.architecture);
  const archInfo = getArchitectureInfo(architecture);
  const [diagnosticTab, setDiagnosticTab] = useState<"qec-live" | "circuit">("qec-live");
  const ReadoutComponent =
    READOUT_COMPONENTS[architecture] ?? READOUT_COMPONENTS.superconducting;

  return (
    <div className="space-y-6">
      <div className="mb-4">
        <h1 className="text-lg font-black tracking-tight">Experiment</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">Run pulse schedules, observe real-time readout, and monitor qubit state evolution.</p>
      </div>

      <div className="grid grid-cols-12 gap-4 md:gap-5 xl:gap-6">
        <section id="run" className="col-span-12 lg:col-span-4 scroll-mt-24">
          <SectionHeader label="Run Control" title="Launch and monitor execution" />
          <ControlPanel />
        </section>

        <section id="schedule" className="col-span-12 lg:col-span-8 scroll-mt-24">
          <SectionHeader label="Schedule" title="Inspect pulse segments" />
          <ScheduleTimeline />
        </section>
      </div>

      <section id="waveforms" className="scroll-mt-24">
        <SectionHeader label="Waveforms" title="I/Q envelope playback" />
        <WaveformViewer />
      </section>

      <section id="readout" className="scroll-mt-24">
        <SectionHeader
          label={archInfo.readoutTitle}
          title={archInfo.readoutLabel}
        />
        <Suspense fallback={<ReadoutFallback />}>
          <ReadoutComponent />
        </Suspense>
      </section>

      {archInfo.hasSideBySideReadout ? (
        <div className="grid grid-cols-12 gap-4 md:gap-5 xl:gap-6">
          <section id="state" className="col-span-12 lg:col-span-7 scroll-mt-24">
            <SectionHeader label="State" title="Population and Bloch sphere" />
            <PopulationMonitor />
          </section>
          <section className="col-span-12 lg:col-span-5 scroll-mt-24">
            <SectionHeader label="Bloch Sphere" title="State vector evolution" />
            <BlochSphere />
          </section>
        </div>
      ) : (
        <section id="state" className="scroll-mt-24">
          <SectionHeader label="State" title="Population and Bloch sphere" />
          <BlochSphere />
        </section>
      )}

      <section id="diagnostics" className="scroll-mt-24">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <SectionHeader label="Diagnostics" title="QEC monitoring and circuit view" />
          <div className="flex items-center gap-2 text-xs">
            {([
              { id: "qec-live" as const, label: "QEC Live" },
              { id: "circuit" as const, label: "Circuit" },
            ]).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDiagnosticTab(tab.id)}
                className={`rounded-md px-3 py-1.5 transition ${
                  diagnosticTab === tab.id
                    ? "bg-[var(--accent)]/15 text-[var(--accent)]"
                    : "text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {diagnosticTab === "qec-live" && <QecMonitor />}
        {diagnosticTab === "circuit" && <CircuitView />}
      </section>
    </div>
  );
};

export default ExperimentTab;
