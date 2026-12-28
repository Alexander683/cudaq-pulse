# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Keep the Rust system factory, metadata, and Display references fresh."""

import json
import subprocess
import sys
from pathlib import Path

import pytest
from cudaq_pulse import QuantumSystem, QuantumSystemDefinitionError
from cudaq_pulse._target import canonical_bytes

from tests.parity.make_parameterized_system_factories_golden import factory_fixture
from tests.parity.make_system_component_replacements_golden import replacement_fixture
from tests.parity.make_system_constructor_golden import constructor_fixture
from tests.parity.make_system_description_metadata_golden import metadata_fixture
from tests.parity.make_system_model_spectra_golden import spectra_fixture
from tests.parity.make_transmon_surface17_reference import REFERENCE as SURFACE17_REFERENCE
from tests.parity.make_transmon_surface17_reference import reference_source
from tests.parity.make_tuning_curves_golden import system_case as tuning_system_case

pytestmark = pytest.mark.level0


def reference(name):
    return json.loads(Path(__file__).with_name(name).read_text(encoding="utf-8"))


def test_surface17_calibration_selectors_match_python():
    assert SURFACE17_REFERENCE.read_text(encoding="utf-8") == reference_source()


def test_parameterized_system_factory_fixture_matches_python():
    expected = reference("parameterized_system_factories.json")
    assert canonical_bytes(factory_fixture()) == canonical_bytes(expected)


def test_system_constructor_options_match_python():
    expected = reference("system_constructor_options.json")
    assert canonical_bytes(constructor_fixture()) == canonical_bytes(expected)


def test_system_component_replacements_match_python():
    expected = reference("system_component_replacements.json")
    actual = replacement_fixture()
    for name in ("table", "exchange", "flux"):
        observed = actual["components"][name].pop("at")
        saved = expected["components"][name].pop("at")
        assert observed == pytest.approx(saved, rel=1e-12, abs=1e-12)
    assert canonical_bytes(actual) == canonical_bytes(expected)


def test_replace_mlir_definitions_matches_the_shared_system_file():
    path = Path(__file__).with_name("systems") / "calibration.json"
    published = QuantumSystem.from_dict(json.loads(path.read_bytes()))
    plain = published.replace(mlir_definitions={})
    assert dict(plain.mlir_definitions) == {}
    assert plain.as_dict()["format"] == "cudaq-pulse.system/1"
    restored = plain.replace(mlir_definitions=published.mlir_definitions)
    assert dict(restored.mlir_definitions) == dict(published.mlir_definitions)
    assert restored.as_dict() == published.as_dict()
    with pytest.raises(QuantumSystemDefinitionError) as rejected:
        restored.replace(mlir_definitions={"empty": "module {}", "syntax": "malformed"})
    assert [problem.path for problem in rejected.value.problems] == [
        "calibrations.definitions.empty",
        "calibrations.definitions.syntax",
    ]
    assert dict(restored.mlir_definitions) == dict(published.mlir_definitions)


def test_system_record_tuning_and_control_match_python():
    expected = reference("tuning_curves.json")["system"]
    actual = tuning_system_case()
    for field in ("tuning_hz", "flux_hz", "control_hz"):
        assert actual.pop(field) == pytest.approx(expected.pop(field), rel=1e-12, abs=0.0)
    assert canonical_bytes(actual) == canonical_bytes(expected)


def test_system_description_metadata_fixture_matches_python():
    expected = reference("system_description_metadata.json")
    actual = metadata_fixture()
    assert actual.pop("calibrated_drive_scale") == pytest.approx(
        expected.pop("calibrated_drive_scale"), rel=1e-12, abs=0.0
    )
    assert canonical_bytes(actual) == canonical_bytes(expected)


def test_system_model_display_fixture_matches_python():
    expected = reference("system_model_display.json")
    # Pytest registers an additional system. The fixture uses the shipped registry.
    script = (
        "import json\n"
        "from tests.parity.make_system_model_display_golden import display_fixture\n"
        "print(json.dumps(display_fixture()))\n"
    )
    actual = json.loads(
        subprocess.check_output(
            [sys.executable, "-B", "-c", script], cwd=Path(__file__).resolve().parents[2]
        )
    )
    # The registered handle's dressed frequency is derived using LAPACK.
    attrs = "qudit handle attributes"
    handle = "registered qudit handle"
    assert actual[attrs][handle].pop("hz") == pytest.approx(
        expected[attrs][handle].pop("hz"), rel=1e-12, abs=0.0
    )
    assert actual == expected


def test_system_model_spectra_fixture_matches_python():
    expected = reference("system_model_spectra.json")
    actual = spectra_fixture()
    tolerance = {"rel": 1e-12, "abs": 1e-12}
    for name, cases in expected["spectra"].items():
        for carrier, spectra in cases.items():
            for seen, saved in zip(actual["spectra"][name][carrier], spectra, strict=True):
                if "energies_hz" not in saved:
                    continue
                assert seen.pop("energies_hz") == pytest.approx(
                    saved.pop("energies_hz"), **tolerance
                )
                actual_transitions = seen.pop("transitions_hz")
                expected_transitions = saved.pop("transitions_hz")
                for (pair, hz), (expected_pair, expected_hz) in zip(
                    actual_transitions, expected_transitions, strict=True
                ):
                    assert pair == expected_pair
                    assert hz == pytest.approx(expected_hz, **tolerance)

    for seen, saved in zip(actual["transition_tables"], expected["transition_tables"], strict=True):
        for value, reference_value in zip(seen.pop("values"), saved.pop("values"), strict=True):
            if reference_value is None:
                assert value is None
            else:
                assert value == pytest.approx(reference_value, **tolerance)
    assert canonical_bytes(actual) == canonical_bytes(expected)
