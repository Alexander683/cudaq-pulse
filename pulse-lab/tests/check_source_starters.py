# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Compile and simulate the shipped source experiments with an installed Pulse profile."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
from tempfile import TemporaryDirectory

from pulselab.starters import STARTERS, read_toolchain
from pulselab.workspace_registry import WorkspaceRegistry


EXPECTED_DURATIONS_NS = {
    "transmons": {"lattice-rabi": 24, "lattice-ramsey": 108},
    "neutral-atoms": {"rydberg-rabi": 250, "rydberg-ramsey": 450},
    "cat-qubits": {"storage-displacement": 32, "displacement-cancellation": 64},
}


def run_recipe(service, path, duration):
    recipe = service.call("read_recipe", {"path": path})
    for action in ("compile", "run"):
        job = service.call("submit", {"path": path, "revision": recipe["revision"], "action": action})
        result = service.runs.wait(job["id"], 90)
        assert result["status"] == "succeeded", (path, action, result.get("error"))
        point = service.call("get_point", {"id": job["id"], "index": 0})
        assert point["schedule"]["duration_ns"] == duration, (path, action, point["schedule"])
        assert "scheduled_mlir" in point["artifacts"], (path, action, point["artifacts"])
    return [point["metrics"]["population"] for point in result["results"]]


def check_family(starter, environment, scratch):
    with TemporaryDirectory(prefix=f"starter-{starter.id}-", dir=scratch) as directory:
        registry = WorkspaceRegistry(Path(directory).resolve(), starter_environment=environment)
        try:
            opened = registry.call("open_starter", {"id": starter.id}, None)
            service = registry.service(opened["id"])
            curves = {}
            for experiment, duration in EXPECTED_DURATIONS_NS[starter.id].items():
                python, rust = [run_recipe(service, f"experiments/{experiment}-{language}.lab.json", duration)
                                for language in ("python", "rust")]
                assert len(python) == len(rust), experiment
                assert all(math.isclose(a, b, abs_tol=1e-7, rel_tol=0) for a, b in zip(python, rust)), experiment
                assert max(python) - min(python) > 0.5, (experiment, python)
                if experiment.endswith("ramsey"):
                    assert python[0] > 0.9 and python[len(python) // 2] < 0.05, (experiment, python)
                if experiment == "displacement-cancellation":
                    assert python[len(python) // 2] > 0.99, python
                curves[experiment] = python
            return starter.id, curves
        finally:
            registry.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", required=True, type=Path)
    parser.add_argument("--scratch", type=Path)
    args = parser.parse_args()
    environment = read_toolchain(args.profile)
    with ThreadPoolExecutor(max_workers=len(STARTERS)) as pool:
        checks = [pool.submit(check_family, starter, environment, args.scratch) for starter in STARTERS]
        print(json.dumps(dict(check.result() for check in checks), indent=2))


if __name__ == "__main__":
    main()
