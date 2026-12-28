import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import "../../pulse/monaco";
import { useCompilerStore } from "../../stores/compilerStore";
import { useCircuitStore } from "../../stores/circuitStore";
import { useExperimentStore } from "../../stores/experimentStore";
import PulseBuilderFrame from "../../pulse/PulseBuilderFrame";
import VisualTimeline from "./timeline/VisualTimeline";
import { browserRuntime } from "../../pulse/runtimeMode";
import ToolchainReadiness, { type ToolchainAccess } from "../../pulse/ToolchainReadiness";
import SourceEditor, { GateSourceEditor, type SourceJump } from "./SourceEditor";
import OutputPanel from "./OutputPanel";
import CompilerToolbar from "./CompilerToolbar";
import RustRecorderBuild from "./RustRecorderBuild";
import WorkspaceFiles from "./WorkspaceFiles";
import BrowserPulseControls from "./BrowserPulseControls";
import CircuitBuilder from "./CircuitBuilder";
import { usePulseCompiler } from "./pulseCompiler";
import { ExperimentDialog, NewSourceDialog } from "./ProjectAuthoring";
import type { GeneratedRoutine } from "./authoring";
import "./compiler.css";

const BrowserRustSourceBuild = import.meta.env.VITE_PULSE_RUST_RUNTIME === "1"
  ? lazy(() => import("./BrowserRustSourceBuild")) : undefined;
const BrowserPythonCompile = import.meta.env.VITE_PULSE_PYTHON_RUNTIME === "1"
  ? lazy(() => import("./BrowserPythonCompile")) : undefined;
const MIN_PANE_WIDTH = 300;
const MIN_EDITOR_HEIGHT = 200;
const MIN_BUILDER_HEIGHT = 200;
const STACK_WIDTH = 650;
const DEFAULT_HORIZONTAL = .5;
const DEFAULT_VERTICAL = .4;
const FILES_WIDTH_KEY = "pulse-console-compiler-files-width";
const MIN_FILES_WIDTH = 160;
const DEFAULT_FILES_WIDTH = 232;
const MAX_FILES_WIDTH = 352;
const stripButton = "rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--muted)] hover:text-[var(--text)]";

