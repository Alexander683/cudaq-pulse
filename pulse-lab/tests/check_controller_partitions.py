"""Compile real multi-controller named readouts through the Pulse Lab C ABI worker."""

import argparse
import copy
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

from pulselab.starters import read_toolchain

from .engine_fixture import EngineFixture


def check(directory, profile, expect_line_places):
    fixture = subprocess.run(
        [profile.get("python", sys.executable), str(Path(__file__).with_name("controller_partition_system.py"))],
        env={**os.environ, **profile.get("variables", {})},
        check=True, capture_output=True, text=True, timeout=30,
    )
    data = json.loads(fixture.stdout)
    target = data["target"]
    with EngineFixture(directory, profile) as engine:
        for name, mlir in data["programs"].items():
            engine.call("create_file", path=f"routines/readout-{name}.mlir", text=mlir)
        base = engine.call("read_recipe", path="experiments/rabi.lab.json")["recipe"]
        base.update(axes=[], parameters={})

        def compile_recipe(name, source, controller=None, status="succeeded"):
            recipe = copy.deepcopy(base)
            recipe["name"] = name
            recipe["routine"].update(source=f"routines/readout-{source}.mlir", options={
                "concrete": True,
                "clock_ghz": target["clock_ghz"],
                "carriers": [0, 1],
                "drive_frequencies_hz": target["qudit_frequencies_hz"],
                "readout_frequencies_hz": target["readout_frequencies_hz"],
                **({"controller": {"controller": controller}} if controller is not None else {}),
            })
            saved = engine.call("create_recipe", path=f"experiments/{name}.lab.json", recipe=recipe)
            requested = engine.call("submit", action="compile", path=saved["path"], revision=saved["revision"])
            run = engine.service.runs.wait(requested["id"], 60)
            assert run["status"] == status, run
            return run

        implicit = compile_recipe("implicit", "both")
        schedule = engine.artifact_json(implicit, "schedule")
        assert [(event["line"], event["qudit"]) for event in schedule["events"]] == [(0, 0), (1, 1)], schedule
        assert "controller" not in implicit["artifacts"]
        assert "scheduled_mlir" in implicit["artifacts"]
        assert any("pass controller=" in item["message"] for item in implicit["diagnostics"])

        invalid = compile_recipe("out-of-range", "both", 2)
        assert "controller" not in invalid["artifacts"]
        assert any("outside the control system" in item["message"] for item in invalid["diagnostics"])
        assert engine.artifact_json(invalid, "schedule") == schedule
        malformed = compile_recipe("invalid-selector-type", "both", True, status="failed")
        assert "must be a nonnegative controller index" in malformed["error"]

        report = {}
        for name, source, selector, place in (
            ("default", "default", 0, None),
            ("alternate", "alternate", 0, 1),
            ("controller-0", "both", 0, 1),
            ("controller-1", "both", 1, 2),
        ):
            run = compile_recipe(name, source, selector)
            controller = engine.artifact_json(run, "controller")
            assert controller["format"] == "cudaq-pulse.controller/1"
            assert controller["controller"] == selector
            line, = controller["lines"]
            assert (line["line"], line["qudit"], line["role"]) == (selector, selector, "readout"), line
            assert line.get("line_place") == (place if expect_line_places else None), line
            assert [event["line"] for event in controller["events"]] == [selector]
            if source == "both":
                assert engine.artifact_json(run, "schedule") == schedule
                assert [event["line"] for event in run["schedule"]["events"]] == [0, 1]
            report[name] = controller
        assert report["default"]["events"] == report["alternate"]["events"]
        return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", required=True, type=Path)
    parser.add_argument("--expect-line-places", action="store_true")
    parser.add_argument("--scratch", type=Path)
    args = parser.parse_args()
    profile = read_toolchain(args.profile)
    if not profile.get("capi_library"):
        parser.error("the profile needs environment.capi_library")
    with TemporaryDirectory(prefix="test-controller-partitions-", dir=args.scratch) as directory:
        report = check(directory, profile, args.expect_line_places)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
