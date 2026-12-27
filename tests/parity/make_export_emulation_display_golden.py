# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture Python export names and emulation report text for the Rust P12 test."""

import json
from pathlib import Path

from cudaq_pulse import ns
from cudaq_pulse.classical.emulation import CallTrace, EmulationResult, InProcess, Transport
from cudaq_pulse.compiler import IRLevel
from cudaq_pulse.controller import Event, LinkUsage


def run():
    late = CallTrace("decode", 0.0, 4.0, 3.0, False, (), ())
    ready = CallTrace("decode", 6.0, 1.0, 3.0, True, (), ())
    several = EmulationResult(calls=[[late, late], [ready]], wall_s=1.23456789e-5)
    several._sent = [(0, 1)]
    callbacks = dict.fromkeys(("zeta", "Alpha", "écho's"), lambda: False)
    values = {
        "controller events": {event.name: str(event) for event in Event},
        "IR levels": {level.name: str(level) for level in IRLevel},
        "reports and channels": {
            "numbered link": str(LinkUsage(3, 0, 0, 4, 0, 64, 0)),
            "named link": str(LinkUsage('log "écho\'s"\\\t', 2, 1, 4, 64, 128, 110, 1)),
            "empty emulation": str(EmulationResult()),
            "single call": str(EmulationResult(calls=[[late]], wall_s=0.125)),
            "several calls": str(several),
            "empty channel": str(InProcess((), {})),
            "named handlers": str(InProcess((), callbacks)),
            "unlimited transport": str(Transport()),
            "configured transport": str(Transport(125.25 * ns, 64.0, 0.3 * ns)),
        },
    }
    Path(__file__).with_name("export_emulation_display.json").write_text(
        json.dumps(values, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    run()
