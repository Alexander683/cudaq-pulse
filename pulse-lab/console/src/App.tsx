import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import ThemeSwitcher from "./components/common/ThemeSwitcher";
import ErrorBoundary from "./components/common/ErrorBoundary";
import ErrorToast from "./components/common/ErrorToast";
import LayoutFrame from "./components/common/LayoutFrame";
import { restoreSweepDrafts } from "./components/sweeps/sweepDrafts";
import ProjectEnvironment from "./pulse/ProjectEnvironment";
import WorkspacePicker, { WorkspaceDialog } from "./pulse/WorkspacePicker";
import { scopedUrl } from "./pulse/rpc";
import { usePulseWorkspace } from "./pulse/Workspace";
import { browserRuntime } from "./pulse/runtimeMode";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useExperimentStore, type FontScale } from "./stores/experimentStore";

const RunWorkspace = lazy(() => import("./pulse/RunWorkspace"));
const DeviceWorkspace = lazy(() => import("./pulse/DeviceWorkspace"));
const CalibrationWorkspace = lazy(() => import("./pulse/CalibrationWorkspace"));
const DecoderHealth = lazy(() => import("./pulse/DecoderHealth"));
const CompilerTab = lazy(() => import("./components/compiler/CompilerTab"));
const PulseAssistant = lazy(() => import("./pulse/PulseAssistant"));
const LearnPanel = lazy(() => import("./components/common/LearnPanel"));
const BrowserArtifact = lazy(() => import("./pulse/browser/Artifact"));
const BrowserShare = lazy(() => import("./pulse/browser/ShareExperiment"));
const deviceAnchors = new Set(["#device", "#target", "#topology", "#resources", "#control-composition", "#adapters"]);

function LegacyRoute({ to, anchor }: { to: string; anchor?: string }) {
  const { search, hash } = useLocation();
  const parameters = new URLSearchParams(search);
  parameters.delete("mode");
  const section = hash || (parameters.get("view") === "measurements" ? "#measurements" : anchor);
  return <Navigate replace to={{ pathname: to, search: parameters.toString(), hash: section }} />;
}

