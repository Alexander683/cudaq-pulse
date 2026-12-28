# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Python oracle for the shared backend registry diagnostics."""

import json
from pathlib import Path

import pytest
from cudaq_pulse import InvalidValueError, backends

GOLDEN = Path(__file__).with_name("fixtures") / "backend_registry_diagnostics.json"


class Backend:
    name = "diagnostic_fixture"

    def __init__(self, formats):
        self.formats = formats

    def control_system(self):
        raise AssertionError("lookup should not use the backend")

    def emit(self, program):
        raise AssertionError("lookup should not emit a program")

    def run(self, artifact, *, shots_count=1):
        raise AssertionError("lookup should not run a program")


def missing_backends():
    diagnostics = []
    cases = [
        ("lab's Ω\n", ()),
        ("readout_alph", ("readout_beta", "readout_alpha")),
        ("!?", ("readout_beta", "readout_alpha")),
        ("cit", ("cot", "cat")),
        ("無形式_予備", ("無形式", "readout")),
        ("b" + "a" * 210, ("c" + "a" * 210,)),
        ("a" * 200 + "xb", ("a" * 200 + "yb",)),
    ]
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(backends, "_entry_points", lambda: {})
        patch.setattr(backends, "_registered", {})
        patch.setattr(backends, "_loaded", {})
        patch.setattr(backends, "_generation", backends._generation)
        for wanted, available in cases:
            for name in available:
                backends.register(name, lambda: Backend(()))
            with pytest.raises(backends.BackendNotFoundError) as caught:
                backends.get(wanted)
            diagnostics.append(
                {"name": wanted, "available": list(available), "message": str(caught.value)}
            )
            for name in available:
                backends.unregister(name)
    return diagnostics


def capture():
    invalid_names = []
    for name in ["", "two words", "lab's Ω", 'lab "A"\n']:
        with pytest.raises(InvalidValueError) as caught:
            backends.register(name, lambda: Backend(()))
        invalid_names.append({"name": name, "message": str(caught.value)})

    diagnostics = []
    for name, formats in [("diagnostic_future", ("cudaq-pulse.controller/3",)), ("無形式", ())]:
        backends.register(name, lambda formats=formats: Backend(formats))
        try:
            with pytest.raises(backends.IncompatibleBackendError) as caught:
                backends.get(name)
            diagnostics.append(
                {"name": name, "formats": list(formats), "message": str(caught.value)}
            )
        finally:
            backends.unregister(name)
    message = "backend execution failed on a device"
    return {
        "invalid_names": invalid_names,
        "formats": diagnostics,
        "missing": missing_backends(),
        "execution": {"message": message, "display": str(backends.BackendError(message))},
    }


def test_backend_registry_diagnostics_match_oracle():
    assert capture() == json.loads(GOLDEN.read_bytes())


if __name__ == "__main__":
    GOLDEN.write_text(json.dumps(capture(), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
