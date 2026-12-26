# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Export Python's fixed- and solved-duration Gaussian area sweeps for Rust."""

import json
import math
from pathlib import Path

import cudaq_pulse as pulse

GOLDEN = Path(__file__).with_name("waveform_area.json")


@pulse.kernel
def rabi(q, area: float):
    d = get_drive_line(q)
    drive(d, gaussian(40 * pulse.ns, area=area, tone=d.tone))


@pulse.kernel
def rabi_length(q, area: float):
    d = get_drive_line(q)
    drive(d, gaussian(amplitude=0.05, area=area, tone=d.tone))


def fixture():
    """Sweep signed areas on the preset, an explicitly tuned drive, and a calibrated drive."""
    areas = [-math.pi + 2.0 * math.pi * k / 50.0 for k in range(51)]
    length_areas = [math.pi * k / 4 for k in range(-4, 5)]
    cases = []
    for source in (
        {"name": "transmon_surface17"},
        inline_system(1.03),
        inline_system(None),
    ):
        system = pulse.QuantumSystem.from_dict(source)
        compiled = pulse.compile(rabi, quantum_system=system)
        amplitudes = []
        for area in areas:
            (event,) = compiled.lower(system.qudits[0], area).export_to_controller()["events"]
            assert event["start_cycles"] == 0
            waveform = event["waveform"]
            assert waveform["shape"] == "gaussian"
            params = waveform["params"]
            assert (params["duration"], params["sigma"]) == (80, 20)
            amplitudes.append(params["amplitude"])
        assert compiled.cache_info().compiled == 1
        length_compiled = pulse.compile(rabi_length, quantum_system=system)
        solved = []
        for area in length_areas:
            (event,) = length_compiled.lower(system.qudits[0], area).export_to_controller()[
                "events"
            ]
            params = event["waveform"]["params"]
            solved.append(
                {
                    "duration": int(params["duration"]),
                    "amplitude": params["amplitude"],
                    "sigma": params["sigma"],
                }
            )
        assert length_compiled.cache_info().compiled == 1
        cases.append({"system": source, "amplitudes": amplitudes, "solved": solved})
    return {"areas": areas, "length_areas": length_areas, "cases": cases}


def inline_system(rate):
    return {
        "format": "cudaq-pulse.system/1",
        "name": "measured_drive" if rate is not None else "published_x",
        "clock_ghz": 2.0,
        "model": {"kind": "transmon"},
        "qudits": [
            {
                "index": 0,
                "frequency_hz": 5.0e9,
                "anharmonicity_hz": -2.0e8,
                "t1_us": 0.0,
                "t2_star_us": 0.0,
                "drive": {"kind": "microwave", "amplitude_scale_rad_per_ns": rate},
                "calibrations": [
                    {"gate": "x", "duration_ns": 40.0, "sigma_ns": 10.0, "amplitude": 0.2}
                ],
            }
        ],
    }


if __name__ == "__main__":
    GOLDEN.write_text(json.dumps(fixture(), indent=2, allow_nan=False) + "\n", encoding="utf-8")
