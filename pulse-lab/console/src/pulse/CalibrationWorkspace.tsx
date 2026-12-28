// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useState } from "react";
import SweepsTab from "../components/sweeps/SweepsTab";
import CalibrationDatabase from "./CalibrationDatabase";
import PulseCalibration from "./PulseCalibration";
import type { ToolchainAccess } from "./ToolchainReadiness";
import type { Workspace } from "./Workspace";

export default function CalibrationWorkspace({ workspace, toolchain, recipeRevision, onRecipeSaved }: {
  workspace: Workspace; toolchain: ToolchainAccess; recipeRevision?: number; onRecipeSaved: () => void;
}) {
  const [archiveVersion, setArchiveVersion] = useState(0);

  return (
    <div className="min-w-0 space-y-5">
      <h1 className="text-lg font-black tracking-tight">Calibration</h1>
      <SweepsTab embedded toolchain={toolchain} recipeRevision={recipeRevision}
        onCalibrationChange={() => setArchiveVersion(version => version + 1)} beforeBuilder={picker => <>
        {picker && <div className="max-w-md">{picker}</div>}
        <CalibrationDatabase workspace={workspace} showExperimentPicker={false}
          recipeRevision={recipeRevision} onRecipeSaved={onRecipeSaved} />
      </>} />
      <PulseCalibration refreshKey={archiveVersion} />
    </div>
  );
}
