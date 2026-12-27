import { useEffect, useMemo, useState } from "react";
import Panel from "../common/Panel";
import { useExperimentStore, type ArchitectureType } from "../../stores/experimentStore";
import { ARCH_TOPOLOGY, type NVQLinkNode, type NVQLinkConnection } from "../../config/nvqlinkTopologies";
import LearnButton from "../common/LearnButton";

const NODE_COLORS: Record<NVQLinkNode["type"], string> = {
  qpu: "#76b900",
  gpu: "#00d4aa",
  switch: "#ff9500",
  host: "#8b5cf6",
  laser: "#ef4444",
  camera: "#22d3ee",
  timing: "#f59e0b",
  detector: "#84cc16",
  optics: "#a855f7",
  cryomux: "#38bdf8",
  dac: "#fb923c",
};

const STATUS_COLORS: Record<NVQLinkNode["status"], string> = {
  active: "#22c55e",
  idle: "#64748b",
  error: "#ef4444",
  offline: "#374151",
};

const LEGEND_ORDER: NVQLinkNode["type"][] = [
  "qpu",
  "gpu",
  "switch",
  "host",
  "laser",
  "timing",
  "camera",
  "detector",
  "optics",
  "cryomux",
  "dac",
];

const QPU_LABELS: Record<
  ArchitectureType,
  { nodeSuffix: string; totalLabel: string }
> = {
  superconducting: { nodeSuffix: "Q", totalLabel: "Total QPU Qubits" },
  "ion-trap": { nodeSuffix: "I", totalLabel: "Total Trapped Ions" },
  "neutral-atom": { nodeSuffix: "A", totalLabel: "Total Atom Sites" },
  photonic: { nodeSuffix: "M", totalLabel: "Total Modes" },
  "spin-qubit": { nodeSuffix: "D", totalLabel: "Total Quantum Dots" },
  "cat-qubit": { nodeSuffix: "C", totalLabel: "Total Logical Cavities" },
  "nv-center": { nodeSuffix: "NV", totalLabel: "Total NV Defects" },
  diamond: { nodeSuffix: "NV", totalLabel: "Total NV Sites (Array)" },
  topological: { nodeSuffix: "M", totalLabel: "Total Majorana Modes" },
  "electron-helium": { nodeSuffix: "E", totalLabel: "Total Electrons" },
};

/**
 * NVQLink network topology visualization.
 *
 * @returns NVQLink network view panel.
 */
