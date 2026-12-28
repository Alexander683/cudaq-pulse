# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Verify calibrated, sampled readout IQ through both SDK-backed Lab run workers."""

import argparse
import json
import math
from pathlib import Path
from statistics import mean
from tempfile import TemporaryDirectory

from .engine_fixture import EngineFixture, read_profile

SYSTEM_PATH = "devices/iq.system.json"
SYSTEM = {
    "format": "cudaq-pulse.system/1", "name": "readout-iq", "clock_ghz": 2,
    "layout": [0], "model": {"kind": "transmon", "levels": {"0": 2}},
    "qudits": [{
        "index": 0, "frequency_hz": 5e9, "anharmonicity_hz": -2e8, "t1_us": 0,
        "t2_star_us": 0, "drive": {"kind": "drive", "amplitude_scale_rad_per_ns": 1},
        "readout": {"kind": "dispersive", "frequency_hz": 6e9, "dispersive_shift_hz": -2e6,
                    "linewidth_hz": 6.3e6, "photons_at_unit_amplitude": 1600, "efficiency": 0.5},
        "calibrations": [{"gate": "readout", "duration_ns": 300, "amplitude": 0.05,
                          "integration_ns": 240}],
    }],
}

PYTHON = """import math
import cudaq_pulse as pulse

@pulse.kernel
def readout_iq(q):
    d = get_drive_line(q)
    r = get_readout_line(q)
    drive(d, square(20 * pulse.ns, math.pi / 40.0))
    sync(d, r)
    first = readout(r, square(300 * pulse.ns, 0.05))
    if first:
        readout(r, square(300 * pulse.ns, 0.05))
"""

RUST = """use cudaq_pulse::{BuildError, Kernel, NS, Target, kernel};

#[kernel]
fn readout_iq() {
    let q = qudit(0)?;
    let mut d = drive_line(&q)?;
    let mut r = readout_line(&q)?;
    drive(&mut d, square(NS.checked_scale(20.0)?, std::f64::consts::PI / 40.0)?)?;
    sync(&mut d, &mut r)?;
    let first = readout(&mut r, square(NS.checked_scale(300.0)?, 0.05)?)?;
    if first {
        readout(&mut r, square(NS.checked_scale(300.0)?, 0.05)?)?;
    }
}

pub fn lab_kernel(target: &Target) -> Result<Kernel<'_>, BuildError> {
    readout_iq(target)
}
"""


def run(engine, language, name, shots, iq=None):
    options = {"system_file": SYSTEM_PATH, "controller_export": False}
    if iq is not None:
        options["simulation"] = {"iq": iq, "seed": 11}
    if language == "python":
        options.setdefault("simulation", {})["levels"] = 2
    else:
        options["level_counts"] = [2]
    return engine.run_source(
        language, name, {
            "path": f"routines/readout-iq.{('py' if language == 'python' else 'rs')}",
            "suggested_path": "",
            "entry": "readout_iq" if language == "python" else "lab_kernel",
            "text": PYTHON if language == "python" else RUST,
            "parameters": [],
        }, shots=shots, overrides=options,
    )


def check(engine):
    engine.call("create_file", path=SYSTEM_PATH, text=json.dumps(SYSTEM))
    engine.call("create_file", path="routines/readout-iq.py", text=PYTHON)
    engine.call("create_file", path="routines/readout-iq.rs", text=RUST)
    summaries = {}
    for language in ("python", "rust"):
        recorded = run(engine, language, "record-iq", 512, True)
        duplicate = run(engine, language, "repeat-iq", 512, True)
        artifact = engine.artifact_json(recorded, "iq_samples")
        assert artifact == engine.artifact_json(duplicate, "iq_samples")
        assert artifact["format"] == "pulse-lab.readout-iq/1"
        assert len(artifact["shots"]) == 512
        assert artifact["measurements"] == [
            {"readout": 0, "iteration": [], "qudit": 0, "start_ns": 20.0, "end_ns": 320.0},
            {"readout": 1, "iteration": [], "qudit": 0, "start_ns": 320.0, "end_ns": 620.0},
        ]
        rows = engine.artifact_json(recorded, "shot_records")
        if language == "rust":
            assert rows["measurements"] == artifact["measurements"]
            rows = rows["records"]
        clusters = {0: [], 1: []}
        skipped = 0
        for shot, levels in zip(artifact["shots"], rows, strict=True):
            assert len(shot) == 2 and shot[0] is not None
            for entry, level in zip(shot, levels, strict=True):
                assert (entry is None) == (level == -1)
                if entry is not None:
                    assert entry[2] == level and all(math.isfinite(x) for x in entry[:2])
            assert (shot[1] is None) == (shot[0][2] == 0)
            if shot[1] is None:
                skipped += 1
            clusters[shot[0][2]].append(complex(*shot[0][:2]))
        assert 128 < skipped < 384
        assert all(len(samples) > 128 for samples in clusters.values())
        centers = [mean(x.real for x in points) + 1j * mean(x.imag for x in points)
                   for points in clusters.values()]
        separation = abs(centers[1] - centers[0])
        assert separation > 1.0
        one = run(engine, language, "single-iq", 1, True)
        assert len(engine.artifact_json(one, "iq_samples")["shots"]) == 1
        off = run(engine, language, "omit-iq", 16)
        artifacts = engine.point(off)["artifacts"]
        assert "shot_records" in artifacts and "iq_samples" not in artifacts
        summaries[language] = {"run": recorded["id"], "samples": 512, "skipped": skipped,
                               "centers": [[x.real, x.imag] for x in centers],
                               "cluster_separation": separation}
    assert all(math.dist(x, y) < 0.3 for x, y in zip(
        summaries["python"]["centers"], summaries["rust"]["centers"], strict=True,
    )), summaries
    return summaries


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", required=True, type=Path)
    parser.add_argument("--scratch", type=Path)
    parser.add_argument("--keep", type=Path)
    args = parser.parse_args()
    profile = read_profile(args.profile)
    if args.keep:
        with EngineFixture(args.keep.resolve(), profile) as engine:
            print(json.dumps(check(engine), indent=2))
    else:
        with TemporaryDirectory(prefix="readout-iq-", dir=args.scratch) as directory:
            with EngineFixture(Path(directory).resolve(), profile) as engine:
                print(json.dumps(check(engine), indent=2))


if __name__ == "__main__":
    main()
