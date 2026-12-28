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
    "backend_examples",
    "calibration_search",
    "capture_guards",
    "classical_declaration_options",
    "classical_list_versions",
    "classical_static_cost",
    "classical_timeout",
    "detail_display",
    "drift_following",
    "emulation",
    "emulator_artifacts",
    "idle_replacement",
    "isa_limits",
    "neutral_atom_guides",
    "operation_cost",
    "readout_paths",
    "system_crosstalk",
    "timeline",
    "unit_warning",
    "waveform_envelopes",
)


def compare_calculated_values(actual, expected, *fields):
    for field in fields:
        value = actual.pop(field)
        reference = expected.pop(field)
        if reference is None:
            assert value is None, field
        else:
            assert value == pytest.approx(reference, abs=1e-12, rel=1e-12), field


@pytest.mark.level0
@pytest.mark.skipif(not whole_tree(), reason="needs the source tree's reference fixtures")
def test_drift_display_fixture_matches_python():
    from tests.parity.make_drift_golden import GOLDEN, drift_display

    expected = json.loads(GOLDEN.read_text(encoding="utf-8"))
    assert drift_display() == expected["drift_display"]


@pytest.mark.level0
@pytest.mark.skipif(not whole_tree(), reason="needs the source tree's reference fixtures")
def test_call_trace_display_fixture_matches_python():
    from tests.parity.make_export_emulation_display_golden import call_trace_display

    golden = Path(__file__).with_name("export_emulation_display.json")
    assert call_trace_display() == json.loads(golden.read_bytes())["call traces"]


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
    if name == "idle_replacement":
        generator.check_reference(actual, expected)
        return
    if name == "adaptive_example":
        compare_calculated_values(actual, expected, "tracking_error_hz", "check_population")
        for branch, reference in zip(actual["branches"], expected["branches"], strict=True):
            compare_calculated_values(branch, reference, "probability")
        for estimate, reference in zip(actual["estimates"], expected["estimates"], strict=True):
            compare_calculated_values(estimate, reference, "value", "uncertainty")
    if name == "classical_timeout":
        assert actual.pop("late_population") == pytest.approx(
            expected.pop("late_population"), abs=1e-12, rel=0.0
        )
    if name == "emulator_artifacts":
        for program, reference in expected["programs"].items():
            generated = actual["programs"][program]["target"]["derived_numeric"]["line_tones"]
            recorded = reference["target"]["derived_numeric"]["line_tones"]
            # LAPACK can move the last few digits of a derived transition.
            for tone, saved in zip(generated, recorded, strict=True):
                assert tone.pop("frequency_hz") == pytest.approx(
                    saved.pop("frequency_hz"), rel=1e-12, abs=0.0
                ), program
    if name == "drift_following":
        compare_calculated_values(actual["model"], expected["model"], "anharmonicity_hz")
        for batch, reference in zip(actual["trace"], expected["trace"], strict=True):
            compare_calculated_values(
                batch, reference, "fixed_error", "tracking_error", "mean_hz", "sigma_hz"
            )
    if name == "system_crosstalk":
        for case, reference in zip(actual["cases"], expected["cases"], strict=True):
            compare_calculated_values(case, reference, "crossed", "plain")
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
