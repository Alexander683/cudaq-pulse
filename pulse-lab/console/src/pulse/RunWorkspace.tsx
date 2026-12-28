// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { Link, useSearchParams } from "react-router-dom";
import RecordedController from "../components/controller/ControllerTab";
import SweepsTab from "../components/sweeps/SweepsTab";
import type { ToolchainAccess } from "./ToolchainReadiness";

const deviceLink = "inline-block rounded border border-[var(--border)] px-2 py-1 text-xs hover:border-[var(--accent)]";

export default function RunWorkspace({ toolchain, recipeRevision }: {
  toolchain: ToolchainAccess; recipeRevision?: number;
}) {
  const [search] = useSearchParams();
  return (
    <div className="min-w-0 space-y-4">
      <div className="pl-page-head">
        <div>
          <h1 className="pl-page-head__title">Run</h1>
          <p className="pl-page-head__lede">Execute the saved recipe, then step through its recorded schedule, readout and artifacts.</p>
        </div>
      </div>
      <SweepsTab mode="experiment" embedded toolchain={toolchain} recipeRevision={recipeRevision} renderInspection={({ recipe, ...selection }) => {
        const run = selection.run;
        const recorded = run?.recipe_path && run.execution?.mode !== "recorded" ? run : null;
        const separate = recorded && recipe && recorded.recipe_path !== recipe.path;
        const device = recipe && new URLSearchParams({ recipe: recipe.path });
        const snapshot = recorded && new URLSearchParams({ recipe: recorded.recipe_path, run: recorded.id });
        if (separate) snapshot?.set("working_recipe", recipe.path);
        if (snapshot && search.get("run") === recorded?.id) {
          const point = search.get("point");
          if (point !== null) snapshot.set("point", point);
          if (search.get("view") === "measurements") snapshot.set("view", "measurements");
        }
        return <RecordedController {...selection} actions={
          <div className="flex flex-wrap gap-2">
            {device && (!recorded || separate) && <Link className={deviceLink} to={`/device?${device}`}>
              {separate ? "Working experiment device" : "View device configuration"}
            </Link>}
            {snapshot && <Link className={deviceLink} to={`/device?${snapshot}`}>
              {separate || !recipe ? "View recorded device" : "View device configuration"}
            </Link>}
          </div>
        } />;
      }} />
    </div>
  );
}
