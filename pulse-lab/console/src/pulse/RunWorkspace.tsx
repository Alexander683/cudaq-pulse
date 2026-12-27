import { Link } from "react-router-dom";
import RecordedController from "../components/controller/ControllerTab";
import SweepsTab from "../components/sweeps/SweepsTab";
import type { ToolchainAccess } from "./ToolchainReadiness";

export default function RunWorkspace({ toolchain, recipeRevision }: {
  toolchain: ToolchainAccess; recipeRevision?: number;
}) {
  return (
    <div className="min-w-0 space-y-4">
      <h1 className="text-lg font-black tracking-tight">Run</h1>
      <SweepsTab mode="experiment" embedded toolchain={toolchain} recipeRevision={recipeRevision} renderInspection={({ recipe, ...selection }) =>
        <RecordedController {...selection} actions={recipe &&
          <Link className="inline-block rounded border border-[var(--border)] px-2 py-1 text-xs hover:border-[var(--accent)]"
            to={`/device?${new URLSearchParams({ recipe: recipe.path, ...(selection.run ? { run: selection.run.id } : {}) })}`}>View device configuration</Link>} />
      } />
    </div>
  );
}
