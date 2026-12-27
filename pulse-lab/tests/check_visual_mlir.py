"""Compare direct visual MLIR schedules with the Python and Rust workers."""

import argparse
import json
import math
from pathlib import Path
import tempfile

from .check_visual_parity import timed_drives
from .engine_fixture import EngineFixture, read_profile
from .visual_cases import CASES, Q0, READOUT, node, program


def compile_graph(engine, case, language, names, options=None, action="compile", **recipe_fields):
    source = f"programs/{case}.pulse.json"
    target = {}
    if language in ("python", "rust"):
        target = engine.call("read_recipe", path=f"experiments/rabi-{language}.lab.json")["recipe"]["routine"]["options"]
        target["qudits" if language == "python" else "modes"] = list(names)
    elif options is None:
        target.update(target_profile="routines/transmon-target.json", schedule="alap")
    recipe = {"version": 1, "name": f"{case} {language}", "target": "transmon_surface17",
              "routine": {"kind": "visual", "source": source, "options": {**target, "language": language, **(options or {})}},
              "axes": [], **recipe_fields}
    if language == "mlir" and options is not None:
        recipe["routine"]["options"]["modes"] = list(names)
    path = f"experiments/{case}-{language}.lab.json"
    saved = engine.call("create_recipe", path=path, recipe=recipe)
    submitted = engine.call("submit", path=path, revision=saved["revision"], action=action)
    run = engine.service.runs.wait(submitted["id"], 90)
    if run["status"] != "succeeded":
        raise AssertionError(f"{case} {language}: {run.get('error')}")
    return run


def stable_schedule(run):
    return {"duration_ns": run["schedule"]["duration_ns"], "drives": timed_drives(run)}


def explicit_feedback():
    return program("direct_feedback", [
        node("prepare", "square", channel="q0", duration_ns=20, amplitude=math.pi / 80),
        node("envelope", "waveform", shape="square", result="probe_envelope", duration_ns=16, amplitude=0.08),
        node("align", "sync", channels=["q0", "r0"]),
        node("measure", "measure", channel="r0", waveform="probe_envelope", result="read_bit"),
        node("await_measurement", "sync", channels=["q0", "r0"]),
        node("branch", "conditional", condition="read_bit", body=[
            node("correct", "square", channel="q0", duration_ns=8, amplitude=0.12),
        ], else_body=[node("idle", "wait", channel="q0", duration_ns=8)]),
        node("align_outcome", "sync", channels=["q0", "r0"]),
        node("final_read", "measure", channel="r0", waveform="probe_envelope", result="final"),
    ], channels=(Q0, READOUT))


def check(engine):
    reports = {}
    for case in ("timeline", "waveforms", "frames", "repeat", "acquire", "variable_timing", "scalar_expression"):
        graph = CASES[case]()
        names = sorted({channel["carrier"] for channel in graph["channels"]})
        engine.call("save_visual", path=f"programs/{case}.pulse.json", program=graph)
        reports[case] = {}
        envelopes = []
        for language in ("python", "rust", "mlir"):
            options = None
            if case == "waveforms":
                options = {"sample_rate_ghz": 2.0}
                if language == "mlir":
                    options.update(target_profile="routines/transmon-target.json", schedule="alap")
            run = compile_graph(engine, case, language, names, options)
            reports[case][language] = stable_schedule(run)
            if case == "waveforms":
                artifact = engine.artifact_json(run, "controller")
                envelope, = (event for event in artifact["events"] if event.get("waveform", {}).get("shape") == "gaussian_square")
                envelopes.append(envelope["samples"])
            if language == "mlir":
                captured = engine.call("read_run_visual", id=run["id"])
                assert captured["language"] == "mlir" and captured["source"].endswith(".mlir")
                assert captured["source_map"], captured
        expected = reports[case]["python"]
        assert reports[case]["rust"] == expected, reports[case]
        assert reports[case]["mlir"] == expected, reports[case]
        if envelopes:
            for channel in ("re", "im"):
                assert len(envelopes[0][channel]) == 64
                for actual in envelopes[1:]:
                    assert all(math.isclose(value, expected, abs_tol=1e-12) for value, expected in
                               zip(actual[channel], envelopes[0][channel], strict=True)), envelopes

    graph = explicit_feedback()
    engine.call("save_visual", path="programs/direct_feedback.pulse.json", program=graph)
    result = compile_graph(engine, "direct_feedback", "mlir", [0], options={
        "drive_frequencies_hz": [5e9], "readout_frequencies_hz": [6.75e9],
        "qudit_frequency_hz": [5e9], "drive_scale_rad_per_ns": [1], "population_level": 0,
    }, action="run", shots=32)
    point = engine.point(result)
    assert len(point["measurements"]) == 2 and point["record_count"] == 32, point
    assert point["branch_count"] > 1
    replay = engine.call("reproduce_run", id=result["id"], input_revision=result["input_revision"])
    repeated = engine.service.runs.wait(replay["id"], 90)
    assert repeated["status"] == "succeeded", repeated.get("error")
    assert engine.point(repeated)["metrics"] == point["metrics"]
    reports["feedback"] = {"duration_ns": point["schedule"]["duration_ns"], "branches": point["branch_count"],
                           "records": point["record_count"], "population": point["metrics"]["population"]}

    starter = Path(__file__).resolve().parents[1] / "browser-starter"
    adaptive_path = "experiments/browser-classical-wait.lab.json"
    recipe = json.loads((starter / adaptive_path).read_text())
    routine = recipe["routine"]
    for path in (routine["source"], routine["options"]["target_profile"]):
        engine.call("create_file", path=path, text=(starter / path).read_text())
    saved = engine.call("create_recipe", path=adaptive_path, recipe=recipe)
    submitted = engine.call("submit", path=adaptive_path, revision=saved["revision"], action="run")
    adaptive = engine.service.runs.wait(submitted["id"], 90)
    assert adaptive["status"] == "succeeded", adaptive.get("error")
    durations = [step["metrics"]["simulated_duration_ns"] for step in adaptive["results"]]
    assert durations == [206.5, 218.5], durations
    reports["allocated_adaptive_wait"] = durations
    return reports


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", type=Path, required=True)
    parser.add_argument("--scratch", type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(dir=args.scratch) as scratch:
        with EngineFixture(scratch, read_profile(args.profile)) as engine:
            reports = check(engine)
    print(json.dumps(reports, indent=2))
    if args.report:
        args.report.write_text(json.dumps(reports, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
