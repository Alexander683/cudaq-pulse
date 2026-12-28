# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture Python schedule representations with concrete and runtime pulse values."""

import json
from pathlib import Path

import cudaq_pulse as pulse
from cudaq_pulse.ops import (
    acquire,
    drive,
    gaussian,
    get_drive_line,
    get_readout_line,
    probe,
    shift_phase,
    square,
    sync,
    wait,
)

GOLDEN = Path(__file__).with_name("detail_display.json")


@pulse.kernel
def snapshot(qudit):
    d = get_drive_line(qudit)
    r = get_readout_line(qudit)
    drive(d, gaussian(32, 0.1, 8.0))
    shift_phase(d.tone, 0.5)
    wait(d, 12)
    sync(d, r)
    signal = probe(r, square(40, 0.05))
    acquire(signal, 4, square(8, 1.0), ((0.0, 0.0, 0.002), (1.0, 0.0, 0.0)))


@pulse.classical(max_latency_ns=20)
def gain() -> float:
    return 0.125


@pulse.kernel
def symbolic_snapshot(qudit):
    line = get_drive_line(qudit)
    offset = gain.submit().result() + 0.125
    shift_phase(line.tone, offset * 2.0)
    drive(line, square(40, offset * 0.25))
    drive(line, square(40, offset * offset + 0.25))
    drive(line, gaussian(40, offset * 0.125, 8.0) + square(40, 0.05))


def display_cases(detail):
    return {
        "detail": repr(detail),
        "events": [repr(event) for event in detail.events],
        "acquisitions": [repr(window) for window in detail.acquisitions],
    }


def fixture():
    source = {
        "format": "cudaq-pulse.system/1",
        "name": "detail_display",
        "clock_ghz": 2.0,
        "model": {"kind": "transmon"},
        "qudits": [
            {
                "index": 0,
                "frequency_hz": 5e9,
                "anharmonicity_hz": -300e6,
                "t1_us": 0.0,
                "t2_star_us": 0.0,
            }
        ],
    }
    system = pulse.QuantumSystem.from_dict(source)
    qudit = system.qudits[0]
    concrete = pulse.compile(snapshot, quantum_system=system, schedule="asap").lower(qudit)
    symbolic = pulse.compile(symbolic_snapshot, quantum_system=system, schedule="asap").lower(qudit)
    control = {
        "controllers": [
            {
                "clock_ghz": 2.0,
                "max_fine_delay_ns": 0.375,
                "fine_delay_step_ns": 0.125,
                "drive_lines": [{"qudit": 0, "delay_ns": 0.125}],
                "readout_lines": [0],
            }
        ]
    }
    delayed_system = pulse.QuantumSystem.from_dict({**source, "control_system": control})
    delayed = pulse.compile(snapshot, quantum_system=delayed_system, schedule="asap").lower(
        delayed_system.qudits[0]
    )
    delayed_detail = repr(delayed.detail())
    assert repr(delayed.detail(controller=0)) == delayed_detail
    return {
        "system": source,
        **display_cases(concrete.detail()),
        "symbolic": display_cases(symbolic.detail()),
        "fine_delay": {"control_system": control, "detail": delayed_detail},
    }


if __name__ == "__main__":
    GOLDEN.write_text(json.dumps(fixture(), indent=2) + "\n", encoding="utf-8")
