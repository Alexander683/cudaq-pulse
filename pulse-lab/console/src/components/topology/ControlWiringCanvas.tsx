// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from "react";
import ReactFlow, {
  Background, BackgroundVariant, Handle, MarkerType, Position, useNodesInitialized, useReactFlow,
  type Edge, type Node, type NodeProps, type OnNodesChange, type ReactFlowInstance, type XYPosition,
} from "reactflow";
import "reactflow/dist/style.css";
import "./controlWiring.css";
import { Field, controlButton, controlInput, controlMuted } from "./ControlCompositionFields";
import { lineLabels, partFields, partKinds, type Composition, type Part, type PartKind } from "./controlComposition";
import { applyConnection, carrierNode, connectionIntent, lineEnds, partNode, wireEnds, wiringPort, type WiringSelection } from "./controlWiring";

type Port = {
  id: string; label: string; type: "source" | "target"; position: Position; offset: string;
  signal: "drive" | "readout" | "feedback" | "reference";
};
type NodeData = { title: string; role: string; tone: string; ports: Port[]; note?: string; carrier?: number };
type EdgeData = WiringSelection;

const analogPorts: Record<string, Port[]> = {
  Output: [
    { id: wiringPort.analogOut, label: "Signal out", type: "source", position: Position.Right, offset: "52%", signal: "drive" },
    { id: wiringPort.feedbackIn, label: "Feedback in", type: "target", position: Position.Bottom, offset: "25%", signal: "feedback" },
  ],
  Input: [
    { id: wiringPort.returnIn, label: "Return in", type: "target", position: Position.Left, offset: "52%", signal: "readout" },
    { id: wiringPort.feedbackOut, label: "Feedback out", type: "source", position: Position.Bottom, offset: "53%", signal: "feedback" },
  ],
  Sequencer: [
    { id: wiringPort.feedbackIn, label: "Feedback in", type: "target", position: Position.Bottom, offset: "54%", signal: "feedback" },
  ],
  Discriminator: [
    { id: wiringPort.feedbackOut, label: "Feedback out", type: "source", position: Position.Bottom, offset: "55%", signal: "feedback" },
  ],
};
const carrierPorts: Port[] = [
  { id: wiringPort.drive, label: "Drive", type: "target", position: Position.Left, offset: "49%", signal: "drive" },
  { id: wiringPort.probe, label: "Probe", type: "target", position: Position.Left, offset: "76%", signal: "readout" },
  { id: wiringPort.returnOut, label: "Return", type: "source", position: Position.Right, offset: "68%", signal: "readout" },
];
const referencePorts: Port[] = [
  { id: wiringPort.referenceOut, label: "Provides component", type: "source", position: Position.Right, offset: "80%", signal: "reference" },
  { id: wiringPort.referenceIn, label: "Uses component", type: "target", position: Position.Left, offset: "29%", signal: "reference" },
];
const fitOptions = { padding: 0.14, maxZoom: 1 };
const portColors = {
  drive: "var(--accent)", readout: "var(--accent-2)", feedback: "var(--control-feedback)", reference: "var(--muted)",
};
const dragType = "application/x-pulse-electronics";

function WiringNode({ data, selected, isConnectable }: NodeProps<NodeData>) {
  const carrier = data.carrier !== undefined;
  return <div className={`control-wiring__node control-wiring__node--${data.tone}${selected ? " is-selected" : ""}`}>
    <div className="control-wiring__role">{data.role}</div>
    <div className="control-wiring__name" title={data.title}>{data.title}</div>
    {data.note && <div className="control-wiring__note" title={data.note}>{data.note}</div>}
    {carrier && <><span className="control-wiring__port-label control-wiring__port-label--drive">Drive</span>
      <span className="control-wiring__port-label control-wiring__port-label--probe">Probe</span>
      <span className="control-wiring__port-label control-wiring__port-label--return">Return</span></>}
    {data.ports.map(port => {
      const horizontalSide = port.position === Position.Right || port.position === Position.Left;
      const style = { "--port-color": portColors[port.signal], [horizontalSide ? "top" : "left"]: port.offset } as CSSProperties;
      return <Handle className={`control-wiring__port${port.signal === "reference" ? " control-wiring__port--reference" : ""}`}
        key={port.id} id={port.id} style={style} type={port.type} position={port.position}
        title={port.label} aria-label={port.label} isConnectable={isConnectable && port.signal !== "reference"} />;
    })}
  </div>;
}

const nodeTypes = { wiring: WiringNode };

function FitAddedNodes({ request }: { request: number }) {
  const initialized = useNodesInitialized();
  const { fitView } = useReactFlow();
  const fitted = useRef(0);
  useEffect(() => {
    if (initialized && request !== fitted.current) {
      fitted.current = request;
      void fitView(fitOptions);
    }
  }, [initialized, request, fitView]);
  return null;
}