const AppShell = () => {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const compilerActive = pathname === "/";
  const [compilerOpened, setCompilerOpened] = useState(compilerActive);
  const routeParams = new URLSearchParams(search);
  const sharedLink = browserRuntime ? routeParams.get("share") ?? undefined : undefined;
  const { workspace, entries, loading, error, refresh } = usePulseWorkspace(sharedLink);
  const theme = useExperimentStore((state) => state.theme);
  const fontScale = useExperimentStore((state) => state.fontScale);
  const setFontScale = useExperimentStore((state) => state.setFontScale);
  const copilotOpen = useExperimentStore((state) => state.copilotOpen);
  const setCopilotOpen = useExperimentStore((state) => state.setCopilotOpen);
  const workspaceRecipe = useExperimentStore((state) => state.workspaceRecipe);
  const [assistantMounted, setAssistantMounted] = useState(copilotOpen);
  const assistantToggle = useRef<HTMLButtonElement>(null);
  const assistantClose = useRef<HTMLButtonElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsField, setSettingsField] = useState<string>();
  const [environmentVersion, setEnvironmentVersion] = useState(0);
  const [recipeRevision, setRecipeRevision] = useState(0);
  const [workspaceDialogOpen, setWorkspaceDialogOpen] = useState(false);
  const starter = entries.find(entry => entry.root === workspace?.root)?.starter;
  const proposalId = new URLSearchParams(search).get("proposal") ?? undefined;
  const workspaceReady = Boolean(workspace);
  const connectionLabel = error ? "Workspace unavailable" : workspace ? (browserRuntime ? "Browser CPU" : "Connected") : loading ? "Connecting" : "No workspace open";
  const statusColor = error ? "text-rose-400" : workspace ? "text-emerald-400" : "text-amber-400";

  useKeyboardShortcuts();
  useEffect(restoreSweepDrafts, []);
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--pulse-font-scale", String(fontScale));
  }, [fontScale]);
  useEffect(() => {
    if (compilerActive) setCompilerOpened(true);
  }, [compilerActive]);
  useEffect(() => {
    if (!workspaceReady || !proposalId) return;
    setAssistantMounted(true);
    setSettingsOpen(false);
    setCopilotOpen(true);
  }, [workspaceReady, proposalId, setCopilotOpen]);
  useEffect(() => {
    if (copilotOpen) assistantClose.current?.focus({ preventScroll: true });
  }, [copilotOpen]);

  const closeAssistant = useCallback(() => {
    setCopilotOpen(false);
    if (proposalId) {
      const next = new URLSearchParams(search);
      next.delete("proposal");
      navigate({ pathname, search: next.toString(), hash }, { replace: true });
    }
    assistantToggle.current?.focus({ preventScroll: true });
  }, [hash, navigate, pathname, proposalId, search, setCopilotOpen]);

  useEffect(() => {
    function close(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || workspaceDialogOpen) return;
      if (settingsOpen) setSettingsOpen(false);
      else if (copilotOpen) closeAssistant();
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [copilotOpen, closeAssistant, settingsOpen, workspaceDialogOpen]);

  const toolchain = {
    version: environmentVersion,
    openSettings: (field = "") => {
      setSettingsField(field);
      setCopilotOpen(false);
      setSettingsOpen(true);
    },
  };

  const assistantControl = <button ref={assistantToggle} type="button"
    className="min-h-9 rounded-md border border-[var(--border)] px-2 text-xs font-semibold hover:border-[var(--accent)] sm:px-3"
    aria-controls="pulse-assistant" aria-expanded={copilotOpen}
    onClick={() => {
      if (copilotOpen) closeAssistant();
      else {
        setAssistantMounted(true);
        setSettingsOpen(false);
        setCopilotOpen(true);
      }
    }}>
    Assistant
  </button>;

  const assistantPanel = assistantMounted && (
    <aside id="pulse-assistant" aria-labelledby="pulse-assistant-title" hidden={!copilotOpen}
      className={copilotOpen
        ? "fixed inset-y-2 right-2 z-40 flex w-[min(24rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg)] shadow-2xl xl:sticky xl:top-[calc(var(--pulse-tabs-height,3rem)+1rem)] xl:z-auto xl:max-h-[calc(100dvh-var(--pulse-tabs-height,3rem)-2rem)] xl:w-[22rem] xl:shrink-0 xl:self-start xl:shadow-none"
        : "hidden"}>
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-2">
        <h2 id="pulse-assistant-title" className="text-sm font-semibold">Experiment assistant</h2>
        <button ref={assistantClose} type="button" onClick={closeAssistant}
          className="flex min-h-9 min-w-9 items-center justify-center rounded border border-[var(--border)] text-lg text-[var(--muted)] hover:text-[var(--text)]"
          aria-label="Close experiment assistant">×</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <Suspense fallback={<p role="status" className="text-xs text-[var(--muted)]">Loading experiment assistant…</p>}>
          <PulseAssistant defaultRecipe={workspaceRecipe || workspace?.default_recipe} requestedProposal={proposalId}
            onApplied={() => setRecipeRevision(revision => revision + 1)} onNavigate={() => setCopilotOpen(false)} />
        </Suspense>
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <a href="#main-content" className="skip-link" onClick={event => {
        event.preventDefault();
        document.getElementById("main-content")?.focus();
      }}>Skip to main content</a>
      <header className="border-b border-[var(--border)] bg-[var(--panel)]/60">
        <div className="mx-auto flex w-full max-w-screen-2xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6 lg:px-8 2xl:px-12">
          <div className="flex min-w-0 items-center gap-3">
            {theme === "nvidia-retro" ? (
              <img
                src={import.meta.env.BASE_URL + "nvidia-retro-logo.jpg"}
                alt=""
                aria-hidden="true"
                className="h-10 sm:h-12"
              />
            ) : theme === "nvidia-light" ? (
              <img
                src={import.meta.env.BASE_URL + "nvidia-modern-logo.jpg"}
                alt=""
                aria-hidden="true"
                className="h-9 sm:h-10"
                style={{ filter: "brightness(0)" }}
              />
            ) : (
              <img
                src={import.meta.env.BASE_URL + "nvidia-modern-logo.jpg"}
                alt=""
                aria-hidden="true"
                className="h-9 sm:h-10"
              />
            )}
            <div className="min-w-0">
              <h1 className="text-lg font-black tracking-tight sm:text-xl" style={{ fontFamily: "'Helvetica Neue', Arial, sans-serif" }}>
                <span style={{ color: "var(--accent)" }}>Pulse</span><span style={{ color: "var(--text)" }}> Lab</span>
              </h1>
              <p className="break-words text-xs text-[var(--muted)]">
                {workspace?.name ?? "CUDA-Q Pulse Lab"}
              </p>
            </div>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end sm:gap-3">
            {browserRuntime && workspace && <Suspense><BrowserShare path={workspaceRecipe || workspace.default_recipe} /></Suspense>}
            {workspace && (
              <button type="button" aria-haspopup="dialog" onClick={() => setWorkspaceDialogOpen(true)}
                className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-xs font-semibold hover:border-[var(--accent)]">
                Switch workspace
              </button>
            )}
            <span className={"whitespace-nowrap text-xs " + statusColor} title={error || "Local Pulse Lab connection"} role="status">
              {connectionLabel}
            </span>
            <ThemeSwitcher />
            <button
              onClick={() => {
                if (settingsOpen) setSettingsOpen(false);
                else {
                  setSettingsField(undefined);
                  setCopilotOpen(false);
                  setSettingsOpen(true);
                }
              }}
              className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center text-xs text-[var(--muted)] hover:text-[var(--text)]"
              aria-label="Settings"
              aria-controls="pulse-settings"
              aria-expanded={settingsOpen}
            >
              ⚙
            </button>
          </div>
        </div>
      </header>
      {workspace ? <LayoutFrame toolbarAction={assistantControl} inspector={assistantPanel}
        detectorSimulation={!routeParams.has("run") && !routeParams.has("point")}
        detectorExamples={Boolean(starter && !routeParams.has("run") && !routeParams.has("point"))}>
        {routeParams.has("share") && workspace.share_error && <p role="alert"
          className="mx-3 my-2 break-words rounded border border-[var(--border)] p-2 text-xs text-[var(--danger)]">
          Could not open the shared experiment. {workspace.share_error}
        </p>}
        <Suspense
          fallback={
            <div className="space-y-4 p-6 animate-pulse">
              <div className="h-6 w-48 rounded bg-[var(--border)]" />
              <div className="grid grid-cols-12 gap-4">
                <div className="col-span-4 h-64 rounded-lg bg-[var(--border)]/50" />
                <div className="col-span-8 h-64 rounded-lg bg-[var(--border)]/50" />
              </div>
            </div>
          }
        >
          {(compilerOpened || compilerActive) && <div hidden={!compilerActive}>
            <CompilerTab active={compilerActive} toolchain={toolchain} savedRevision={recipeRevision} />
          </div>}
          <Routes>
            <Route path="/" element={null} />
            <Route path="/run" element={deviceAnchors.has(hash) ? <LegacyRoute to="/device" />
              : <RunWorkspace key={sharedLink} toolchain={toolchain} recipeRevision={recipeRevision} />} />
            <Route path="/device" element={<DeviceWorkspace workspace={workspace} recipeRevision={recipeRevision} refreshWorkspace={refresh} />} />
            <Route path="/calibration" element={<CalibrationWorkspace workspace={workspace} toolchain={toolchain}
              recipeRevision={recipeRevision} onRecipeSaved={() => setRecipeRevision(revision => revision + 1)} />} />
            <Route path="/qec" element={<DecoderHealth starter={starter} workspaceRevision={recipeRevision}
              onInterpreterSettings={() => toolchain.openSettings("qec_python")} />} />
            {browserRuntime && <Route path="/artifact" element={<BrowserArtifact />} />}
            {/* Legacy redirects */}
            <Route path="/compiler" element={<LegacyRoute to="/" />} />
            <Route path="/hardware" element={<LegacyRoute to="/device" anchor="#adapters" />} />
            <Route path="/topology" element={<LegacyRoute to="/device" anchor="#topology" />} />
            <Route path="/controller" element={<LegacyRoute to="/run" anchor="#recorded-run" />} />
            <Route path="/experiment" element={<LegacyRoute to="/run" />} />
            <Route path="/acquisition" element={<LegacyRoute to="/run" anchor="#measurements" />} />
            <Route path="/sweeps" element={<LegacyRoute to="/calibration" anchor="#builder" />} />
            <Route path="/history" element={<LegacyRoute to="/calibration" anchor="#archive" />} />
            <Route path="/pulse-lab" element={<LegacyRoute to="/calibration" />} />
            <Route path="/settings" element={<Navigate to="/" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </LayoutFrame> : (
        <main id="main-content" tabIndex={-1} className="mx-auto min-w-0 max-w-screen-2xl px-4 py-6 sm:px-6 lg:px-8 2xl:px-12">
          <h2 className="mb-2 text-lg font-semibold">Choose a workspace</h2>
          {loading ? <p role="status" className="text-sm text-[var(--muted)]">Connecting to Pulse Lab…</p> : (
            <>
              <p className="mb-4 max-w-2xl text-sm text-[var(--muted)]">
                Start with a sample experiment in the simulator, or open your own project.
              </p>
              {error && <p className="mb-4 break-words text-sm text-rose-400" role="alert">{error}</p>}
              <WorkspacePicker entries={entries} onChanged={refresh} />
            </>
          )}
        </main>
      )}
      {workspaceDialogOpen && (
        <WorkspaceDialog entries={entries} currentRoot={workspace?.root} onChanged={refresh} onClose={() => setWorkspaceDialogOpen(false)} />
      )}
      <ErrorToast />

      {/* Learn Panel Slide-over */}
      <Suspense fallback={null}>
        <LearnPanel />
      </Suspense>

      {/* Settings Slide-over */}
      <div id="pulse-settings" hidden={!settingsOpen}
        className={settingsOpen ? "fixed top-0 right-0 z-40 flex h-full w-[420px] max-w-[90vw] flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-2xl" : "hidden"}>
          <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
            <span className="text-sm font-semibold text-[var(--text)]">Settings</span>
            <button onClick={() => setSettingsOpen(false)} className="text-[var(--muted)] hover:text-[var(--text)] text-lg leading-none px-2 py-2 min-h-[44px] min-w-[44px] flex items-center justify-center" aria-label="Close settings">&times;</button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-6">
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-[var(--muted)]">Theme</h2>
              <ThemeSwitcher />
            </div>
            <div className="space-y-2">
              <label htmlFor="pulse-font-scale" className="block text-sm font-semibold text-[var(--muted)]">Text size</label>
              <select id="pulse-font-scale" value={fontScale} onChange={(event) => setFontScale(Number(event.target.value) as FontScale)}
                className="min-h-10 max-w-full rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-1 text-sm">
                <option value={0.875}>Compact</option>
                <option value={1}>Standard</option>
                <option value={1.125}>Large</option>
              </select>
            </div>
            <div className="space-y-2 border-t border-[var(--border)] pt-4 text-xs">
              <h2 className="text-sm font-semibold text-[var(--muted)]">Pulse Lab workspace</h2>
              <p className={statusColor}>{connectionLabel}</p>
              {workspace && <><strong>{workspace.name}</strong><p className="break-all text-[var(--muted)]">{workspace.root}</p></>}
              {error && <p role="alert" className="text-rose-400">{error}</p>}
              {workspace && !browserRuntime && <a href={scopedUrl("/lab")} className="block py-2 text-[var(--accent)]">Open advanced workbench</a>}
            </div>
            {workspace && !browserRuntime && <ProjectEnvironment visible={settingsOpen} focusField={settingsField}
              onSaved={() => {
                setEnvironmentVersion(version => version + 1);
                void refresh();
              }} />}
          </div>
      </div>

    </div>
  );
};

/**
 * Root application component with routing and global error handling.
 *
 * @returns The Pulse Lab application shell.
 */
const App = () => (
  <HashRouter>
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  </HashRouter>
);

export default App;
