import SectionHeader from "../common/SectionHeader";
import LearnButton from "../common/LearnButton";
import { useControllerStore } from "../../stores/controllerStore";
import ControllerToolbar from "./ControllerToolbar";
import ProgramOverviewPanel from "./ProgramOverviewPanel";
import PulseTimelinePanel from "./PulseTimelinePanel";
import QubicBoardView from "./QubicBoardView";
import ProcessorCoreView from "./ProcessorCoreView";
import QbloxClusterView from "./QbloxClusterView";
import SequencerCoreView from "./SequencerCoreView";
import RegisterInspector from "./RegisterInspector";
import InstructionListPanel from "./InstructionListPanel";
import EnvelopeMemoryPanel from "./EnvelopeMemoryPanel";

const ControllerTab = () => {
  const backendType = useControllerStore((s) => s.backendType);
  const isQblox = backendType === "qblox";

  return (
    <div className="space-y-6">
      <div className="mb-4">
        <h1 className="text-lg font-black tracking-tight">Controller</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {isQblox
            ? "Interactive Qblox Cluster visualization. Step through Q1ASM execution, inspect sequencer registers, view waveform memory, and watch pulse generation."
            : "Interactive QubiC quantum controller visualization. Step through instruction execution, inspect registers, view waveform memory, and watch pulse generation."}
        </p>
      </div>

      <div className="sticky top-14 z-10">
        <ControllerToolbar />
      </div>

      <section id="program" className="scroll-mt-24">
        <div className="flex items-center gap-2 mb-2">
          <SectionHeader label="Program" title={isQblox ? "Loaded Q1ASM program overview" : "Loaded quantum program overview"} />
          <LearnButton topic="pulse_schedule" />
        </div>
        <ProgramOverviewPanel />
      </section>

      <section id="pulse-timeline" className="scroll-mt-24">
        <div className="flex items-center gap-2 mb-2">
          <SectionHeader label="Pulse Timeline" title="Time-domain pulse schedule visualization" />
          <LearnButton topic="pulse_schedule" />
        </div>
        <PulseTimelinePanel />
      </section>

      <section id="board" className="scroll-mt-24">
        <div className="flex items-center gap-2 mb-2">
          <SectionHeader
            label={isQblox ? "Cluster View" : "Board View"}
            title={isQblox ? "Qblox Cluster with module slots" : "QubiC RFSoC controller board"}
          />
          <LearnButton topic={isQblox ? "qblox_cluster" : "qubic_controller"} />
        </div>
        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] overflow-hidden">
          {isQblox ? <QbloxClusterView /> : <QubicBoardView />}
        </div>
      </section>

      <section id="core" className="scroll-mt-24">
        <div className="flex items-center gap-2 mb-2">
          <SectionHeader
            label={isQblox ? "Sequencer View" : "Core View"}
            title={isQblox ? "Q1 dual-pipeline sequencer diagram" : "Processor core block diagram"}
          />
          <LearnButton topic={isQblox ? "q1asm" : "qubic_isa"} />
        </div>
        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] overflow-hidden">
          {isQblox ? <SequencerCoreView /> : <ProcessorCoreView />}
        </div>
      </section>

      <div className="grid grid-cols-12 gap-4 md:gap-5 xl:gap-6">
        <section id="registers" className="col-span-12 lg:col-span-5 scroll-mt-24">
          <div className="flex items-center gap-2 mb-2">
            <SectionHeader label="Registers" title={isQblox ? "Sequencer registers R0-R63" : "Register file and processor status"} />
            <LearnButton topic="register_file" />
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-4">
            <RegisterInspector />
          </div>
        </section>

        <section id="instructions" className="col-span-12 lg:col-span-7 scroll-mt-24">
          <div className="flex items-center gap-2 mb-2">
            <SectionHeader label="Instructions" title={isQblox ? "Q1ASM instruction listing" : "Instruction memory listing"} />
            <LearnButton topic="instruction_memory" />
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-4">
            <InstructionListPanel />
          </div>
        </section>
      </div>

      <section id="envelopes" className="scroll-mt-24">
        <div className="flex items-center gap-2 mb-2">
          <SectionHeader label={isQblox ? "Waveforms" : "Envelopes"} title={isQblox ? "Waveform memory per sequencer" : "Waveform envelope memory"} />
          <LearnButton topic="envelope_memory" />
        </div>
        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-4">
          <EnvelopeMemoryPanel />
        </div>
      </section>
    </div>
  );
};

export default ControllerTab;