function partNote(part: Part) {
  for (const [name, unit] of [["rate_ghz", "GHz"], ["clock_ghz", "GHz"], ["ghz", "GHz"], ["latency_ns", "ns"], ["delay_ns", "ns"]]) {
    const value = part.fields[name];
    if (typeof value === "number") return `${value} ${unit}`;
  }
  return typeof part.fields.sequencer === "string" ? part.fields.sequencer : undefined;
}

function partTone(part: Part) {
  if (part.kind === "Output") return "drive";
  if (part.kind === "Input") return "readout";
  return part.kind === "Sequencer" || part.kind === "Discriminator" ? "feedback" : "component";
}

function edgeStyle(signal: keyof typeof portColors, caption: string, compact: boolean) {
  const color = portColors[signal];
  const reference = signal === "reference";
  return {
    type: "smoothstep" as const, label: reference ? undefined : caption, ariaLabel: caption,
    interactionWidth: 20, labelShowBg: true, labelBgPadding: [4, 3] as [number, number], labelBgBorderRadius: 4,
    labelBgStyle: { fill: "var(--bg)" }, labelStyle: { fill: "var(--text)", fontSize: 11, fontWeight: 550 },
    style: { stroke: color, strokeWidth: reference ? 1.2 : 1.9, opacity: reference ? 0.48 : 1,
      ...(reference || signal === "feedback" ? { strokeDasharray: reference ? "2 5" : "7 4" } : {}) },
    ...(signal === "feedback" ? { pathOptions: { offset: compact ? 24 : 132, borderRadius: 8 } } : {}),
    ...(reference ? {} : { markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 } }),
  };
}

function allCarriers(document: Composition, known: number[], manual: number[]) {
  const fromLines = document.lines.flatMap(line => line.carrier === null ? [] : [line.carrier]);
  const selected = [...new Set([...fromLines, ...manual])];
  return (selected.length ? selected : [known[0] ?? 0]).sort((left, right) => left - right);
}

function graph(document: Composition, carriers: number[], showParts: boolean, positions: Record<string, XYPosition>,
  compact: boolean, selection?: WiringSelection) {
  const active = new Set(document.wires.flatMap(wire => [wire.source, wire.target]));
  const outputs = document.parts.filter(part => part.kind === "Output");
  const inputs = document.parts.filter(part => part.kind === "Input");
  const control = document.parts.filter(part => part.kind === "Sequencer" || (part.kind === "Discriminator" && active.has(part.id)));
  const main = [...control, ...outputs, ...inputs];
  const support = showParts ? document.parts.filter(part => !main.includes(part)) : [];
  const compactBottom = Math.max(outputs.length, carriers.length) * 112 + 36;
  const supportY = compact ? compactBottom + Math.max(control.length, inputs.length) * 112 + 28
    : Math.max(245, Math.max(control.length, outputs.length, carriers.length, inputs.length) * 112 + 30);
  function rack(parts: Part[], x: number, offsetY = 0): Node<NodeData>[] {
    return parts.map((part, index) => partAsNode(part, { x, y: index * 112 + offsetY }));
  }
  function partAsNode(part: Part, placement: XYPosition): Node<NodeData> {
    const id = partNode(part.id);
    return {
      id, type: "wiring", position: positions[id] ?? placement,
      selected: selection?.kind === "parts" && selection.id === part.id, ariaLabel: `${part.kind} ${part.id}`,
      data: { title: part.id, role: part.kind, tone: partTone(part), note: partNote(part),
        ports: [...(analogPorts[part.kind] ?? []), ...(showParts ? referencePorts : [])] },
    };
  }
  const nodes = [
    ...rack(control, 0, compact ? compactBottom : 0),
    ...rack(outputs, compact ? 0 : 224), ...rack(inputs, compact ? 208 : 740, compact ? compactBottom : 0),
    ...carriers.map((carrier, index): Node<NodeData> => ({
      id: carrierNode(carrier), type: "wiring", position: positions[carrierNode(carrier)]
        ?? { x: compact ? 208 : 476, y: index * 112 + (compact ? 14 : 0) },
      ariaLabel: `Carrier ${carrier}`,
      data: { title: `Carrier ${carrier}`, role: "QPU", tone: "carrier", ports: carrierPorts, carrier },
    })),
    ...support.map((part, index) => partAsNode(part, {
      x: (index % (compact ? 2 : 4)) * (compact ? 208 : 224), y: supportY + Math.floor(index / (compact ? 2 : 4)) * 102,
    })),
  ];
  const visible = new Set(nodes.map(node => node.id));
  const edges: Edge<EdgeData>[] = [];
  function add(ends: ReturnType<typeof lineEnds>, signal: keyof typeof portColors, caption: string, type: WiringSelection, edgeId: string) {
    if (!ends || !visible.has(ends[0].node) || !visible.has(ends[1].node)) return;
    const [source, target] = ends;
    const selected = type.kind === selection?.kind && type.id === selection.id;
    edges.push({ ...edgeStyle(signal, caption, compact), id: edgeId, data: type, selected,
      source: source.node, sourceHandle: source.handle, target: target.node, targetHandle: target.handle,
      ...(selected ? { zIndex: 1 } : {}) });
  }
  for (const line of document.lines) {
    add(lineEnds(line), line.kind === "drive" ? "drive" : "readout",
      !compact && line.stages.length ? `${lineLabels[line.kind]} · ${line.stages.join(" / ")}` : lineLabels[line.kind],
      { kind: "lines", id: line.id }, `line:${line.id}`);
  }
  for (const wire of document.wires) {
    add(wireEnds(wire), "feedback", !compact && wire.via ? `Feedback · ${wire.via}` : "Feedback",
      { kind: "wires", id: wire.id }, `wire:${wire.id}`);
  }
  if (showParts) for (const part of document.parts) {
    for (const field of partFields[part.kind]) {
      if (field.type !== "ref" && field.type !== "refs") continue;
      const value = part.fields[field.name];
      const ids = typeof value === "string" ? [value] : Array.isArray(value) ? value : [];
      ids.forEach((id, index) => {
        if (typeof id !== "string") return;
        add([{ node: partNode(id), handle: wiringPort.referenceOut }, { node: partNode(part.id), handle: wiringPort.referenceIn }],
          "reference", `${part.id} uses ${id}`, { kind: "parts", id: part.id }, `reference:${part.id}:${field.name}:${index}`);
      });
    }
  }
  return { nodes, edges };
}

