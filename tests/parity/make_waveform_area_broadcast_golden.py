# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Record Python's explicit qudit selection on a broadcast area waveform."""

import json
from pathlib import Path

import cudaq_pulse as pulse
from cudaq_pulse.controller import sample_waveform

GOLDEN = Path(__file__).with_name("waveform_area_broadcast.json")


@pulse.kernel
def rotate_on_broadcast(a, chosen):
    line = get_drive_line(a)
    envelope = gaussian(40, area=2.0, tone=line.tone, qudit=chosen)
    drive(line, envelope)


@pulse.kernel
def rotate_in_expanded_loop(a, chosen):
    line = get_drive_line(a)
    envelope = gaussian(40, area=2.0, tone=line.tone, qudit=chosen)
    for _ in range(3):
        envelope = -envelope
        drive(line, envelope)


def system_description(shared_scale):
    broadcast = {"qudits": [0, 1], "name": "shared", "broadcast": True, "frequency_hz": 5.1e9}
    if shared_scale is not None:
        broadcast["amplitude_scale_rad_per_ns"] = shared_scale
    return {
        "format": "cudaq-pulse.system/1",
        "name": "broadcast_area",
        "clock_ghz": 2.0,
        "model": {"kind": "transmon"},
        "qudits": [
            {
                "index": carrier,
                "frequency_hz": 5.0e9 + carrier * 0.1e9,
                "anharmonicity_hz": -2.0e8,
                "t1_us": 0.0,
                "t2_star_us": 0.0,
                "drive": {
                    "kind": "microwave",
                    "amplitude_scale_rad_per_ns": rate,
                },
            }
            for carrier, rate in enumerate((0.5, 0.6, 0.7))
        ],
        "control_system": {
            "controllers": [
                {
                    "drive_lines": [broadcast, 2],
                    "readout_lines": [0, 1, 2],
                }
            ]
        },
    }


def describe_drives(lowered, selected):
    events = lowered.export_to_controller()["events"]
    return [
        {
            "selected": selected,
            "members": event["qudits"],
            "frequency_hz": event["frequency_hz"],
            "duration": event["duration_cycles"],
            "center_amplitude": float(
                sample_waveform(event["waveform"], event["duration_cycles"])[
                    event["duration_cycles"] // 2
                ].real
            ),
        }
        for event in events
        if event["kind"] == "drive"
    ]


def fixture(shared_scale):
    source = system_description(shared_scale)
    system = pulse.QuantumSystem.from_dict(source)
    qudits = system.qudits
    compiled = pulse.compile(rotate_on_broadcast, quantum_system=system)
    cases = []
    for selected in (0, 1):
        (drive,) = describe_drives(compiled.lower(qudits[1 - selected], qudits[selected]), selected)
        cases.append(drive)
    expanded = describe_drives(rotate_in_expanded_loop.lower(qudits[0], qudits[1]), 1)
    try:
        compiled.lower(qudits[0], qudits[2])
    except pulse.CompilationError as error:
        assert "qudit= is qudit 2" in str(error), error
        rejected = str(error.code)
    else:
        raise AssertionError("an out-of-range broadcast selection unexpectedly compiled")
    return {"system": source, "cases": cases, "expanded": expanded, "rejected": rejected}


if __name__ == "__main__":
    data = [fixture(None), fixture(0.8)]
    GOLDEN.write_text(json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8")
