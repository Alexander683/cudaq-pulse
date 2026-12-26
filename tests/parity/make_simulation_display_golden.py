# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture Python result and measurement text for the Rust simulation P12 test."""

import json
from dataclasses import replace
from pathlib import Path

import numpy as np
from cudaq_pulse import SimulationResult, SweepResult
from cudaq_pulse.runtime.simulate import Branch, Measurement


def run():
    root = Measurement(0, (), 7, 1.0, 4.0)
    repeated = Measurement(1, (2,), 7, 4.0, 5.0)
    nested = Measurement(2, (3, 4), 7, 5.0, 9.0)
    branch = Branch((0,), 1.0)
    exact = SimulationResult(
        np.array([[1.0, 0.0], [0.0, 0.0]], dtype=np.complex128),
        (2,),
        (7,),
        [root],
        [branch],
        times_ns=(-0.0, 4.0),
    )
    sampled = replace(
        exact,
        measurements=[root, repeated, nested],
        branches=[branch, branch],
        records=np.array([[0, 0, 0]]),
        times_ns=(1.0, 9.0),
        acceptance=0.333333333,
    )
    tiny = replace(exact, acceptance=1.23e-8, records=np.array([[0], [0]]))
    cases = {
        "Measurement at root": root,
        "Measurement in a retained loop": repeated,
        "Measurement in nested loops": nested,
        "Exact result": exact,
        "Sampled result": sampled,
        "Tiny acceptance": tiny,
        "Acceptance at notation boundary": replace(exact, acceptance=0.000099999999),
        "Acceptance rounded to one": replace(exact, acceptance=0.999999999),
        "Sweep with one member": SweepResult([exact], (1,)),
        "Scalar sweep": SweepResult([exact], ()),
        "Sweep with multiple axes": SweepResult([exact, tiny], (1, 2)),
    }
    values = {name: str(value) for name, value in cases.items()}
    Path(__file__).with_name("simulation_display.json").write_text(
        json.dumps(values, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    run()