export default function ControlWiringCanvas({ document, knownCarriers, selection, busy, onAddPart, onSelect, onCarrier, onConnect }: {
  document: Composition; knownCarriers: number[]; selection?: WiringSelection; busy: boolean;
  onAddPart: (kind: PartKind) => string; onSelect: (selection: WiringSelection) => void;
  onCarrier: (carrier: number) => void; onConnect: (document: Composition, selection: WiringSelection) => void;
}) {
  const [positions, setPositions] = useState<{ compact: Record<string, XYPosition>; wide: Record<string, XYPosition> }>({ compact: {}, wide: {} });
  const [showParts, setShowParts] = useState(false);
  const [kind, setKind] = useState<PartKind>("Sequencer");
  const [newCarrier, setNewCarrier] = useState("");
  const [extraCarriers, setExtraCarriers] = useState<number[]>([]);
  const [activePort, setActivePort] = useState("");
  const [fitRequest, setFitRequest] = useState(0);
  const [compact, setCompact] = useState(() => window.innerWidth < 640);
  const arrangement = compact ? "compact" : "wide";
  const holder = useRef<HTMLDivElement>(null);
  const lastCompact = useRef(compact);
  const flow = useRef<ReactFlowInstance<NodeData, EdgeData>>();
  const carriers = useMemo(() => allCarriers(document, knownCarriers, extraCarriers), [document, knownCarriers, extraCarriers]);
  const { nodes, edges } = useMemo(() => graph(document, carriers, showParts, positions[arrangement], compact, selection),
    [document, carriers, showParts, positions, arrangement, compact, selection]);
  const addedCarrier = newCarrier.trim() ? Number(newCarrier) : NaN;
  const canAddCarrier = Number.isSafeInteger(addedCarrier) && addedCarrier >= 0 && !carriers.includes(addedCarrier);

  useEffect(() => {
    if (!holder.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      const narrow = width < 540;
      if (width > 0 && narrow !== lastCompact.current) {
        lastCompact.current = narrow;
        setCompact(narrow);
        setFitRequest(request => request + 1);
      }
    });
    observer.observe(holder.current);
    return () => { observer.disconnect(); };
  }, []);

  function position(newPositions: Record<string, XYPosition>) {
    setPositions(previous => ({ ...previous, [arrangement]: { ...previous[arrangement], ...newPositions } }));
  }

  const onNodesChange: OnNodesChange = changes => {
    const moved = changes.flatMap(change => change.type === "position" && change.position ? [[change.id, change.position] as const] : []);
    if (moved.length) position(Object.fromEntries(moved));
  };

  function addPart(kind: PartKind, at?: XYPosition) {
    const id = onAddPart(kind);
    if (kind !== "Sequencer" && kind !== "Input" && kind !== "Output") setShowParts(true);
    if (at) position({ [partNode(id)]: at });
    else setFitRequest(request => request + 1);
  }

  function startDrag(event: DragEvent<HTMLButtonElement>) {
    event.dataTransfer.setData(dragType, kind);
    event.dataTransfer.effectAllowed = "copy";
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    if (busy || !flow.current) return;
    const carried = partKinds.find(kind => kind === event.dataTransfer.getData(dragType));
    if (!carried) return;
    event.preventDefault();
    const at = flow.current.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    addPart(carried, at);
  }

  return <section className="control-wiring min-w-0 space-y-3" aria-label="Signal wiring">
    <div className="flex flex-wrap items-end gap-2">
      <Field label="Control unit constructor" className="min-w-[8rem] flex-1 sm:flex-none">
        <select className={controlInput} value={kind} onChange={event => setKind(event.target.value as PartKind)}>
          {partKinds.map(item => <option key={item}>{item}</option>)}
        </select>
      </Field>
      <button type="button" className={controlButton} draggable={!busy} onDragStart={startDrag} onClick={() => addPart(kind)}
        title="Click to add, or drag onto the wiring canvas">+ Add control unit</button>
      <Field label="Physical carrier" className="w-[7rem]">
        <input className={controlInput} value={newCarrier} inputMode="numeric" placeholder={String(carriers[0] ?? 0)}
          onChange={event => setNewCarrier(event.target.value)} />
      </Field>
      <button type="button" className={controlButton} disabled={!canAddCarrier} onClick={() => {
        setExtraCarriers(previous => [...previous, addedCarrier]);
        setNewCarrier("");
        setFitRequest(request => request + 1);
      }}>+ Add carrier</button>
      <button type="button" className={controlButton} aria-pressed={showParts} onClick={() => {
        setShowParts(previous => !previous);
        setFitRequest(request => request + 1);
      }}>
        {showParts ? "Hide component references" : "Show component references"}
      </button>
    </div>
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <h3 className="text-xs font-semibold">Signal wiring</h3>
        <div className="flex items-center gap-1" role="group" aria-label="Wiring view controls">
          <button type="button" className={controlButton} aria-label="Zoom out wiring" onClick={() => { void flow.current?.zoomOut(); }}>−</button>
          <button type="button" className={controlButton} aria-label="Zoom in wiring" onClick={() => { void flow.current?.zoomIn(); }}>+</button>
          <button type="button" className={controlButton} onClick={() => { void flow.current?.fitView(fitOptions); }}>Fit wiring</button>
        </div>
      </div>
      <div ref={holder} className="relative h-[320px] overflow-hidden sm:h-[360px] lg:h-[400px]" role="region" aria-label="Wiring canvas"
        onDragOver={event => { if (!busy && event.dataTransfer.types.includes(dragType)) event.preventDefault(); }} onDrop={drop}>
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onInit={instance => { flow.current = instance; }}
          fitView fitViewOptions={fitOptions} zoomOnScroll={false} nodeDragThreshold={4} deleteKeyCode={null} minZoom={0.18} maxZoom={2}
          nodesDraggable={!busy} nodesConnectable={!busy} edgesUpdatable={false} onNodesChange={onNodesChange}
          isValidConnection={connection => !busy && Boolean(connectionIntent(document, carriers, connection))}
          onConnectStart={(_event, params) => setActivePort(params.handleId ?? "")}
          onConnectEnd={() => setActivePort("")}
          onConnect={connection => {
            if (busy) return;
            const intent = connectionIntent(document, carriers, connection);
            if (intent) {
              const next = applyConnection(document, intent);
              onConnect(next.document, next.selection);
            }
          }}
          onNodeClick={(_event, node) => {
            if (busy) return;
            if (node.data.carrier !== undefined) onCarrier(node.data.carrier);
            else onSelect({ kind: "parts", id: node.data.title });
          }}
          onEdgeClick={(_event, edge) => { if (!busy && edge.data) onSelect(edge.data); }}>
          <Background color="var(--grid)" variant={BackgroundVariant.Dots} gap={18} size={1} />
          <FitAddedNodes request={fitRequest} />
        </ReactFlow>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-3 py-2 text-xs text-[var(--muted)]">
        <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Signal types">
          <li className="control-wiring__key control-wiring__key--drive">Drive</li>
          <li className="control-wiring__key control-wiring__key--readout">Probe / return</li>
          <li className="control-wiring__key control-wiring__key--feedback">Feedback</li>
        </ul>
        <p role="status">{activePort ? "Release on a compatible port." : "Drag from a port to connect. Select a node or wire to edit."}</p>
      </div>
    </div>
    {document.parts.length === 0 && <p className={controlMuted}>Add a control unit or load the feedback example to start wiring.</p>}
  </section>;
}
