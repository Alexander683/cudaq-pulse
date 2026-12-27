# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Keep the Rust postselection fixture tied to Python's CPU ensemble."""

import json

import numpy as np
import pytest

from . import make_iq_callback_golden
from .make_simulation_postselect_golden import GOLDEN, oracle


def test_postselection_matches_python():
    reference = json.loads(GOLDEN.read_bytes())
    observed = oracle()
    assert observed["empty_message"] == reference["empty_message"]
    for selection, actual in observed["cases"].items():
        expected = reference["cases"][selection]
        assert actual["acceptance"] == pytest.approx(expected["acceptance"], abs=1e-9)
        assert actual["expectation"] == pytest.approx(expected["expectation"], abs=1e-9)
        np.testing.assert_allclose(actual["density"], expected["density"], atol=1e-9, rtol=0)
        for got, want in zip(actual["branches"], expected["branches"], strict=True):
            assert got[0] == want[0]
            assert got[1] == pytest.approx(want[1], abs=1e-9)
            np.testing.assert_allclose(got[2], want[2], atol=1e-9, rtol=0)


def test_iq_postselection_discards_ambiguous_records():
    expected = json.loads(make_iq_callback_golden.GOLDEN.read_bytes())["postselection"]
    actual = make_iq_callback_golden.fixture()["postselection"]
    assert actual["acceptance"] == pytest.approx(expected["acceptance"], abs=1e-9)
    assert not (
        actual["records_retained"] or actual["true_records_retained"] or actual["iq_retained"]
    )
