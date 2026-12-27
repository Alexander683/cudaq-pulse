# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture Python controller memory option values and the native diagnostics they select."""

import json
from pathlib import Path

import cudaq_pulse as pulse
from cudaq_pulse.controller import ControllerLimitError, WaveformMemoryScope


@pulse.kernel
def two_shapes(a, b):
    drive(get_drive_line(a), square(16, 0.25))
    drive(get_drive_line(b), gaussian(16, 0.25, 4))


def main():
    source = {
        "format": "cudaq-pulse.system/1",
        "name": "waveform_scope",
        "model": {"kind": "transmon"},
        "clock_ghz": 1.0,
        "qudits": [
            {
                "index": index,
                "frequency_hz": 5.0e9 + index * 1e8,
                "anharmonicity_hz": -2.0e8,
                "t1_us": 0.0,
                "t2_star_us": 0.0,
            }
            for index in range(2)
        ],
    }
    system = pulse.QuantumSystem.from_dict(source)
    options = {
        "default scope": {"waveform_memory_samples": 16.0},
        "per-line shortage": {"waveform_memory": "per_line", "waveform_memory_samples": 15},
        "shared fits": {"waveform_memory": "shared", "waveform_memory_samples": 32},
        "shared shortage": {"waveform_memory": "shared", "waveform_memory_samples": 31},
        "unbounded": {"waveform_memory": "shared", "waveform_memory_samples": None},
    }
    cases = {}
    for name, raw in options.items():
        control = pulse.Controller(**raw)
        hardware = pulse.ControlSystem(controllers=[control])
        compiled = pulse.compile(two_shapes, quantum_system=system, control_system=hardware)
        try:
            compiled.lower(*system.qudits)
        except ControllerLimitError as error:
            violations = list(error.violations)
        else:
            violations = []
        cases[name] = {
            "input": raw,
            "scope": str(control.waveform_memory),
            "samples": control.waveform_memory_samples,
            "serialized_scope": control.as_dict().get("waveform_memory"),
            "violations": violations,
        }
    rejected = {
        "waveform_memory": ["global", None, 1],
        "waveform_memory_samples": [False, 0, 0.5],
    }
    for field, values in rejected.items():
        for value in values:
            try:
                pulse.Controller(**{field: value})
            except pulse.InvalidValueError:
                continue
            raise AssertionError(f"{field} accepted {value!r}")
    fixture = {
        "members": {member.name: str(member) for member in WaveformMemoryScope},
        "source": source,
        "cases": cases,
        "rejected": rejected,
    }
    Path(__file__).with_name("waveform_memory_scope.json").write_text(
        json.dumps(fixture, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
