# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Recompute Python references for Rust runtime and example coverage."""

import importlib
import json
from pathlib import Path

import pytest

from tests._sources import whole_tree

FIXTURES = (
    "adaptive_example",
    "calibration_search",
    "capture_guards",
    "classical_declaration_options",
    "classical_list_versions",
    "classical_static_cost",
    "classical_timeout",
    "drift_following",
    "emulation",
    "emulator_artifacts",
    "isa_limits",
    "operation_cost",
    "readout_paths",
    "system_crosstalk",
    "timeline",
    "waveform_envelopes",
)


@pytest.mark.level0
@pytest.mark.skipif(not whole_tree(), reason="needs the source tree's reference fixtures")
@pytest.mark.parametrize("name", FIXTURES)
def test_runtime_fixture_matches_python(name):
    if name == "timeline":
        pytest.importorskip("matplotlib")
    generator = importlib.import_module(f"tests.parity.make_{name}_golden")
    fixture = getattr(generator, "GOLDEN", Path(__file__).with_name(f"{name}.json"))
    expected = json.loads(fixture.read_text(encoding="utf-8"))
    actual = json.loads(json.dumps(generator.fixture(), allow_nan=False))
    if name == "waveform_envelopes":
        for samples, reference in zip(actual, expected, strict=True):
            generated = samples.pop("samples")
            recorded = reference.pop("samples")
            assert generated.keys() == recorded.keys()
            for quadrature in generated:
                assert generated[quadrature] == pytest.approx(
                    recorded[quadrature], abs=1e-12, rel=0.0
                )
    assert json.dumps(actual, sort_keys=True) == json.dumps(expected, sort_keys=True)
