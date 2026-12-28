# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

import math
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from pulselab.analysis import Calibrations, analyze_run
from pulselab.service import Service


def run_with_samples(samples):
    return {
        "id": "sweep",
        "recipe_revision": "recorded-revision",
        "status": "succeeded",
        "recipe": {"target": "device", "axes": [{"name": "amplitude"}, {"name": "bias"}]},
        "results": [
            {"index": index, "display_point": {"amplitude": amplitude, "bias": bias},
             "metrics": {"population": population}}
            for index, (amplitude, bias, population) in enumerate(samples)
        ],
    }


class CalibrationScopeTests(unittest.TestCase):
    def test_peak_and_proposal_use_fixed_slice_without_changing_legacy_peaks(self):
        run = run_with_samples([(0.1, 0, 0.3), (0.2, 0, 0.4), (0.1, 1, 0.9), (0.2, 1, 0.5)])

        class RunStore:
            def get(self, _id):
                return run

        with TemporaryDirectory() as directory:
            service = Service.__new__(Service)
            service.runs = RunStore()
            service.calibrations = Calibrations(Path(directory), service.runs)
            legacy = service.analyze("sweep", axis="amplitude", point_index=1)
            fixed = {"bias": 0}
            scoped = service.analyze("sweep", axis="amplitude", fixed=fixed)
            proposal = service.propose_calibration("sweep", "amplitude", "q0.pi_amplitude", fixed=fixed)

        self.assertEqual((legacy["point_index"], legacy["value"]), (2, 0.1))
        self.assertNotIn("fixed", legacy)
        self.assertEqual((scoped["point_index"], scoped["value"], scoped["fixed"]), (1, 0.2, fixed))
        self.assertEqual(proposal["analysis"], scoped)

    def test_fit_keeps_existing_point_slice_and_accepts_explicit_slice(self):
        run = run_with_samples([
            (index / 20, bias, offset + 0.35 * math.sin(math.pi * index / 20 / (2 * angle)) ** 2)
            for bias, offset, angle in [(0, 0.1, 0.2), (1, 0.4, 0.35)]
            for index in range(12)
        ])
        options = {"axis": "amplitude", "metric": "population", "method": "rabi"}
        by_point = analyze_run(run, **options, point_index=3)
        by_slice = analyze_run(run, **options, fixed={"bias": 0})
        self.assertEqual(by_point["fixed"], by_slice["fixed"])
        self.assertEqual(by_point["samples"], by_slice["samples"])
        self.assertAlmostEqual(by_slice["value"], 0.2, places=4)
        with self.assertRaisesRegex(ValueError, "selected sweep slice"):
            analyze_run(run, **options, fixed={"bias": 2})
