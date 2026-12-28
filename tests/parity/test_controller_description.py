# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Compare the installed and file-based controller references with Python."""

import json
from pathlib import Path

import cudaq_pulse as pulse
import pytest
from cudaq_pulse._target import export


def test_controller_description_matches_python(tmp_path):
    fixture = Path(__file__).with_name("controller_description.json")
    expected = json.loads(fixture.read_bytes())
    assert pulse.controller("reference.controller").as_dict() == expected["installed"]

    path = tmp_path / "box.toml"
    path.write_text(expected["valid_toml"], encoding="utf-8")
    loaded = pulse.controller(
        path,
        drive_lines=[0],
        readout_lines=[0],
        detectors={0: 1},
        peer_latency_cycles={1: 12},
    )
    assert loaded.as_dict() == expected["wired"]
    system = pulse.QuantumSystem.from_dict(
        {
            "name": "wired_lab",
            "qudits": expected["system_qudits"],
            "control_system": {
                "controllers": [loaded.as_dict() | {"instruction_cycles": 5}, {"drive_lines": [1]}],
                "links": {"fb": {"controllers": [0]}},
            },
        }
    )
    assert system.control_system.controllers[0].instruction_cycles == 5
    assert export(system)["carrier_ids"] == [0, 1]
    path.write_text(expected["edited_toml"], encoding="utf-8")
    reread = pulse.controller(path)
    assert {
        "version": reread.version,
        "instruction_cycles": reread.instruction_cycles,
    } == expected["reread"]

    path.write_bytes(expected["invalid_toml"].replace("\n", "\r\n").encode("utf-8"))
    with pytest.raises(pulse.QuantumSystemDefinitionError) as caught:
        pulse.controller(path)
    assert [
        {"path": p.path, "line": p.line, "message": p.message, "fix": p.fix or None}
        for p in caught.value.problems
    ] == expected["diagnostics"]
    assert all(p.file == str(path.resolve()) for p in caught.value.problems)
