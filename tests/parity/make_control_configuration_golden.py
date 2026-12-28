# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Capture Python control-system and update-bus records for typed Rust access."""

import json
from pathlib import Path

from cudaq_pulse import Capability, Controller, ControlSystem, InvalidValueError, Link, Processor
from cudaq_pulse.controller import OpCycles, UpdateBus


def configuration_fixture():
    bus = UpdateBus(drive_lines=[1, 0], readout_lines=[1], cycles_per_update=4)
    processor = Processor(
        links=["zeta", 1],
        clock_ghz=0.25,
        cycles_per_op=OpCycles(div=4, add=0),
        unsupported=["loop", "sqrt"],
        max_concurrent_calls=2,
        max_ops_per_function=80,
        max_ops_total=120,
        max_state_bytes_per_function=32,
        max_state_bytes_total=50,
        max_calls_per_shot=4,
        max_bytes_per_shot=1200,
        fixed_cost_only=True,
        dispatch_keys={"measure": 3},
    )
    controller = Controller(
        clock_ghz=2.0,
        drive_lines=[0, 1],
        readout_lines=[0, 1],
        update_buses=[bus],
        processors=[processor],
        supports=["play", "wait", "play", "runtime_frequency", "runtime_phase"],
        detectors={0: 4, 1: 4},
        max_line_instructions={"drive": 64, "readout": 33, "coupling": 12},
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
        "processor_repr": repr(processor),
        "processor_default": [Processor().as_dict(), repr(Processor())],
        "supports": {
            str(capability): controller.supports_capability(capability) for capability in Capability
        },
        "failures": failures,
    }
    return fixture


def main():
    Path(__file__).with_name("control_configuration.json").write_text(
        json.dumps(configuration_fixture(), allow_nan=False, indent=2) + "\n"
    )


if __name__ == "__main__":
    main()
