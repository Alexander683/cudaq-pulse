# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture declaration metadata and the call manifest for classical timing modes."""

import json
from pathlib import Path

import cudaq_pulse as pulse
from cudaq_pulse.classical import ClassicalFunction, emulation
from cudaq_pulse.ops import drive, get_drive_line, square


def identity(value: float) -> float:
    return value


def lowered_for(function, system):
    @pulse.kernel
    def scheduled(q):
        function.submit(0.25)
        drive(get_drive_line(q), square(20, 0.25))

    return pulse.compile(scheduled, quantum_system=system).lower(system.qudits[0])


def fixture():
    source = {
        "name": "classical declaration options",
        "qudits": [
            {
                "index": 0,
                "frequency_hz": 5e9,
                "anharmonicity_hz": -2e8,
                "t1_us": 0,
                "t2_star_us": 0,
            }
        ],
        "control_system": {
            "controllers": [{"drive_lines": [0], "readout_lines": [0]}],
            "links": {"control": {"fixed_ns": 5.0, "slot_bytes": 128, "slots": 3}},
        },
    }
    system = pulse.QuantumSystem.from_dict(source)
    cases = []
    for mode, timeout, submit in (
        ("bounded", None, "lazy"),
        ("timeout", 17.0, "eager"),
        ("blocking", None, "eager"),
    ):
        function = ClassicalFunction(
            identity,
            name=f"{mode}_choice",
            min_latency_ns=3.0,
            nominal_latency_ns=5.0,
            max_latency_ns=10.0,
            latency_mode=mode,
            timeout_ns=timeout,
            submit=submit,
            deadline_ns=25.0,
            reaction_deadline_ns=30.0,
            link="control",
        )

        lowered = lowered_for(function, system)
        cases.append(
            {
                "mode": mode,
                "manifest": emulation.manifest(lowered),
                "callable": next(
                    line.strip()
                    for line in lowered.mlir().splitlines()
                    if "classical.callable" in line
                ),
            }
        )
    return {"system": source, "cases": cases}


if __name__ == "__main__":
    Path(__file__).with_name("classical_declaration_options.json").write_text(
        json.dumps(fixture(), indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
