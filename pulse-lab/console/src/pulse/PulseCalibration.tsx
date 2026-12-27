import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Panel from "../components/common/Panel";
import { rpc } from "./rpc";

interface Calibration {
  id: string;
  parameter: string;
  status: string;
  run_id: string;
  backend: string;
  target: string;
  analysis: { value?: number; unit?: string; method?: string };
}

export default function PulseCalibration({ refreshKey = 0 }: { refreshKey?: number }) {
  const [records, setRecords] = useState<Calibration[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  useEffect(() => {
    let active = true;
    setError("");
    rpc<Calibration[]>("list_calibrations").then(items => {
      if (active) setRecords(items);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { active = false; };
  }, [refreshKey]);

  async function promote(id: string) {
    setBusy(id);
    setError("");
    try {
      const change = await rpc<Calibration>("promote_calibration", { id });
      setRecords(items => items?.map(item => item.id === id ? change : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy("");
    }
  }

  return <div id="archive" className="min-w-0 scroll-mt-24">
      <Panel title="Calibration revisions">
        {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
        {!records && !error && <p role="status" className="text-sm text-[var(--muted)]">Loading revisions…</p>}
        {records?.length === 0 && <p className="text-sm text-[var(--muted)]">No calibration revisions are recorded in this project.</p>}
        <ul className="space-y-2">
          {records?.map(record => <li key={record.id} className="space-y-2 rounded-md border border-[var(--border)] p-3 text-xs">
            <strong className="break-all">{record.parameter}</strong>
            <p className="text-[var(--muted)]">{[record.analysis.value, record.analysis.unit, record.target, record.backend, record.status].filter(value => value !== undefined).join(" · ")}</p>
            <div className="flex flex-wrap gap-3">
              <Link className="text-[var(--accent)]" to={"/run?" + new URLSearchParams({ run: record.run_id })}>Source run</Link>
              {record.status === "proposed" && <button type="button" disabled={Boolean(busy)} className="text-[var(--accent)]"
                onClick={() => void promote(record.id)}>Promote calibration</button>}
            </div>
          </li>)}
        </ul>
      </Panel>
  </div>;
}
