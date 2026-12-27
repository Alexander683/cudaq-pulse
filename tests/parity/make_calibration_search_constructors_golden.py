# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture directly constructed Python search states and their next steps."""

import json
import math
from pathlib import Path

from cudaq_pulse.classical.calibration import (
    GoldenSection,
    NelderMead,
    golden_section_step,
    nelder_mead_step,
)


def floats(state):
    return [None if math.isnan(value) else value for value in state.as_floats()]


def main():
    result = {}
    for name, state, step in (
        ("golden", GoldenSection(-2.0, 4.0, -0.5, 2.0, 0.4, 3.0, 0.01), golden_section_step),
        (
            "nelder",
            NelderMead(
                ((1.0, 0.0), (2.0, 0.0), (1.0, 1.0)), (3.0, 2.0, 4.0), 1, 2, (2.0, -1.0), 1.25, 0.02
            ),
            nelder_mead_step,
        ),
    ):
        next_state, point, done = step(state, 0.5)
        result[name] = {
            "state": floats(state),
            "next_state": floats(next_state),
            "point": point,
            "done": done,
        }
    Path(__file__).with_name("calibration_search_constructors.json").write_text(
        json.dumps(result, allow_nan=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
