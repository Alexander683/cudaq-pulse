# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Python's gate-error and Pauli oracle for an isolated two-carrier CZ."""

import json
from pathlib import Path

import cudaq_pulse as pulse
import numpy as np
import pytest
from cudaq_pulse.ops import (
    drive,
    get_drive_line,
    get_readout_line,
    readout,
    shift_phase,
    square,
    sync,
)
from cudaq_pulse.quantum_systems import PhysicalQudit, ResidualZZ
from cudaq_pulse.runtime._map import _reference_turns

GOLDEN = Path(__file__).with_name("two_qubit_gate_metrics.json")


def scheduled_pair(system, phase):
    q, r = system.qudits

    @pulse.kernel
    def pair():
        d0 = get_drive_line(q)
        d1 = get_drive_line(r)
        # A weak tone keeps both carriers in the schedule without appreciably
        # changing the CZ from the static ZZ phase over these 16 cycles.
        drive(d0, square(16, 1e-8))
        drive(d1, square(16, 1e-8))
        shift_phase(d0.tone, phase)

    return pulse.compile(pair, quantum_system=system).lower()


def scheduled_conditioned_tone(system, alternative):
    q = system.qudits[0]

    @pulse.kernel
    def tone():
        out, inp = get_drive_line(q), get_readout_line(q)
        drive(out, square(16, 0.05))
        sync(out, inp)
        measured = readout(inp, square(16, 0.05))
        sync(out, inp)
        if measured:
            shift_phase(out.tone, alternative)
        else:
            shift_phase(out.tone, 0.5)

    return pulse.compile(tone, quantum_system=system).lower()


def single_qubit_metrics(system):
    q = system.qudits[0]

    @pulse.kernel
    def single():
        out = get_drive_line(q)
        drive(out, square(16, 1e-8))
        shift_phase(out.tone, 0.7)

    program = pulse.compile(single, quantum_system=system).lower()
    result = pulse.simulate(program, levels=3, dt_ns=0.05, backend="cpu")
    selected = result.postselect(lambda branch: True)
    with pytest.raises(pulse.UnsupportedError):
        selected.leakage()
    return {
        "error": result.gate_error(pulse.gates.Z),
        "leakage": result.leakage(),
        "pauli_errors": result.pauli_error(pulse.gates.Z),
        "x90_error": result.gate_error(pulse.gates.X90),
        "x90_pauli_errors": result.pauli_error(pulse.gates.X90),
    }


def swept_qubit_metrics(system):
    @pulse.kernel
    def swept(q, phase: float):
        out = get_drive_line(q)
        drive(out, square(16, 1e-8))
        shift_phase(out.tone, phase)

    phases = np.array([[0.0, 0.2], [0.5, 0.7]])
    result = pulse.simulate(swept, system.qudits[0], phases, levels=3, dt_ns=0.05, backend="cpu")
    gate = pulse.gates.X90
    errors = result.gate_error(gate)
    leakage = result.leakage()
    paulis = result.pauli_error(gate)
    assert errors.shape == leakage.shape == phases.shape
    assert all(values.shape == phases.shape for values in paulis.values())
    return {
        "shape": list(phases.shape),
        "errors": errors.ravel().tolist(),
        "leakage": leakage.ravel().tolist(),
        "pauli_errors": {label: values.ravel().tolist() for label, values in paulis.items()},
    }


def fixture():
    system = pulse.quantum_system(
        name="isolated_cz",
        qudits={
            0: PhysicalQudit(0, 5e9, 0.0, 0.0, anharmonicity_hz=-2e8),
            1: PhysicalQudit(1, 5.2e9, 0.0, 0.0, anharmonicity_hz=-2.2e8),
        },
        clock_ghz=1.0,
        residual_zz=[ResidualZZ((0, 1), rate_hz=31.25e6, levels=(1, 1))],
    )
    levels = [3, 2]
    step = 0.05
    cases = []
    for phase, ideal_name, ideal in [
        (0.0, "cz", pulse.gates.CZ),
        (0.0, "identity", np.eye(4)),
        (0.7, "cz", pulse.gates.CZ),
    ]:
        program = scheduled_pair(system, phase)
        result = pulse.simulate(program, levels=dict(enumerate(levels)), dt_ns=step, backend="cpu")
        error = result.gate_error(ideal)
        leakage = result.leakage()
        cases.append(
            {
                "phase_rad": phase,
                "ideal": ideal_name,
                "reference_turns_rad": _reference_turns(program, system, float(program.duration)),
                "error": error,
                "leakage": leakage,
                "process_fidelity": (5 * (1 - error) - (1 - leakage)) / 4,
                "pauli_errors": result.pauli_error(ideal),
            }
        )
    system_data = system.as_dict()
    # The package version does not affect the system or the numerical reference.
    system_data.pop("written_by", None)
    same = scheduled_conditioned_tone(system, 0.5)
    different = scheduled_conditioned_tone(system, 0.75)
    with pytest.raises(pulse.UnsupportedError) as caught:
        _reference_turns(different, system, float(different.duration))
    branched = {
        "equal_turns_rad": _reference_turns(same, system, float(same.duration)),
        "unequal_error": str(caught.value),
    }
    return {
        "system": system_data,
        "level_counts": levels,
        "dt_ns": step,
        "cases": cases,
        "branched": branched,
        "single_qubit": single_qubit_metrics(system),
        "swept_qubit": swept_qubit_metrics(system),
    }


def test_two_qubit_gate_metrics_match_python_oracle():
    recorded = json.loads(GOLDEN.read_bytes())
    actual = fixture()
    for key in ("system", "level_counts", "dt_ns", "branched"):
        assert actual[key] == recorded[key]
    for got, expected in zip(actual["cases"], recorded["cases"], strict=True):
        for key in ("phase_rad", "ideal", "reference_turns_rad"):
            assert got[key] == expected[key]
        for key in ("error", "leakage", "process_fidelity", "pauli_errors"):
            assert got[key] == pytest.approx(expected[key], abs=1e-9)
    for key in ("error", "leakage", "pauli_errors", "x90_error", "x90_pauli_errors"):
        assert actual["single_qubit"][key] == pytest.approx(recorded["single_qubit"][key], abs=1e-9)
    assert actual["swept_qubit"]["shape"] == recorded["swept_qubit"]["shape"]
    for key in ("errors", "leakage"):
        assert actual["swept_qubit"][key] == pytest.approx(recorded["swept_qubit"][key], abs=1e-9)
    for label, values in actual["swept_qubit"]["pauli_errors"].items():
        assert values == pytest.approx(recorded["swept_qubit"]["pauli_errors"][label], abs=1e-9)


if __name__ == "__main__":
    GOLDEN.write_text(json.dumps(fixture(), indent=2, sort_keys=True) + "\n", encoding="utf-8")
