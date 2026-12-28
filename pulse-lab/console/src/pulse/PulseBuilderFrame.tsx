// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useExperimentStore } from "../stores/experimentStore";
import { rpc, scopedUrl } from "./rpc";
import { browserRuntime } from "./runtimeMode";

const builderRpc = new Set([
  "capabilities", "compile_source", "generate_visual", "get_point", "get_run", "list_files", "list_recipes",
  "materialize_visual", "read_artifact", "read_file", "read_recipe", "read_run_visual", "read_snapshot_file", "read_visual",
  "save_visual", "submit", "visual_catalog", "visual_diff", "workspace",
]);
const runId = /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;

function builderUrl() {
  if (!browserRuntime) return scopedUrl("/pulse-builder.html");
  const base = new URL(import.meta.env.BASE_URL, window.location.href);
  return new URL("builder/pulse-builder.html?runtime=browser", base).href;
}

type Draft = { path: string; text: string; language: string };
type SavedGraph = { path: string; revision: string };
export type SourceRegistration = {
  path: string;
  entry?: string;
  language?: string;
  kind?: "visual";
  routine_options?: Record<string, unknown>;
  parameters?: Array<{name: string; default?: unknown}>;
};

interface PulseBuilderFrameProps {
  contextReady: boolean;
  source?: string;
  recipe?: string;
  onDraft?: (draft: Draft) => boolean | void | Promise<boolean | void>;
  onCompiled?: (id: string) => void;
  onSaved?: (graph: SavedGraph) => void;
  onRegister?: (source: SourceRegistration) => void;
}

export default function PulseBuilderFrame({ contextReady, source, recipe, onDraft, onCompiled, onSaved, onRegister }: PulseBuilderFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const callbacks = useRef({ onDraft, onCompiled, onSaved, onRegister });
  callbacks.current = { onDraft, onCompiled, onSaved, onRegister };
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useExperimentStore(state => state.theme);
  const fontScale = useExperimentStore(state => state.fontScale);
  const params = new URLSearchParams(location.search);
  const snapshot = location.pathname === "/" && params.get("visual") === "recorded" ? params.get("run") : null;
  const operation = snapshot ? params.get("operation") : null;
  const point = snapshot ? params.get("point") : null;

  function syncFrame() {
    if (frame.current) frame.current.inert = !contextReady;
    if (location.pathname === "/" && contextReady) {
      frame.current?.contentWindow?.postMessage({ channel: "pulse-console", action: "context", source, recipe, theme, fontScale, snapshot, operation, point }, window.location.origin);
    }
  }

  useEffect(syncFrame, [contextReady, source, recipe, theme, fontScale, snapshot, operation, point, location.pathname]);
  useEffect(() => {
    function receive(event: MessageEvent) {
      const target = frame.current?.contentWindow;
      if (!target || event.source !== target || event.origin !== window.location.origin || event.data?.channel !== "pulse-builder") return;
      const { action, payload, request } = event.data;
      if (action === "rpc" && browserRuntime && Number.isSafeInteger(request)) {
        const reply = (data: { result?: unknown; error?: string }) =>
          target.postMessage({ channel: "pulse-console", action: "rpc-result", request, ...data }, window.location.origin);
        if (typeof payload?.method !== "string" || !builderRpc.has(payload.method) ||
          !payload.params || typeof payload.params !== "object" || Array.isArray(payload.params)) {
          reply({ error: "This operation is unavailable to Pulse Builder." });
          return;
        }
        void rpc(payload.method, payload.params).then(result => reply({ result }), error =>
          reply({ error: error instanceof Error ? error.message : "Pulse Lab request failed." }));
      } else if (action === "draft" && typeof payload?.path === "string" && typeof payload?.text === "string" && typeof payload?.language === "string") {
        Promise.resolve().then(() => callbacks.current.onDraft?.(payload)).then(result => {
          target.postMessage({ channel: "pulse-console", action: "draft-result", request, accepted: Boolean(callbacks.current.onDraft) && result !== false }, window.location.origin);
        }).catch(() => {
          target.postMessage({ channel: "pulse-console", action: "draft-result", request, accepted: false }, window.location.origin);
        });
      } else if ((action === "compiled" || action === "open-run") && typeof payload === "string" && runId.test(payload)) {
        if (action === "compiled") callbacks.current.onCompiled?.(payload);
        else navigate({ pathname: "/run", search: new URLSearchParams({ run: payload }).toString(), hash: "recorded-run" });
      } else if (action === "graph-saved" && typeof payload?.path === "string" && payload.path.endsWith(".pulse.json") &&
        typeof payload?.revision === "string") {
        callbacks.current.onSaved?.(payload);
      } else if (action === "open-source" && typeof payload === "string") {
        navigate("/?" + new URLSearchParams({ source: payload }));
      } else if (action === "register" && typeof payload?.path === "string") {
        if (callbacks.current.onRegister) callbacks.current.onRegister(payload);
        else window.location.assign(scopedUrl("/lab?" + new URLSearchParams({ mode: "register", source: payload.path })));
      }
    }

    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [navigate]);

  return <iframe ref={frame} onLoad={syncFrame} src={builderUrl()} title="Pulse Builder" aria-busy={!contextReady}
    className="block h-full min-h-[165px] w-full min-w-0 border-0" />;
}
