# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture Python control-system and update-bus records for typed Rust access."""

import json
from pathlib import Path

from cudaq_pulse import Controller, ControlSystem, InvalidValueError, Link
from cudaq_pulse.controller import UpdateBus


def main():
    bus = UpdateBus(drive_lines=[1, 0], readout_lines=[1], cycles_per_update=4)
    controller = Controller(
        clock_ghz=2.0,
        drive_lines=[0, 1],
        readout_lines=[0, 1],
        update_buses=[bus],
    )
    control = ControlSystem(
        controllers=[controller],
        links={"zeta": Link(fixed_ns=6.5, controllers=[controller]), "alpha": Link()},
        max_concurrent_drives=2,
        max_concurrent_readouts=1,
        line_switch_penalty_cycles=3,
        reference_clock_ghz=1.0,
    )
    failures = {}
    for name, options in (
        ("no_lines", {}),
        ("negative_carrier", {"drive_lines": [-1]}),
        ("repeated_carrier", {"readout_lines": [1, 1]}),
        ("zero_cycles", {"readout_lines": [0], "cycles_per_update": 0}),
    ):
        try:
            UpdateBus(**options)
        except InvalidValueError as error:
            failures[name] = str(error)
    fixture = {
        "control": control.as_dict(),
        "link_order": list(control.links),
        "bus_repr": repr(bus),
        "failures": failures,
    }
    Path(__file__).with_name("control_configuration.json").write_text(
        json.dumps(fixture, allow_nan=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