function savedRatio(key: string, fallback: number) {
  try {
    const saved = window.localStorage.getItem(key);
    const value = Number(saved);
    return saved && value > 0 && value < 1 ? value : fallback;
  } catch {
    return fallback;
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function initialFilesWidth() {
  try {
    const width = Number(localStorage.getItem(FILES_WIDTH_KEY));
    return width >= MIN_FILES_WIDTH && width <= MAX_FILES_WIDTH ? width : DEFAULT_FILES_WIDTH;
  } catch {
    return DEFAULT_FILES_WIDTH;
  }
}

const CompilerTab = ({ active = true, toolchain, savedRevision }: {
  active?: boolean; toolchain: ToolchainAccess; savedRevision?: number;
}) => {
  const compiler = usePulseCompiler(savedRevision);
  const { search } = useLocation();
  const navigate = useNavigate();
  const autoCompile = useCompilerStore((state) => state.autoCompile);
  const fontScale = useExperimentStore((state) => state.fontScale);
  const setWorkspaceRecipe = useExperimentStore(state => state.setWorkspaceRecipe);
  const setAutoCompile = useCompilerStore((state) => state.setAutoCompile);
  const builderPreference = useCircuitStore((state) => state.builderActive);
  const setBuilderActive = useCircuitStore((state) => state.setBuilderActive);
  const [mode, setMode] = useState<"pulse" | "gates">("pulse");
  const [builderOpened, setBuilderOpened] = useState(false);
  const builderActive = builderPreference ?? (mode === "gates" || /\.pulse\.json$/i.test(compiler.path));
  const [filesOpen, showFiles] = useState(() => window.matchMedia("(min-width: 64rem)").matches);
  const [pulseControlsOpen, showPulseControls] = useState(false);
  const [openFiles, setOpenFiles] = useState<string[]>([]);
  const outputPane = useRef<HTMLDivElement>(null);
  const [authoring, setAuthoring] = useState<
    { type: "source"; recorded?: { path: string; text: string }; imported?: { file: File; folder: string } } |
    { type: "experiment"; source: string; editing?: boolean; generated?: GeneratedRoutine }
  >();
  const [mappedLines, setMappedLines] = useState<number[]>([]);
  const [localJump, setLocalJump] = useState<SourceJump>();
  const jumpCounter = useRef(0);
  const isPulse = mode === "pulse";
  const hasPulseControls = browserRuntime && isPulse && !compiler.snapshot && /\.mlir$/i.test(compiler.path);
  const tabs = [...new Set([...openFiles, ...(!compiler.snapshot && compiler.path ? [compiler.path] : [])])];
  useEffect(() => {
    if (!compiler.path || compiler.snapshot) return;
    setOpenFiles(paths => paths.includes(compiler.path) ? paths : [...paths, compiler.path]);
  }, [compiler.path, compiler.snapshot]);

  function closeFile(path: string) {
    const index = tabs.indexOf(path);
    const remaining = tabs.filter(file => file !== path);
    setOpenFiles(remaining);
    if (!compiler.snapshot && path === compiler.path) compiler.selectPath(remaining[Math.min(index, remaining.length - 1)] ?? "");
  }
  useEffect(() => {
    if (active && new URLSearchParams(search).get("visual") === "recorded") {
      setMode("pulse");
      setBuilderActive(true);
    }
  }, [active, search, setBuilderActive]);
  useEffect(() => {
    if (builderActive) setBuilderOpened(true);
  }, [builderActive]);
  useEffect(() => {
    if (!active || compiler.loading || !compiler.recipe) return;
    const intent = new URLSearchParams(search);
    if (intent.get("edit") !== "experiment" || intent.get("recipe") !== compiler.recipe.path) return;
    setMode("pulse");
    setAuthoring({ type: "experiment", source: compiler.recipe.recipe.routine.source, editing: true });
    intent.delete("edit");
    navigate({ pathname: "/", search: intent.toString() }, { replace: true });
  }, [active, compiler.loading, compiler.recipe, navigate, search]);
  const containerRef = useRef<HTMLDivElement>(null);
  const sidebarDrag = useRef({ x: 0, width: DEFAULT_FILES_WIDTH });
  const leftPaneRef = useRef<HTMLDivElement>(null);
  const explorerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 920, height: 600 });
  const [verticalBudget, setVerticalBudget] = useState(640);
  const [hSplitRatio, setHSplitRatio] = useState(() => savedRatio("pulse-console-compiler-horizontal", DEFAULT_HORIZONTAL));
  const [vSplitRatio, setVSplitRatio] = useState(() => savedRatio("pulse-console-compiler-vertical", DEFAULT_VERTICAL));
  const [filesWidth, setFilesWidth] = useState(initialFilesWidth);
  const [dragging, setDragging] = useState(false);
  const stacked = dimensions.width < STACK_WIDTH * fontScale;
  const minPaneWidth = MIN_PANE_WIDTH * fontScale;
  const editorFontSize = Math.round((stacked ? 12 : 13) * fontScale);

  useEffect(() => {
    const container = containerRef.current;
    const left = leftPaneRef.current;
    const explorer = explorerRef.current;
    if (!container || !left || !explorer) return;
    const measure = () => {
      const { width } = container.getBoundingClientRect();
      const { height } = left.getBoundingClientRect();
      if (!width || !height) return;
      const budget = Math.max(580, window.innerHeight - explorer.getBoundingClientRect().top - window.scrollY - 24);
      setDimensions((old) => old.width === width && old.height === height ? old : { width, height });
      setVerticalBudget((old) => old === budget ? old : budget);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(left);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("pulse-console-compiler-horizontal", String(hSplitRatio));
      localStorage.setItem("pulse-console-compiler-vertical", String(vSplitRatio));
      localStorage.setItem(FILES_WIDTH_KEY, String(filesWidth));
    } catch { /* Private browsing can block local storage. */ }
  }, [filesWidth, hSplitRatio, vSplitRatio]);

  const { compile, save, canCompile, compileKey, busy, dirty, lastAttempt, externalLine, text: sourceText } = compiler;
  const recipePath = compiler.recipe?.path ?? compiler.result?.run.recipe_path;
  useEffect(() => {
    if (active && !compiler.loading && recipePath) setWorkspaceRecipe(recipePath);
  }, [active, compiler.loading, recipePath, setWorkspaceRecipe]);
  useEffect(() => {
    if (!active || authoring || !autoCompile || !isPulse || !canCompile || busy || lastAttempt.current === compileKey) return;
    const timer = window.setTimeout(compile, 650);
    return () => window.clearTimeout(timer);
  }, [active, authoring, autoCompile, isPulse, canCompile, busy, compileKey, compile, lastAttempt]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!active || authoring || !isPulse || (!event.ctrlKey && !event.metaKey)) return;
      if (event.target instanceof HTMLElement && event.target.closest("#pulse-assistant, #pulse-settings")) return;
      if (event.key === "Enter") {
        event.preventDefault();
        compile();
      }
      if (event.key.toLowerCase() === "s" && dirty) {
        event.preventDefault();
        save();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, authoring, compile, save, dirty, isPulse]);

  const split = useCallback((ratio: number, vertical: boolean) => {
    if (vertical) {
      const height = leftPaneRef.current?.clientHeight ?? MIN_BUILDER_HEIGHT + MIN_EDITOR_HEIGHT;
      setVSplitRatio(clamp(ratio, MIN_BUILDER_HEIGHT / height, 1 - MIN_EDITOR_HEIGHT / height));
    } else {
      const width = containerRef.current?.clientWidth ?? STACK_WIDTH;
      setHSplitRatio(clamp(ratio, minPaneWidth / width, 1 - minPaneWidth / width));
    }
  }, [minPaneWidth]);

  const drag = (event: PointerEvent<HTMLDivElement>, vertical: boolean) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const bounds = (vertical ? leftPaneRef.current : containerRef.current)?.getBoundingClientRect();
    if (!bounds) return;
    split(vertical ? (event.clientY - bounds.top) / bounds.height : (event.clientX - bounds.left) / bounds.width, vertical);
  };
  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };
  const keyResize = (event: KeyboardEvent<HTMLDivElement>, vertical: boolean) => {
    const increase = vertical ? "ArrowDown" : "ArrowRight";
    const decrease = vertical ? "ArrowUp" : "ArrowLeft";
    if (![increase, decrease, "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const current = vertical ? actualVertical : actualHorizontal;
    split(event.key === "Home" ? 0 : event.key === "End" ? 1 : current + (event.key === increase ? .03 : -.03), vertical);
  };
  const resizeFiles = (width: number) => setFilesWidth(Math.round(clamp(width, MIN_FILES_WIDTH, MAX_FILES_WIDTH)));
  const startFilesDrag = (event: PointerEvent<HTMLDivElement>) => {
    sidebarDrag.current = { x: event.clientX, width: filesWidth };
    startDrag(event);
  };
  const dragFiles = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    resizeFiles(sidebarDrag.current.width + event.clientX - sidebarDrag.current.x);
  };
  const keyResizeFiles = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "Home") resizeFiles(MIN_FILES_WIDTH);
    else if (event.key === "End") resizeFiles(MAX_FILES_WIDTH);
    else resizeFiles(filesWidth + (event.key === "ArrowRight" ? 16 : -16));
  };
  const actualHorizontal = clamp(hSplitRatio, minPaneWidth / dimensions.width, 1 - minPaneWidth / dimensions.width);
  const actualVertical = clamp(vSplitRatio, MIN_BUILDER_HEIGHT / dimensions.height, 1 - MIN_EDITOR_HEIGHT / dimensions.height);
  const jump = useMemo(() => localJump ?? (externalLine ? { line: externalLine, sequence: 0 } : undefined), [localJump, externalLine]);
  const toggleBuilder = () => setBuilderActive(!builderActive);
  const closeAuthoring = () => setAuthoring(undefined);

  return (
    <div ref={explorerRef} className={`pulse-compiler flex min-w-0 flex-col gap-3 ${stacked ? "is-stacked" : ""} ${dragging ? "is-dragging" : ""}`}
      style={stacked ? undefined : { height: verticalBudget }}>
      {active && authoring?.type === "source" && (
        <NewSourceDialog close={closeAuthoring} recorded={authoring.recorded} imported={authoring.imported} onCreated={(file) => {
          closeAuthoring();
          compiler.openCreatedSource(file);
        }} />
      )}
      {active && authoring?.type === "experiment" && (
        <ExperimentDialog close={closeAuthoring}
          sourcePath={authoring.source} sourceText={authoring.source === compiler.path ? sourceText : ""}
          paths={compiler.paths} recipes={compiler.allRecipes} hardware={compiler.hardware}
          existing={authoring.editing ? compiler.recipe ?? undefined : undefined} generated={authoring.generated}
          onSaved={(recipe) => { closeAuthoring(); compiler.openSavedRecipe(recipe); }}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="pl-page-head__title">Compiler Explorer</h1>
        {isPulse && <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs hover:border-[var(--accent)]"
            aria-expanded={filesOpen} aria-controls="compiler-workspace-files" onClick={() => showFiles(open => !open)}>Workspace files</button>
          {!browserRuntime && active && !compiler.snapshot && <RustRecorderBuild path={compiler.path} paths={compiler.paths}
            drafts={compiler.draftPaths} onCreated={compiler.openCreatedSource} onOpen={compiler.selectPath} />}
          {browserRuntime && BrowserRustSourceBuild && <Suspense fallback={null}>
            <BrowserRustSourceBuild path={compiler.path} paths={compiler.paths} drafts={compiler.draftPaths}
              visible={active && !compiler.snapshot} editorSource={sourceText} loading={compiler.loading}
              onCreated={compiler.openCreatedSource} />
          </Suspense>}
          {browserRuntime && BrowserPythonCompile && active && !compiler.snapshot && <Suspense fallback={null}>
            <BrowserPythonCompile path={compiler.path} paths={compiler.paths} source={sourceText} loading={compiler.loading}
              onCreated={compiler.openCreatedSource} onOpen={compiler.selectPath} />
          </Suspense>}
          {hasPulseControls && <button type="button" className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs hover:border-[var(--accent)] aria-expanded:border-[var(--accent)] aria-expanded:text-[var(--accent)]"
            aria-expanded={pulseControlsOpen} aria-controls="browser-pulse-controls" disabled={compiler.loading}
            onClick={() => showPulseControls(open => !open)}>Pulse controls</button>}
          {stacked && <button type="button" className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs hover:border-[var(--accent)]"
            onClick={() => {
              outputPane.current?.focus({ preventScroll: true });
              outputPane.current?.scrollIntoView({ block: "start" });
            }}>View output</button>}
        </div>}
      </div>

      {isPulse
        ? <CompilerToolbar
            onCompile={compile} onCancel={compiler.cancel} canCompile={canCompile} isCompiling={busy}
            canCancel={Boolean(compiler.pendingRun)} autoCompile={autoCompile} setAutoCompile={setAutoCompile}
            recipe={compiler.loading ? "" : compiler.recipe?.path ?? ""} recipes={compiler.recipes} onRecipe={compiler.selectRecipe}
            path={compiler.loading ? "" : compiler.path} target={compiler.loading ? "" : compiler.recipe?.recipe.target ?? ""}
            entry={compiler.recipe?.recipe.routine.entry ?? ""} point={compiler.point} points={compiler.points}
            onPoint={compiler.selectPoint} immutable={Boolean(compiler.snapshot)} dirty={dirty} requiresSave={compiler.requiresSave}
            onNewRecipe={() => setAuthoring({ type: "experiment", source: compiler.path })}
            onEditRecipe={() => setAuthoring({ type: "experiment", source: compiler.path, editing: true })}
          />
        : <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-2">
            <span className="text-xs text-[var(--muted)]">Gate scratchpad</span>
            <button className={stripButton} onClick={() => setMode("pulse")}>Pulse Compiler</button>
          </div>}
      {active && isPulse && !compiler.loading && compiler.recipe && !compiler.snapshot && (
        <ToolchainReadiness path={compiler.recipe.path} revision={compiler.recipe.revision} action="compile" access={toolchain} />
      )}

      <div className="compiler-workbench flex min-h-0 min-w-0 flex-1 gap-2"
        style={{ "--compiler-files-width": `${filesWidth}px` } as CSSProperties}>
        {isPulse && filesOpen && <><WorkspaceFiles paths={compiler.paths} experiments={compiler.allRecipes}
          activePath={compiler.snapshot ? "" : compiler.path} activeExperiment={compiler.recipe?.path} drafts={compiler.draftPaths}
          onOpen={source => { if (source !== compiler.path || compiler.snapshot) compiler.selectPath(source); }}
          onExperiment={compiler.selectRecipe} onNew={() => setAuthoring({ type: "source" })} onClose={() => showFiles(false)}
          onImport={(file, folder) => setAuthoring({ type: "source", imported: { file, folder } })} />
          <div className="compiler-files-separator pulse-compiler-separator group -mx-1 hidden w-1.5 shrink-0 cursor-col-resize items-center justify-center rounded hover:bg-[var(--accent)]/30"
            onPointerDown={startFilesDrag} onPointerMove={dragFiles} onLostPointerCapture={() => setDragging(false)}
            onKeyDown={keyResizeFiles} onDoubleClick={() => setFilesWidth(DEFAULT_FILES_WIDTH)} tabIndex={0}
            role="separator" aria-orientation="vertical" aria-label="Resize workspace files" aria-controls="compiler-workspace-files"
            aria-valuemin={MIN_FILES_WIDTH} aria-valuemax={MAX_FILES_WIDTH} aria-valuenow={filesWidth}>
            <div className="h-8 w-0.5 rounded-full bg-[var(--muted)]/30 transition-colors group-hover:bg-[var(--accent)]" />
          </div>
        </>}
        <div ref={containerRef} className="pulse-compiler-panes flex min-w-0 flex-1 overflow-hidden rounded-lg border border-[var(--border)]">
        <div ref={leftPaneRef} className="pulse-compiler-left flex min-w-0 flex-col overflow-hidden"
          style={stacked ? undefined : { width: `${actualHorizontal * 100}%` }}>
          <div id="compiler-builder" hidden={!builderActive} className="pulse-compiler-builder flex min-w-0 flex-col overflow-hidden"
                style={stacked ? undefined : { height: `${actualVertical * 100}%` }}>
                <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-2">
                  <span className="mr-auto text-[10px] uppercase tracking-wide text-[var(--muted)]">{isPulse ? "Pulse Builder" : "Circuit Builder"}</span>
                  <button className={stripButton} onClick={() => setMode("pulse")} aria-pressed={isPulse}>Pulse</button>
                  {!browserRuntime && <button className={stripButton} onClick={() => setMode("gates")} aria-pressed={!isPulse}>Gates</button>}
                  {!stacked && <button className={stripButton} title="Restore the original pane split sizes"
                    onClick={() => { setHSplitRatio(DEFAULT_HORIZONTAL); setVSplitRatio(DEFAULT_VERTICAL); }}>Reset splits</button>}
                  <button className={stripButton} onClick={toggleBuilder}>Collapse</button>
                </div>
                <div className="min-h-0 flex-1 overflow-auto">
                  <div hidden={!isPulse} className="h-full">
                    {(builderOpened || builderActive) && (
                      <PulseBuilderFrame contextReady={!compiler.loading} source={compiler.path} recipe={compiler.recipe?.path} onDraft={compiler.editGenerated} onCompiled={compiler.loadBuilderResult} onSaved={compiler.refreshSavedGraph}
                        onRegister={generated => setAuthoring({ type: "experiment", source: generated.path, generated })}
                      />
                    )}
                  </div>
                  {!isPulse && <CircuitBuilder />}
                </div>
              </div>
              {!stacked && builderActive && <div
                onPointerDown={startDrag} onPointerMove={(event) => drag(event, true)} onLostPointerCapture={() => setDragging(false)}
                onKeyDown={(event) => keyResize(event, true)} tabIndex={0}
                className="pulse-compiler-separator group relative z-10 flex h-1.5 shrink-0 cursor-row-resize items-center justify-center bg-[var(--border)]/50 transition-colors hover:bg-[var(--accent)]/30"
                role="separator" aria-orientation="horizontal" aria-label="Resize builder and source editor"
                aria-controls="compiler-builder" aria-valuenow={Math.round(actualVertical * 100)}>
                <div className="h-0.5 w-8 rounded-full bg-[var(--muted)]/30 transition-colors group-hover:bg-[var(--accent)]" />
              </div>}
          {hasPulseControls && pulseControlsOpen && <BrowserPulseControls key={compiler.path} source={sourceText}
            disabled={compiler.loading} onEdit={compiler.edit} />}
          <div className="pulse-compiler-source flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {isPulse && (tabs.length > 0 || compiler.snapshot) && <div className="flex min-w-0 shrink-0 items-stretch overflow-x-auto border-b border-[var(--border)] bg-[var(--bg)]" aria-label="Open files">
              {tabs.map(path => {
                const active = !compiler.snapshot && compiler.path === path;
                const filename = path.split("/").pop();
                return <div key={path} className={`flex shrink-0 items-stretch border-r border-[var(--border)] ${active ? "bg-[var(--panel)] text-[var(--text)]" : "text-[var(--muted)]"}`}>
                  <button type="button" title={path} aria-pressed={active} className="px-2.5 py-2 text-xs" onClick={() => { if (!active) compiler.selectPath(path); }}>
                    {filename}{compiler.draftPaths.includes(path) && <span aria-label="Unsaved changes"> ●</span>}
                  </button>
                  <button type="button" className="min-w-[24px] px-2 text-xs hover:bg-[var(--border)]/30" aria-label={`Close ${path}`} onClick={() => closeFile(path)}>×</button>
                </div>;
              })}
              {compiler.snapshot && <span className="shrink-0 bg-[var(--panel)] px-3 py-2 text-xs" title={compiler.path}>
                {compiler.path.split("/").pop()} · Recorded
              </span>}
            </div>}
            {isPulse && !compiler.loading && compiler.path.endsWith(".pulse.json") &&
              <VisualTimeline key={compiler.path} text={sourceText} path={compiler.path}
                readOnly={Boolean(compiler.snapshot)} onEdit={compiler.edit} />}
            <div className="min-h-0 min-w-0 flex-1">
            {isPulse ? <SourceEditor
              path={compiler.path}
              value={sourceText} snapshot={compiler.snapshot} loading={compiler.loading} notice={compiler.notice} fontSize={editorFontSize}
              dirty={dirty} mappedLines={mappedLines} jump={jump} builderActive={builderActive}
              toggleBuilder={toggleBuilder} onPath={(path) => { setLocalJump(undefined); compiler.selectPath(path); }}
              onNewSource={() => setAuthoring({ type: "source" })}
              capturedInput={compiler.sourceInput}
              showWorkingFile={!compiler.sourceInput || compiler.paths.includes(compiler.path)}
              onUseCapturedDraft={compiler.sourceInput && !compiler.loading && compiler.paths.includes(compiler.path)
                ? () => void compiler.editGenerated({ path: compiler.path, text: sourceText }) : undefined}
              onEdit={compiler.edit} onSave={save} onReload={compiler.reload}
            /> : <GateSourceEditor toggle={toggleBuilder} expanded={builderActive} fontSize={editorFontSize} />}
            </div>
          </div>
        </div>

        {!stacked && <div
          onPointerDown={startDrag} onPointerMove={(event) => drag(event, false)} onLostPointerCapture={() => setDragging(false)}
          onKeyDown={(event) => keyResize(event, false)} tabIndex={0}
          className="pulse-compiler-separator group relative z-10 flex w-1.5 shrink-0 cursor-col-resize items-center justify-center bg-[var(--border)]/50 transition-colors hover:bg-[var(--accent)]/30"
          role="separator" aria-orientation="vertical" aria-label="Resize source and output panels"
          aria-controls="compiler-output" aria-valuenow={Math.round(actualHorizontal * 100)}>
          <div className="h-8 w-0.5 rounded-full bg-[var(--muted)]/30 transition-colors group-hover:bg-[var(--accent)]" />
        </div>}

        <div ref={outputPane} id="compiler-output" tabIndex={-1} role="region" aria-label="Compiler output"
          className="pulse-compiler-output flex min-w-0 flex-1 scroll-mt-24 flex-col overflow-hidden">
          {isPulse ? <OutputPanel
            result={compiler.result} busy={busy} error={compiler.error} source={compiler.path} sourceText={sourceText} fontSize={editorFontSize}
            revision={compiler.revision} recipeRevision={compiler.recipe?.revision} selectedPoint={compiler.recipe ? compiler.point : undefined} saved={!dirty} snapshot={compiler.snapshot}
            onJump={(path, line, run, openSnapshot) => {
              if (openSnapshot) { setLocalJump(undefined); compiler.showSource(path, line, run); }
              else setLocalJump({ line, sequence: ++jumpCounter.current });
            }}
            onMappedLines={setMappedLines} onController={compiler.showController}
            onSaveMlir={(text, run, point) => {
              const suffix = point === undefined ? "" : `-point-${point + 1}`;
              setAuthoring({ type: "source", recorded: { path: `routines/scheduled-${run.id.slice(0, 8)}${suffix}.mlir`, text } });
            }}
          /> : <p className="p-3 text-xs text-[var(--muted)]">Open Pulse to compile a registered pulse experiment.</p>}
        </div>
      </div>
      </div>
    </div>
  );
};

export default CompilerTab;