const NVQLinkView = () => {
  const architecture = useExperimentStore((state) => state.architecture);
  const base = ARCH_TOPOLOGY[architecture] ?? ARCH_TOPOLOGY.superconducting;
  const qpuLabels = QPU_LABELS[architecture] ?? QPU_LABELS.superconducting;
  const [nodes, setNodes] = useState(base.nodes);
  const [connections, setConnections] = useState(base.connections);
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [hoveredConnection, setHoveredConnection] = useState<string | null>(null);

  useEffect(() => {
    setNodes(base.nodes);
    setConnections(base.connections);
    setSelectedNode(null);
  }, [base.nodes, base.connections]);

  // Simulate live metrics
  useEffect(() => {
    const interval = setInterval(() => {
      setConnections((prev) =>
        prev.map((conn) => ({
          ...conn,
          utilization: Math.max(
            0.01,
            Math.min(1, conn.utilization + (Math.random() - 0.5) * 0.15)
          ),
          latency_ns: Math.max(5, conn.latency_ns + (Math.random() - 0.5) * 8),
        }))
      );
    }, 1500);
    return () => clearInterval(interval);
  }, []);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const legendTypes = useMemo(
    () => LEGEND_ORDER.filter((type) => nodes.some((node) => node.type === type)),
    [nodes]
  );

  const selectedNodeData = selectedNode ? nodeMap.get(selectedNode) : null;
  const connectedLinks = useMemo(() => {
    if (!selectedNode) return [];
    return connections.filter(
      (c) => c.source === selectedNode || c.target === selectedNode
    );
  }, [selectedNode, connections]);

  const totalBandwidth = useMemo(
    () => connections.reduce((sum, c) => sum + c.bandwidth_gbps * c.utilization, 0),
    [connections]
  );

  const getConnectionColor = (conn: NVQLinkConnection) => {
    if (conn.utilization > 0.8) return "#ef4444";
    if (conn.utilization > 0.5) return "#f59e0b";
    if (conn.utilization > 0.2) return "#22c55e";
    return "#64748b";
  };

  return (
    <Panel title={base.title} synthetic actions={<LearnButton topic="coupling_map" />}>
      <div className="flex flex-col xl:flex-row gap-4">
        {/* Network Visualization */}
        <div className="flex-1 min-w-0 relative">
          <svg
            viewBox="0 0 750 440"
            className="w-full h-[300px] sm:h-[360px] xl:h-[420px] rounded-lg border border-[var(--border)] bg-[var(--bg)]"
          >
            {/* Grid background */}
            <defs>
              <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path
                  d="M 40 0 L 0 0 0 40"
                  fill="none"
                  stroke="var(--grid)"
                  strokeWidth="0.5"
                />
              </pattern>
              {/* Glow filter for active connections */}
              <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="3" result="coloredBlur" />
                <feMerge>
                  <feMergeNode in="coloredBlur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            <rect width="100%" height="100%" fill="url(#grid)" />

            {/* Connections */}
            {connections.map((conn) => {
              const source = nodeMap.get(conn.source);
              const target = nodeMap.get(conn.target);
              if (!source || !target) return null;

              const isHighlighted =
                hoveredConnection === `${conn.source}-${conn.target}` ||
                selectedNode === conn.source ||
                selectedNode === conn.target;

              const strokeWidth = 2 + conn.utilization * 4;
              const color = getConnectionColor(conn);

              return (
                <g
                  key={`${conn.source}-${conn.target}`}
                  onMouseEnter={() => setHoveredConnection(`${conn.source}-${conn.target}`)}
                  onMouseLeave={() => setHoveredConnection(null)}
                  style={{ cursor: "pointer" }}
                >
                  <line
                    x1={source.x + 40}
                    y1={source.y + 25}
                    x2={target.x}
                    y2={target.y + 25}
                    stroke={color}
                    strokeWidth={strokeWidth}
                    opacity={isHighlighted ? 1 : 0.5}
                    filter={isHighlighted && conn.utilization > 0.5 ? "url(#glow)" : undefined}
                  />
                  {/* Animated data flow particles */}
                  {conn.utilization > 0.2 && (
                    <circle r="3" fill={color}>
                      <animateMotion
                        dur={`${1 / conn.utilization}s`}
                        repeatCount="indefinite"
                        path={`M${source.x + 40},${source.y + 25} L${target.x},${target.y + 25}`}
                      />
                    </circle>
                  )}
                  {/* Utilization label */}
                  {isHighlighted && (
                    <text
                      x={(source.x + 40 + target.x) / 2}
                      y={(source.y + target.y) / 2 + 25 - 10}
                      fill={color}
                      fontSize="10"
                      textAnchor="middle"
                      fontFamily="monospace"
                    >
                      {(conn.utilization * 100).toFixed(0)}% · {conn.latency_ns.toFixed(0)}ns
                    </text>
                  )}
                </g>
              );
            })}

            {/* Nodes */}
            {nodes.map((node) => {
              const isSelected = selectedNode === node.id;
              const baseColor = NODE_COLORS[node.type];
              const statusColor = STATUS_COLORS[node.status];

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onClick={() => setSelectedNode(isSelected ? null : node.id)}
                  style={{ cursor: "pointer" }}
                >
                  {/* Node body */}
                  <rect
                    width="80"
                    height="50"
                    rx="6"
                    fill={baseColor}
                    opacity={isSelected ? 1 : 0.85}
                    stroke={isSelected ? "#fff" : baseColor}
                    strokeWidth={isSelected ? 3 : 1}
                    filter={isSelected ? "url(#glow)" : undefined}
                  />
                  {/* Status indicator */}
                  <circle cx="70" cy="10" r="5" fill={statusColor} />
                  {/* Node label */}
                  <text
                    x="40"
                    y="22"
                    fill="#000"
                    fontSize="11"
                    fontWeight="bold"
                    textAnchor="middle"
                    fontFamily="system-ui"
                  >
                    {node.name}
                  </text>
                  {/* Type/info label */}
                  <text
                    x="40"
                    y="38"
                    fill="rgba(0,0,0,0.7)"
                    fontSize="9"
                    textAnchor="middle"
                    fontFamily="monospace"
                  >
                    {node.type === "qpu" && `${node.qubits}${qpuLabels.nodeSuffix}`}
                    {node.type === "gpu" && node.model}
                    {node.type === "switch" && `${node.bandwidth_gbps}Gb/s`}
                    {node.type === "host" && "CUDA-Q"}
                  </text>
                </g>
              );
            })}

            {/* Legend */}
            <g transform="translate(10, 390)">
              {legendTypes.map((type, i) => (
                <g key={type} transform={`translate(${i * 95}, 0)`}>
                  <rect width="12" height="12" fill={NODE_COLORS[type]} rx="2" />
                  <text x="16" y="10" fill="var(--muted)" fontSize="10" fontFamily="system-ui">
                    {type.toUpperCase()}
                  </text>
                </g>
              ))}
            </g>
          </svg>
        </div>

        {/* Stats Panel */}
        <div className="w-full xl:w-56 space-y-3 text-xs">
          <div className="rounded-md border border-[var(--border)] p-3 bg-[var(--panel)]">
            <div className="text-[var(--text)] font-semibold mb-2">Network Overview</div>
            <div className="space-y-1.5 text-[var(--muted)]">
              <div className="flex justify-between">
                <span>Active Nodes</span>
                <span className="font-mono text-[var(--accent)]">
                  {nodes.filter((n) => n.status === "active").length}/{nodes.length}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Total Links</span>
                <span className="font-mono">{connections.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Bandwidth Used</span>
                <span className="font-mono text-[var(--text)]">{totalBandwidth.toFixed(0)} Gb/s</span>
              </div>
              <div className="flex justify-between">
                <span>{qpuLabels.totalLabel}</span>
                <span className="font-mono">
                  {nodes.filter((n) => n.type === "qpu").reduce((s, n) => s + (n.qubits || 0), 0)}
                </span>
              </div>
            </div>
          </div>

          {selectedNodeData && (
            <div className="rounded-md border border-[var(--border)] p-3 bg-[var(--panel)]">
              <div
                className="font-semibold mb-2"
                style={{ color: NODE_COLORS[selectedNodeData.type] }}
              >
                {selectedNodeData.name}
              </div>
              <div className="space-y-1 text-[var(--muted)]">
                <div className="flex justify-between">
                  <span>Type</span>
                  <span className="font-mono uppercase">{selectedNodeData.type}</span>
                </div>
                <div className="flex justify-between">
                  <span>Status</span>
                  <span
                    className="font-mono capitalize"
                    style={{ color: STATUS_COLORS[selectedNodeData.status] }}
                  >
                    {selectedNodeData.status}
                  </span>
                </div>
                {selectedNodeData.qubits && (
                  <div className="flex justify-between">
                    <span>Qubits</span>
                    <span className="font-mono">{selectedNodeData.qubits}</span>
                  </div>
                )}
                {selectedNodeData.model && (
                  <div className="flex justify-between">
                    <span>Model</span>
                    <span className="font-mono">{selectedNodeData.model}</span>
                  </div>
                )}
                <div className="border-t border-[var(--border)] pt-2 mt-2">
                  <div className="text-[10px] text-[var(--muted)] mb-1">Connected Links</div>
                  {connectedLinks.map((link) => {
                    const other =
                      link.source === selectedNode ? link.target : link.source;
                    const otherNode = nodeMap.get(other);
                    return (
                      <div
                        key={`${link.source}-${link.target}`}
                        className="flex justify-between text-[10px]"
                      >
                        <span>→ {otherNode?.name}</span>
                        <span
                          className="font-mono"
                          style={{ color: getConnectionColor(link) }}
                        >
                          {(link.utilization * 100).toFixed(0)}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div className="rounded-md border border-[var(--border)] p-3 bg-[var(--panel)]">
            <div className="text-[var(--text)] font-semibold mb-2">Link Health</div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: "#22c55e" }}
                />
                <span className="text-[var(--muted)]">Normal (&lt;50%)</span>
                <span className="ml-auto font-mono text-[var(--text)]">
                  {connections.filter((c) => c.utilization <= 0.5).length}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: "#f59e0b" }}
                />
                <span className="text-[var(--muted)]">Busy (50-80%)</span>
                <span className="ml-auto font-mono text-[var(--text)]">
                  {connections.filter((c) => c.utilization > 0.5 && c.utilization <= 0.8).length}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: "#ef4444" }}
                />
                <span className="text-[var(--muted)]">Congested (&gt;80%)</span>
                <span className="ml-auto font-mono text-[var(--text)]">
                  {connections.filter((c) => c.utilization > 0.8).length}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Panel>
  );
};

export default NVQLinkView;
