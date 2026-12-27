import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useExperimentStore } from "../stores/experimentStore";
import { scopedUrl } from "./rpc";

type Draft = { path: string; text: string; language: string };
export type SourceRegistration = {
  path: string;
  entry?: string;
  language?: string;
  kind?: "visual";
  routine_options?: Record<string, unknown>;
  parameters?: Array<{name: string; default?: unknown}>;
};

interface PulseBuilderFrameProps {
  source?: string;
  onDraft?: (draft: Draft) => boolean | void | Promise<boolean | void>;
  onCompiled?: (id: string) => void;
  onRegister?: (source: SourceRegistration) => void;
}

export default function PulseBuilderFrame({ source, onDraft, onCompiled, onRegister }: PulseBuilderFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const callbacks = useRef({ onDraft, onCompiled, onRegister });
  callbacks.current = { onDraft, onCompiled, onRegister };
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useExperimentStore(state => state.theme);
  const fontScale = useExperimentStore(state => state.fontScale);
  const params = new URLSearchParams(location.search);
  const snapshot = location.pathname === "/" && params.get("visual") === "recorded" ? params.get("run") : null;
  const operation = snapshot ? params.get("operation") : null;
  const point = snapshot ? params.get("point") : null;

  function syncFrame() {
    if (location.pathname === "/") {
      frame.current?.contentWindow?.postMessage({ channel: "pulse-console", action: "context", source, theme, fontScale, snapshot, operation, point }, window.location.origin);
    }
  }

  useEffect(syncFrame, [source, theme, fontScale, snapshot, operation, point, location.pathname]);
  useEffect(() => {
    function receive(event: MessageEvent) {
      const target = frame.current?.contentWindow;
      if (!target || event.source !== target || event.origin !== window.location.origin || event.data?.channel !== "pulse-builder") return;
      const { action, payload, request } = event.data;
      if (action === "draft" && typeof payload?.path === "string" && typeof payload?.text === "string" && typeof payload?.language === "string") {
        Promise.resolve().then(() => callbacks.current.onDraft?.(payload)).then(result => {
          target.postMessage({ channel: "pulse-console", action: "draft-result", request, accepted: Boolean(callbacks.current.onDraft) && result !== false }, window.location.origin);
        }).catch(() => {
          target.postMessage({ channel: "pulse-console", action: "draft-result", request, accepted: false }, window.location.origin);
        });
      } else if ((action === "compiled" || action === "open-run") && /^[a-f0-9]{32}$/.test(payload)) {
        if (action === "compiled") callbacks.current.onCompiled?.(payload);
        else navigate({ pathname: "/run", search: new URLSearchParams({ run: payload }).toString(), hash: "recorded-run" });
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

  return <iframe ref={frame} onLoad={syncFrame} src={scopedUrl("/pulse-builder.html")} title="Pulse Builder" className="block h-full min-h-[165px] w-full min-w-0 border-0" />;
}
