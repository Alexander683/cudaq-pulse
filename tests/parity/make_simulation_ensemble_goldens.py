# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Write scheduled measurement and expectation references using Python simulation."""

import json
import math
from pathlib import Path

import cudaq_pulse as pulse
import numpy as np
from cudaq_pulse import _target
from cudaq_pulse.ops import expectation  # noqa: F401 - resolved by the kernel tracer
from cudaq_pulse.quantum_systems import MicrowaveDrive, PhysicalQudit, TransmonModel

GOLDEN = Path(__file__).with_name("simulation_ensemble.json")
OPTIONS_GOLDEN = Path(__file__).with_name("simulation_options.json")
DEFAULTS_GOLDEN = Path(__file__).with_name("simulation_defaults.json")
SYSTEM = pulse.quantum_system(
    name="simulation-ensemble",
    clock_ghz=2.0,
    qudits={
        0: PhysicalQudit(
            0,
            4.0e9,
            0.0,
            0.0,
            anharmonicity_hz=-2.0e8,
            drive=MicrowaveDrive(amplitude_scale_rad_per_ns=1.0),
        )
    },
)


def pauli_z(a):
    return np.eye(len(a)) - 2 * a.conj().T @ a


def oracle(angle):
    """Run a resonant turn on a qubit with one expectation on each side of a readout."""

    @pulse.kernel
    def turn_and_read(q):
        d = get_drive_line(q)
        r = get_readout_line(q)
        drive(d, square(40, angle / 20.0))
        before = expectation(q, pauli_z)
        sync(d, r)
        outcome = readout(r, square(32, 0.05))
        after = expectation(q, pauli_z)
        return outcome, before, after

    result = pulse.simulate(turn_and_read, SYSTEM.qudits[0], levels=2, dt_ns=0.05)
    return {
        "angle": angle,
        "measurements": [
            [m.readout, list(m.iteration), m.qudit, m.start_ns, m.end_ns]
            for m in result.measurements
        ],
        "branches": [
            [list(branch.levels), branch.probability, list(branch.values)]
            for branch in result.branches
        ],
        "density": [[float(z.real), float(z.imag)] for z in result.density_matrix.flat],
    }


@pulse.kernel
def delayed_readout(q):
    r = get_readout_line(q)
    wait(r, 32)
    readout(r, square(32, 0.05))


def option_results():
    """Exercise simulation options on a schedule with a delayed measurement."""
    program = delayed_readout.lower(SYSTEM.qudits[0])
    state = [math.sqrt(0.25), 1j * math.sqrt(0.75)]
    mixed = [[0.25, 0, 0], [0, 0.5, 0], [0, 0, 0.25]]
    common = dict(levels=2, initial_state=state, shots_count=1, seed=17, dt_ns=0.05)
    return {
        "exact": pulse.simulate(program, branches="all", **common),
        "sampled": pulse.simulate(program, branches="sampled", **common),
        "mixed": pulse.simulate(
            program, levels={SYSTEM.qudits[0]: 3}, initial_state=mixed, dt_ns=0.05
        ),
        "cutoff": pulse.simulate(program, levels=2, initial_state=state, t_end=4.0, dt_ns=0.05),
        "near_limit": pulse.simulate(
            program, levels=2, initial_state=[[0.5, 0.5005j], [-0.5005j, 0.5]], t_end=0.0
        ),
    }


def option_case(result):
    return {
        "dims": list(result.dims),
        "times_ns": list(result.times_ns),
        "measurements": [
            [m.readout, list(m.iteration), m.qudit, m.start_ns, m.end_ns]
            for m in result.measurements
        ],
        "branches": [[list(branch.levels), branch.probability] for branch in result.branches],
        "density": [[float(z.real), float(z.imag)] for z in result.density_matrix.flat],
    }


@pulse.kernel
def wait_on_two_carriers(high, low):
    wait(get_drive_line(high), 32)
    wait(get_drive_line(low), 32)


def default_options_oracle():
    system = pulse.quantum_system(
        name="scheduled-simulation-defaults",
        clock_ghz=2.0,
        qudits={
            carrier: PhysicalQudit(
                carrier,
                4.0e9 + carrier * 1.0e8,
                0.0,
                0.0,
                anharmonicity_hz=-2.0e8,
                drive=MicrowaveDrive(amplitude_scale_rad_per_ns=1.0),
                thermal_population=population,
            )
            for carrier, population in ((0, 0.4), (2, 0.2), (5, 0.25))
        },
        layout=[5, 0, 2],
        model=TransmonModel(levels={0: 4, 2: 2, 5: 3}),
    )
    high, low = system.qudits[0], system.qudits[2]
    program = wait_on_two_carriers.lower(high, low)
    results = {
        "defaults": pulse.simulate(program),
        "override_level": pulse.simulate(program, levels={high: 2}),
        "override_state": pulse.simulate(program, initial_state=[0, 1, 0, 0, 0, 0]),
    }
    return {
        "system": system.as_dict(),
        "cases": {
            name: {"qudits": list(result.qudits), "options": option_case(result)}
            for name, result in results.items()
        },
    }


if __name__ == "__main__":
    fixture = {
        "target": _target.export(SYSTEM),
        "cases": [oracle(angle) for angle in (math.pi / 3, math.pi / 2, 2.0)],
    }
    GOLDEN.write_text(json.dumps(fixture, sort_keys=True, separators=(",", ":")) + "\n")
    option_cases = {
        name: option_case(result) for name, result in option_results().items() if name != "sampled"
    }
    OPTIONS_GOLDEN.write_text(
        json.dumps(option_cases, sort_keys=True, separators=(",", ":")) + "\n"
    )
    DEFAULTS_GOLDEN.write_text(
        json.dumps(default_options_oracle(), sort_keys=True, separators=(",", ":")) + "\n"
    )
