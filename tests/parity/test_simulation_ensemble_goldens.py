# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Keep the Rust measurement and expectation fixture tied to Python simulation."""

import json

import numpy as np
import pytest

from .make_simulation_ensemble_goldens import (
    GOLDEN,
    OPTIONS_GOLDEN,
    option_case,
    option_results,
    oracle,
)

CASES = json.loads(GOLDEN.read_text(encoding="utf-8"))["cases"]


@pytest.mark.parametrize("expected", CASES, ids=lambda case: str(case["angle"]))
def test_ensemble_matches_python(expected):
    actual = oracle(expected["angle"])
    assert actual["measurements"] == expected["measurements"]
    np.testing.assert_allclose(actual["density"], expected["density"], atol=1e-9, rtol=0)
    for got, want in zip(actual["branches"], expected["branches"], strict=True):
        assert got[0] == want[0]
        assert got[1] == pytest.approx(want[1], abs=1e-9, rel=0)
        np.testing.assert_allclose(got[2], want[2], atol=1e-9, rtol=0)


def test_simulation_options_match_python():
    expected = json.loads(OPTIONS_GOLDEN.read_text(encoding="utf-8"))
    results = option_results()
    for name, case in expected.items():
        actual = option_case(results[name])
        assert actual["dims"] == case["dims"]
        assert actual["times_ns"] == case["times_ns"]
        assert actual["measurements"] == case["measurements"]
        np.testing.assert_allclose(actual["density"], case["density"], atol=1e-9, rtol=0)
        for got, want in zip(actual["branches"], case["branches"], strict=True):
            assert got[0] == want[0]
            assert got[1] == pytest.approx(want[1], abs=1e-9, rel=0)

    exact, sampled = results["exact"], results["sampled"]
    assert exact.records.shape == (1, 1)
    assert sampled.records.shape == (1, 1)
    assert exact.records[0, 0] in {branch.levels[0] for branch in exact.branches}
    (branch,) = sampled.branches
    assert branch.probability == 1.0
    assert list(branch.levels) == sampled.records[0].tolist()
    # The result must be the exact conditional density for whichever level was drawn.
    conditioned = exact.postselect(lambda path: path.levels == branch.levels)
    np.testing.assert_allclose(
        sampled.density_matrix, conditioned.density_matrix, atol=1e-9, rtol=0
    )
    for name in ("mixed", "cutoff"):
        assert results[name].records is None
