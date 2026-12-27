import { useState } from "react";
import Panel from "../common/Panel";

interface SettingSection {
  id: string;
  title: string;
  description: string;
  status: "available" | "coming-soon" | "experimental";
  icon: string;
}

const SETTING_SECTIONS: SettingSection[] = [
  {
    id: "data-upload",
    title: "Custom Data Upload",
    description:
      "Upload your own measurement data, detection events, or Stim circuit files for analysis.",
    status: "coming-soon",
    icon: "📁",
  },
  {
    id: "qpu-topology",
    title: "QPU Topology Configuration",
    description:
      "Reconfigure the QPU connectivity graph and control parameters. Generates CUDA-Q code.",
    status: "coming-soon",
    icon: "🔧",
  },
  {
    id: "network-topology",
    title: "NVQLink Network Configuration",
    description:
      "Define multi-QPU network topology and interconnects for distributed quantum computing.",
    status: "coming-soon",
    icon: "🌐",
  },
  {
    id: "pulse-library",
    title: "Pulse Library Management",
    description:
      "Import, export, and manage custom pulse definitions for cudaq::pulse.",
    status: "coming-soon",
    icon: "📊",
  },
  {
    id: "decoder-config",
    title: "Decoder Configuration",
    description:
      "Configure QEC decoder parameters, thresholds, and GPU acceleration settings.",
    status: "coming-soon",
    icon: "⚙️",
  },
  {
    id: "export-config",
    title: "Export & Code Generation",
    description:
      "Export experiment configurations as CUDA-Q code, Stim circuits, or JSON.",
    status: "coming-soon",
    icon: "💾",
  },
];

const STATUS_BADGES: Record<SettingSection["status"], { label: string; color: string }> = {
  available: { label: "Available", color: "#22c55e" },
  "coming-soon": { label: "Coming Soon", color: "#f59e0b" },
  experimental: { label: "Experimental", color: "#8b5cf6" },
};

/**
 * Settings tab for advanced configuration options.
 *
 * @returns Settings tab layout.
 */
const SettingsTab = () => {
  const [expandedSection, setExpandedSection] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      {/* Header */}
      <section>
        <div className="mb-4">
          <div className="text-xs uppercase tracking-wide text-[var(--muted)]">
            Advanced Configuration
          </div>
          <div className="text-sm font-semibold">
            Customize QPU topology, upload data, and configure settings
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]/50 p-4">
          <div className="flex items-start gap-3">
            <div className="text-2xl">🚧</div>
            <div>
              <div className="text-sm font-semibold text-[var(--text)]">
                Settings Module Under Development
              </div>
              <p className="text-xs text-[var(--muted)] mt-1">
                These advanced configuration options are planned for future releases. They will
                enable deep customization of the QPU topology, network configuration, and
                integration with CUDA-Q code generation.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Settings Sections */}
      <section className="scroll-mt-24">
        <div className="mb-2">
          <div className="text-xs uppercase tracking-wide text-[var(--muted)]">
            Configuration Options
          </div>
          <div className="text-sm font-semibold">Planned features and capabilities</div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {SETTING_SECTIONS.map((section) => {
            const badge = STATUS_BADGES[section.status];
            const isExpanded = expandedSection === section.id;

            return (
              <div
                key={section.id}
                className={`rounded-lg border transition-all cursor-pointer ${
                  isExpanded
                    ? "border-[var(--accent)] bg-[var(--accent)]/5"
                    : "border-[var(--border)] hover:border-[var(--accent)]/50"
                }`}
                onClick={() => setExpandedSection(isExpanded ? null : section.id)}
              >
                <div className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">{section.icon}</span>
                      <div>
                        <div className="text-sm font-semibold text-[var(--text)]">
                          {section.title}
                        </div>
                        <span
                          className="inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-medium"
                          style={{
                            backgroundColor: badge.color + "20",
                            color: badge.color,
                          }}
                        >
                          {badge.label}
                        </span>
                      </div>
                    </div>
                    <span className="text-[var(--muted)] text-lg">
                      {isExpanded ? "−" : "+"}
                    </span>
                  </div>

                  <p className="text-xs text-[var(--muted)] mt-3">{section.description}</p>

                  {isExpanded && (
                    <div className="mt-4 pt-4 border-t border-[var(--border)]">
                      <div className="text-xs text-[var(--muted)]">
                        This feature is planned for a future release. Check back soon for updates.
                      </div>
                      <button
                        className="mt-3 px-4 py-2 rounded text-xs font-semibold border border-[var(--border)] text-[var(--muted)] cursor-not-allowed opacity-50"
                        disabled
                      >
                        Configure →
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Current Configuration Summary */}
      <section className="scroll-mt-24">
        <div className="mb-2">
          <div className="text-xs uppercase tracking-wide text-[var(--muted)]">
            Current Configuration
          </div>
          <div className="text-sm font-semibold">Active settings</div>
        </div>

        <Panel title="Active Configuration">
          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-md border border-[var(--border)] p-3 bg-[var(--bg)]">
              <div className="text-[10px] text-[var(--muted)] uppercase">Architecture</div>
              <div className="text-sm font-semibold text-[var(--text)] mt-1">Superconducting</div>
              <div className="text-[10px] text-[var(--muted)]">Transmon Qubits</div>
            </div>

            <div className="rounded-md border border-[var(--border)] p-3 bg-[var(--bg)]">
              <div className="text-[10px] text-[var(--muted)] uppercase">Backend</div>
              <div className="text-sm font-semibold text-[var(--text)] mt-1">CUDA-Q Pulse</div>
              <div className="text-[10px] text-[var(--muted)]">Simulation Mode</div>
            </div>
          </div>
        </Panel>
      </section>

      {/* API & Integration */}
      <section className="scroll-mt-24">
        <div className="mb-2">
          <div className="text-xs uppercase tracking-wide text-[var(--muted)]">
            API & Integration
          </div>
          <div className="text-sm font-semibold">Connection status and endpoints</div>
        </div>

        <Panel title="Integration Status">
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 rounded-md border border-[var(--border)] bg-[var(--bg)]">
              <div className="flex items-center gap-3">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-500 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                </span>
                <div>
                  <div className="text-sm font-medium">REST API</div>
                  <div className="text-[10px] text-[var(--muted)]">
                    http://localhost:8080/api
                  </div>
                </div>
              </div>
              <span className="text-xs text-green-400">Connected</span>
            </div>

            <div className="flex items-center justify-between p-3 rounded-md border border-[var(--border)] bg-[var(--bg)]">
              <div className="flex items-center gap-3">
                <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                <div>
                  <div className="text-sm font-medium">CUDA-Q Runtime</div>
                  <div className="text-[10px] text-[var(--muted)]">
                    cudaq::pulse integration
                  </div>
                </div>
              </div>
              <span className="text-xs text-amber-400">Simulation Only</span>
            </div>
          </div>
        </Panel>
      </section>
    </div>
  );
};

export default SettingsTab;



