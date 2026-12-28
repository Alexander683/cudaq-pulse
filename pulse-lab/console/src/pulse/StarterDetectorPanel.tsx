// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useState } from "react";
import Panel from "../components/common/Panel";
import { demSource, detectorSupport, memoryCircuitSource, type DetectorRow, type StarterFixture } from "./starterDetectors";

const muted = "text-xs text-[var(--muted)]";
const link = "text-[var(--accent)] underline underline-offset-2";
const control = "rounded border border-[var(--border)] px-2 py-1.5 text-xs hover:border-[var(--accent)]";

function EventBit({ bit }: { bit: 0 | 1 }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded border px-2 py-0.5 font-mono text-xs ${
    bit ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"
  }`}>{bit}<span className="sr-only sm:not-sr-only sm:ml-1">· {bit === 1 ? "Event" : "No event"}</span></span>;
}

function DetectorGraph({ fixture, rows, selected, select }: {
  fixture: StarterFixture; rows: DetectorRow[]; selected: DetectorRow; select: (id: string) => void;
}) {
  const { check } = selected;
  return <div className="space-y-2">
    <h3 className="text-xs font-semibold">Stabilizer support</h3>
    <div className="relative aspect-[3/2] min-h-[180px] w-full rounded-md border border-[var(--border)] bg-[var(--bg)] sm:aspect-[4/3] sm:min-h-[210px]"
      role="group" aria-label="Stabilizer support diagram">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
        {check.support.map(qubit => {
          const [x, y] = fixture.qubits[qubit];
          return <line key={qubit} x1={check.position[0]} y1={check.position[1]} x2={x} y2={y}
            stroke="var(--accent)" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />;
        })}
      </svg>
      {fixture.qubits.map(([x, y], index) => {
        const active = check.support.includes(index);
        return <span key={index} className={`absolute grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border bg-[var(--panel)] font-mono text-[10px] sm:h-7 sm:w-7 sm:text-xs ${
          active ? "border-[var(--accent)] text-[var(--accent)]" : "border-[var(--border)] text-[var(--muted)]"
        }`} style={{ left: `${x}%`, top: `${y}%` }} aria-label={`Data qubit ${index}${active ? " in this check" : ""}`}>q{index}</span>;
      })}
      {rows.map(row => {
        const [x, y] = row.check.position;
        const active = row.check.id === check.id;
        return <button type="button" key={row.check.id} aria-label={`Select check ${row.check.id} on diagram`}
          aria-pressed={active} onClick={() => select(row.check.id)}
          className={`absolute grid h-7 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded border font-mono text-xs ${
            active ? "border-[var(--accent)] bg-[var(--accent)] font-bold text-black" : row.detector
              ? "border-[var(--accent)] bg-[var(--bg)] text-[var(--accent)]" : "border-[var(--border)] bg-[var(--panel)] hover:border-[var(--accent)]"
          }`} style={{ left: `${x}%`, top: `${y}%` }}>{row.check.id}</button>;
      })}
    </div>
  </div>;
}

export default function StarterDetectorPanel({ fixture }: { fixture: StarterFixture }) {
  const [roundIndex, setRound] = useState(1);
  const [selection, setSelection] = useState<string>();
  const round = fixture.rounds[roundIndex];
  const selected = round.rows.find(row => row.check.id === selection) ?? round.rows.find(row => row.detector) ?? round.rows[0];
  const eventCount = round.rows.filter(row => row.detector).length;

  return <section id="detector-examples" className="min-w-0 scroll-mt-24" aria-label="Simulated detector examples">
    <Panel title={`Detector examples · ${fixture.name}`} actions={<span className="rounded border border-[var(--border)] px-2 py-0.5 text-xs">Simulated</span>}>
      <div className="min-w-0 space-y-3 text-xs">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">{fixture.experiment}</h3>
          <p className="text-[var(--muted)]">{fixture.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Simulation round">
            {fixture.rounds.map((item, index) => <button className={`${control} ${index === roundIndex ? "border-[var(--accent)] text-[var(--accent)]" : ""}`}
              key={item.number} type="button" aria-pressed={index === roundIndex}
              onClick={() => { setRound(index); setSelection(undefined); }}>Round {item.number}</button>)}
          </div>
          <span role="status" className={muted}>{round.label} · {eventCount} detector {eventCount === 1 ? "event" : "events"}</span>
        </div>

        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(15rem,36%)_minmax(0,1fr)]">
          <DetectorGraph fixture={fixture} rows={round.rows} selected={selected} select={setSelection} />
          <div className="min-w-0 space-y-3">
            <div className="overflow-auto rounded-md border border-[var(--border)] bg-[var(--bg)]">
              <table aria-label="Simulated detector syndromes" className="w-full text-left">
                <thead className="bg-[var(--panel)] text-[var(--muted)]">
                  <tr>{["Check", "Pauli support", "Prior", "Syndrome", "Detector"].map(title =>
                    <th key={title} scope="col" className={`whitespace-nowrap px-2 py-2 font-medium ${title === "Pauli support" ? "hidden sm:table-cell" : ""}`}>
                      {title}
                    </th>)}</tr>
                </thead>
                <tbody>{round.rows.map(row => <tr key={row.check.id} className={`border-t border-[var(--border)] ${
                  row === selected ? "bg-[var(--panel)]" : ""
                }`}>
                  <th scope="row" className="px-2 py-1.5 font-normal">
                    <button type="button" aria-label={`Inspect check ${row.check.id}`} aria-pressed={row === selected}
                      onClick={() => setSelection(row.check.id)} className={`${control} font-mono ${row === selected ? "border-[var(--accent)] text-[var(--accent)]" : ""}`}>{row.check.id}</button>
                  </th>
                  <td className="hidden px-2 py-1.5 font-mono sm:table-cell">{detectorSupport(row.check)}</td>
                  <td className="px-2 py-1.5 font-mono tabular-nums">{row.previous}</td>
                  <td className="px-2 py-1.5 font-mono tabular-nums">{row.syndrome}</td>
                  <td className="px-2 py-1.5"><EventBit bit={row.detector} /></td>
                </tr>)}</tbody>
              </table>
            </div>
            <dl aria-label="Selected simulated detector" className="grid grid-cols-1 gap-2 rounded-md border border-[var(--border)] p-2.5 sm:grid-cols-2">
              <div>
                <dt className={muted}>Selected check</dt>
                <dd className="mt-1 font-mono">{selected.check.id} · {detectorSupport(selected.check)}</dd>
              </div>
              <div>
                <dt className={muted}>Round {round.number} comparison</dt>
                <dd className="mt-1 font-mono">{selected.previous} ⊕ {selected.syndrome} = {selected.detector}</dd>
              </div>
            </dl>
          </div>
        </div>

        <details className="space-y-2 rounded-md border border-[var(--border)] px-3 py-2">
          <summary className="cursor-pointer font-semibold">CUDA-Q QEC detector definitions</summary>
          <p className={muted}>This deterministic parity model starts with a zero reference syndrome and applies the faults listed for each round. Check labels identify rows in this example. A detector fires when a check changes between consecutive outcomes. CUDA-Q QEC’s memory circuit also defines preparation and readout boundaries for the matching basis.</p>
          <p className={muted}>The stock check supports come from <code className="break-all">cudaq_qec.{fixture.code}</code>. For circuit-level noise, <code>dem_from_memory_circuit()</code> builds a <code>DetectorErrorModel</code> relating faults to detector events and logical observables.</p>
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            <li><a className={link} href={fixture.source} target="_blank" rel="noreferrer">Stock stabilizer source</a></li>
            <li><a className={link} href={memoryCircuitSource} target="_blank" rel="noreferrer">Detector construction</a></li>
            <li><a className={link} href={demSource} target="_blank" rel="noreferrer">Detector error model reference</a></li>
          </ul>
        </details>
      </div>
    </Panel>
  </section>;
}
