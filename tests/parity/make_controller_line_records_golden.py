# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture system-file records for Python's physical controller lines."""

import json
import math
from pathlib import Path

from cudaq_pulse import Controller, ns
from cudaq_pulse.controller import DriveLine, ReadoutLine
from cudaq_pulse.quantum_systems.base import DragPulse, VirtualZ


def configuration_fixture():
    controller = Controller(
        clock_ghz=2.0,
        drive_lines=[
            DriveLine(0),
            DriveLine(
                1,
                delay_ns=4 * ns,
                name="ef",
                transition=(1, 2),
                amplitude_scale_rad_per_ns=0.15,
                max_slew_per_ns=math.inf,
                max_frequency_offset_hz=0.0,
                max_instructions=12,
                reaches_moving=True,
                feedback_from=["feed", 1, "feed"],
                calibrations={
                    "x90": DragPulse(duration_ns=40.0, sigma_ns=10.0, amplitude=0.2),
                    "z": VirtualZ(phase_rad=math.pi),
                },
            ),
            DriveLine([2, 3], max_concurrent_tones=2),
            DriveLine([4, 5], broadcast=True, frequency_hz=5.1e9, name="lab's global"),
        ],
        readout_lines=[
            ReadoutLine(1, return_delay_ns=9 * ns),
            ReadoutLine(
                [3, 2],
                delay_ns=2.5 * ns,
                name="feed",
                max_concurrent_tones=2,
                max_instructions=16,
                transition=(0, 2),
                return_delay_ns={2: 15 * ns},
            ),
            ReadoutLine([4, 5], return_delay_ns={4: 8 * ns, 5: 8 * ns}),
        ],
    )
    data = controller.as_dict()
    records = {key: data[key] for key in ("drive_lines", "readout_lines")}
    records["display"] = {
        "drive_lines": [repr(line) for line in controller.drive_lines],
        "readout_lines": [repr(line) for line in controller.readout_lines],
    }
    return records


def main():
    Path(__file__).with_name("controller_line_records.json").write_text(
        json.dumps(configuration_fixture(), indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
