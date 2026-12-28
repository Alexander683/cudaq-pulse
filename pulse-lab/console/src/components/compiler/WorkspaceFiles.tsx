// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useMemo, useState, type DragEvent } from "react";
import type { RecipeItem } from "./pulseCompiler";

type Entry = { name: string; path: string; children?: Map<string, Entry> };
const projectData = /\.(?:json|yaml|yml|toml|md|txt|csv)$/i;

function fileTree(paths: string[]) {
  const root = new Map<string, Entry>();
  for (const path of [...new Set(paths)].sort()) {
    const parts = path.split("/");
    let siblings = root;
    for (const [index, name] of parts.entries()) {
      const directory = index < parts.length - 1;
      let entry = siblings.get(name);
      if (!entry) {
        entry = { name, path: parts.slice(0, index + 1).join("/"), children: directory ? new Map() : undefined };
        siblings.set(name, entry);
      }
      if (entry.children) siblings = entry.children;
    }
  }
  return root;
}

export default function WorkspaceFiles({ paths, experiments, activePath, activeExperiment, drafts, onOpen, onExperiment, onNew, onClose, onImport }: {
  paths: string[];
  experiments: RecipeItem[];
  activePath: string;
  activeExperiment?: string;
  drafts: string[];
  onOpen: (path: string) => void;
  onExperiment: (path: string) => void;
  onNew: () => void;
  onClose: () => void;
  onImport?: (file: File, folder: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const [folders, setFolders] = useState<Record<string, boolean>>({});
  const [drop, setDrop] = useState<string>();
  const [importError, setImportError] = useState("");
  const query = filter.trim().toLowerCase();
  const [tree, dataTree] = useMemo(() => {
    const visible = paths.filter(path => path.toLowerCase().includes(query));
    return [
      fileTree(visible.filter(path => !projectData.test(path))),
      fileTree(visible.filter(path => projectData.test(path))),
    ];
  }, [paths, query]);
  const matchingExperiments = experiments.filter(({ name, path }) =>
    name.toLowerCase().includes(query) || path.toLowerCase().includes(query));
  const draftPaths = new Set(drafts);
  const dropHint = drop ? `Drop to import into ${drop}/` : "";

  function folderAt(event: DragEvent<HTMLElement>) {
    return (event.target instanceof Element ? event.target.closest<HTMLElement>("[data-import-folder]")?.dataset.importFolder : undefined) ?? "routines";
  }

  function entries(nodes: Map<string, Entry>) {
    return <ul className="min-w-0 space-y-0.5">
      {[...nodes.values()].sort((a, b) => Number(Boolean(b.children)) - Number(Boolean(a.children)) || a.name.localeCompare(b.name)).map(node => {
        const children = node.children;
        const expanded = query || (folders[node.path] ?? activePath.startsWith(`${node.path}/`));
        const selected = node.path === activePath;
        return <li key={node.path} data-import-folder={children ? node.path : undefined} className="min-w-0">
          {children ? <>
            <button type="button" aria-expanded={Boolean(expanded)} disabled={Boolean(query)} title={node.path}
              className={`flex w-full min-w-0 items-center gap-2 rounded px-2 py-1.5 text-left font-medium hover:bg-[var(--border)]/30 ${drop === node.path ? "bg-[var(--active)] text-[var(--accent)]" : ""}`}
              onClick={() => setFolders(previous => ({ ...previous, [node.path]: !expanded }))}>
              <span aria-hidden="true" className="w-2 shrink-0 text-[var(--muted)]">{expanded ? "▾" : "▸"}</span><span className="truncate">{node.name}</span>
            </button>
            {expanded && <div className="ml-2 border-l border-[var(--border)] pl-1">{entries(children)}</div>}
          </> : <button type="button" title={node.path} aria-current={selected ? "true" : undefined}
            className={`flex w-full min-w-0 items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--border)]/30 ${selected ? "bg-[var(--accent)]/10 text-[var(--accent)]" : "text-[var(--muted)]"}`}
            onClick={() => onOpen(node.path)}>
            <span aria-hidden="true" className="w-2 shrink-0">·</span>
            <span className="truncate">{node.name}</span>
            {draftPaths.has(node.path) && <span className="ml-auto shrink-0" aria-label="Unsaved changes">●</span>}
          </button>}
        </li>;
      })}
    </ul>;
  }

  return <aside id="compiler-workspace-files" aria-label="Workspace files"
    className={`compiler-files flex min-w-0 flex-col overflow-hidden rounded-lg border bg-[var(--panel)] text-xs ${drop ? "border-[var(--accent)]" : "border-[var(--border)]"}`}
    onDragOver={event => {
      if (!onImport || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setImportError("");
      setDrop(folderAt(event));
    }}
    onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDrop(undefined);
    }}
    onDrop={event => {
      if (!onImport || !event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDrop(undefined);
      const files = event.dataTransfer.files;
      const file = files[0];
      if (files.length !== 1 || !file) {
        setImportError("Drop one source file at a time.");
        return;
      }
      onImport(file, folderAt(event));
    }}>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
      <span className="font-semibold">Workspace files</span>
      <div className="flex items-center gap-2">
        <button type="button" className="rounded px-2 py-1 hover:bg-[var(--border)]/30" onClick={onNew}>New file</button>
        <button type="button" className="min-w-[24px] rounded px-2 py-1 hover:bg-[var(--border)]/30" aria-label="Hide workspace files" onClick={onClose}>×</button>
      </div>
    </div>
    <div className="mx-2 flex h-5 min-w-0 shrink-0 items-center">
      {importError ? <p role="alert" className="min-w-0 truncate" title={importError}>{importError}</p> :
        <p role="status" title={dropHint || undefined}
          className={`min-w-0 truncate ${dropHint ? "text-[var(--accent)]" : "text-[var(--muted)]"}`}>
          {dropHint || "Drop a source file onto a folder."}
        </p>}
    </div>
    <input type="search" aria-label="Filter workspace files" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Filter files and experiments"
      className="mx-2 my-2 min-w-0 shrink-0 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5" />
    <div className="min-h-0 space-y-2 overflow-auto px-1 pb-2">
      {tree.size > 0 && entries(tree)}
      {matchingExperiments.length > 0 && <section aria-label="Experiments" className="border-t border-[var(--border)] pt-2">
        <h2 className="px-2 pb-1 font-semibold">Experiments</h2>
        <ul className="min-w-0 space-y-0.5">
          {matchingExperiments.map(item => {
            const selected = item.path === activeExperiment;
            return <li key={item.path}>
              <button type="button" title={item.path} aria-current={selected ? "true" : undefined}
                className={`flex w-full min-w-0 items-start gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--border)]/30 ${selected ? "bg-[var(--accent)]/10 text-[var(--accent)]" : "text-[var(--muted)]"}`}
                onClick={() => onExperiment(item.path)}>
                <span aria-hidden="true" className="w-2 shrink-0">◇</span>
                <span className="min-w-0 break-words">{item.name}</span>
              </button>
            </li>;
          })}
        </ul>
      </section>}
      {dataTree.size > 0 && <details key={Boolean(query) ? "filtered" : "all"} open={query ? true : undefined} className="border-t border-[var(--border)] pt-1">
        <summary className="cursor-pointer rounded px-2 py-1.5 font-medium text-[var(--muted)] hover:text-[var(--text)]">Profiles, graphs and project files</summary>
        {entries(dataTree)}
      </details>}
      {!tree.size && !dataTree.size && !matchingExperiments.length && (
        <p className="px-2 text-[var(--muted)]">{query ? "No matching files or experiments." : "No project files found."}</p>
      )}
    </div>
  </aside>;
}
