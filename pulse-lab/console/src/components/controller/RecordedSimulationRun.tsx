import { useId, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { rpc } from "../../pulse/rpc";
import type { RecordedRun } from "./recordedTypes";

const finished = new Set(["succeeded", "failed", "cancelled", "interrupted"]);

export default function RecordedSimulationRun({ run, disabled, refresh }: {
  run: RecordedRun;
  disabled: boolean;
  refresh: () => void;
}) {
  const [search] = useSearchParams();
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState<string>();
  const [error, setError] = useState<string>();
  const note = useId();
  const inputRevision = run.input_revision;
  const canReproduce = run.action === "run" && run.execution?.mode === "simulator"
    && finished.has(run.status) && Boolean(inputRevision);
  const canCancel = Boolean(run.reproduced_from) && (run.status === "queued" || run.status === "running");

  function openRun(id: string) {
    const params = new URLSearchParams({ run: id });
    const workingRecipe = search.get("recipe");
    if (workingRecipe !== null) params.set("recipe", workingRecipe);
    return { pathname: "/run", search: params.toString(), hash: "program" };
  }

  async function updateRun(action: "reproduce" | "cancel") {
    if (disabled || pending) return;
    setError(undefined);
    setPending(true);
    try {
      if (action === "reproduce") {
        const result = await rpc<{ id: string }>("reproduce_run", { id: run.id, input_revision: inputRevision });
        setSubmitted(result.id);
      } else {
        await rpc("cancel_run", { id: run.id });
      }
      refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(false);
    }
  }

  if (!canReproduce && !run.reproduced_from) return null;

  return <div className="space-y-2 border-t border-[var(--border)] pt-3 text-xs">
    {run.reproduced_from && <p className="break-words">
      Reproduced from <Link to={openRun(run.reproduced_from)} title={run.reproduced_from}
        aria-label={`Inspect source run ${run.reproduced_from.slice(0, 12)}`}
        className="font-mono text-[var(--accent)] underline underline-offset-2">{run.reproduced_from.slice(0, 12)}</Link>
    </p>}
    {canReproduce && <p id={note} className="text-[var(--muted)]">
      Reproduce this simulation with its captured recipe, source, profiles, and point bindings. It uses the available toolchain and dependencies.
    </p>}
    {(canReproduce || canCancel) && <button type="button" disabled={disabled || pending} aria-describedby={canReproduce ? note : undefined}
      className="rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-1 hover:border-[var(--accent)] disabled:opacity-40"
      onClick={() => void updateRun(canReproduce ? "reproduce" : "cancel")}>
      {canReproduce ? pending ? "Starting simulation…" : "Reproduce simulation" : pending ? "Cancelling simulation…" : "Cancel reproduced simulation"}
    </button>}
    {submitted && <p role="status">Reproduction submitted. <Link to={openRun(submitted)}
      className="text-[var(--accent)] underline underline-offset-2">Inspect new run</Link></p>}
    {error && <p role="alert" className="break-words text-[var(--danger)]">{error}</p>}
  </div>;
}
