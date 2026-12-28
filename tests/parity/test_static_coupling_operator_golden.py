# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Verify the Python reference for static custom coupling operators."""

import json

import numpy as np

from tests.parity.make_static_coupling_operator_golden import FIXTURE, capture


def test_static_coupling_operator_fixture_matches_python():
    expected = json.loads(FIXTURE.read_text(encoding="utf-8"))
    actual = json.loads(json.dumps(capture()))
    for observed, reference in zip(actual, expected, strict=True):
        observed["definition"].pop("written_by", None)
        reference["definition"].pop("written_by", None)
        for field in ("density", "lowerings", "operator"):
            np.testing.assert_allclose(
                observed.pop(field), reference.pop(field), rtol=0.0, atol=2e-10, err_msg=field
            )
        assert observed == reference
