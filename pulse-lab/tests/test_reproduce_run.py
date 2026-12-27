"""Reproduce captured simulation inputs through the normal job queue."""

import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

from pulselab.mcp import dispatch
from pulselab.service import Service
from pulselab.workspace import WorkspaceError


WORKER = """import json
import os
from pathlib import Path
import sys

request = json.load(sys.stdin)
if os.environ['REPLAY_PROFILE'] == 'fails':
    print(json.dumps({'version': 1, 'ok': False, 'error': 'fixture worker failure'}))
    raise SystemExit(0)
root = Path(request['project_root'])
scale = json.loads((root / 'scale.json').read_text())
points = request['points']
results = [
    {'point': point, 'metrics': {'signal': point['amplitude'] * scale,
                                 'extra_file': int((root / 'unrecorded.txt').exists())}}
    for point in points
]
print(json.dumps({'version': 1, 'ok': True, 'results': results}))
"""


class ReproduceRunTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.project = self.root / "project"
        self.project.mkdir()
        self.write_config("original")
        (self.project / "worker.py").write_text(WORKER, encoding="utf-8")
        (self.project / "scale.json").write_text("3", encoding="utf-8")
        self.service = Service(self.project, self.root / "state")
        self.addCleanup(self.service.runs.close)

    def write_config(self, profile, hardware=False):
        config = {"version": 1, "environment": {"variables": {"REPLAY_PROFILE": profile}}}
        if hardware:
            config["hardware_backends"] = {
                "fixture": {"command": [sys.executable, "{source}"], "targets": ["test"],
                            "max_points": 10, "max_shots": 1},
            }
        (self.project / "pulse-lab.json").write_text(json.dumps(config), encoding="utf-8")

    def recipe(self, name="simulation", backend="simulator"):
        return self.service.call("create_recipe", {"path": f"{name}.lab.json", "recipe": {
            "version": 1, "name": name, "target": "test", "backend": backend,
            "routine": {"kind": "command", "source": "worker.py", "entry": "main",
                        "command": [sys.executable, "{source}"], "dependencies": ["scale.json"]},
            "axes": [{"name": "amplitude", "start": 1, "stop": 3, "count": 3, "type": "integer"}],
        }})

    def submit(self, recipe, **options):
        return self.service.call("submit", {"path": recipe["path"], "revision": recipe["revision"], **options})

    def finish(self, job):
        return self.service.runs.wait(job["id"], 10)

    def reproduce(self, job):
        return self.service.call("reproduce_run", {"id": job["id"], "input_revision": job["input_revision"]})

    def record_path(self, run):
        return self.root / "state" / "runs" / run["id"]

    def test_reproduces_ordered_points_and_dependencies_after_working_files_change(self):
        original = self.finish(self.submit(self.recipe()))
        self.assertEqual(original["status"], "succeeded")
        path = self.record_path(original)
        old_record = (path / "run.json").read_bytes()
        (path / "input" / "unrecorded.txt").write_text("never captured", encoding="utf-8")
        (self.project / "worker.py").unlink()
        (self.project / "scale.json").write_text("7", encoding="utf-8")
        (self.project / "simulation.lab.json").unlink()
        self.write_config("fails")

        with self.assertRaisesRegex(WorkspaceError, "revision changed"):
            self.service.call("reproduce_run", {"id": original["id"], "input_revision": "stale"})

        class InProcessClient:
            def call(_self, method, params):
                return self.service.call(method, params)

        reply = dispatch({
            "jsonrpc": "2.0", "id": 1, "method": "tools/call",
            "params": {"name": "pulse_lab_reproduce_run",
                       "arguments": {"id": original["id"], "input_revision": original["input_revision"]}},
        }, InProcessClient())
        queued = json.loads(reply["result"]["content"][0]["text"])
        self.assertEqual(queued["status"], "queued")
        replay = self.finish(queued)
        self.assertEqual(replay["status"], "succeeded")
        self.assertEqual(replay["reproduced_from"], original["id"])
        self.assertNotEqual(replay["id"], original["id"])
        for key in ("recipe", "input_revision", "input_plan_revision", "captured_at", "git_revision", "files"):
            self.assertEqual(replay[key], original[key])
        self.assertEqual(replay["results"], original["results"])
        self.assertEqual([row["metrics"] for row in replay["results"]],
                         [{"signal": value, "extra_file": 0} for value in (3, 6, 9)])
        self.assertEqual((path / "run.json").read_bytes(), old_record)
        self.assertFalse((self.record_path(replay) / "input" / "unrecorded.txt").exists())
        self.assertEqual((self.project / "scale.json").read_text(), "7")
        next_replay = self.finish(self.reproduce(replay))
        self.assertEqual(next_replay["reproduced_from"], replay["id"])
        self.assertEqual(next_replay["input_revision"], original["input_revision"])

    def test_rejects_modified_bytes_and_modified_manifest_without_creating_a_run(self):
        first = self.finish(self.submit(self.recipe()))
        path = self.record_path(first)
        (path / "input" / "scale.json").write_text("4", encoding="utf-8")
        with self.assertRaisesRegex(WorkspaceError, "scale.json.*revision"):
            self.reproduce(first)
        run_record = path / "run.json"
        data = json.loads(run_record.read_text(encoding="utf-8"))
        data["files"].pop("scale.json")
        run_record.write_text(json.dumps(data), encoding="utf-8")
        with self.assertRaisesRegex(WorkspaceError, "manifest.*revision"):
            self.reproduce(first)
        self.assertEqual(len(self.service.call("list_runs")), 1)

    def test_rejects_changed_normalized_plan_and_accepts_original_legacy_records(self):
        original = self.finish(self.submit(self.recipe()))
        run_record = self.record_path(original) / "run.json"
        data = json.loads(run_record.read_text(encoding="utf-8"))
        data["recipe"]["axes"][0]["count"] = 2
        run_record.write_text(json.dumps(data), encoding="utf-8")
        with self.assertRaisesRegex(WorkspaceError, "execution plan.*revision"):
            self.reproduce(original)
        data["recipe"]["axes"][0]["count"] = 3
        data.pop("input_plan_revision")
        run_record.write_text(json.dumps(data), encoding="utf-8")
        replay = self.finish(self.reproduce(original))
        self.assertEqual(replay["results"], original["results"])
        self.assertTrue(replay["input_plan_revision"])

    def test_simulation_failure_can_be_reproduced_but_compile_and_hardware_cannot(self):
        recipe = self.recipe()
        self.write_config("fails")
        with self.service.runs._lock:
            queued = self.submit(recipe)
            with self.assertRaisesRegex(WorkspaceError, "original simulation to finish"):
                self.reproduce(queued)
        failure = self.finish(queued)
        self.assertEqual(failure["status"], "failed")
        self.write_config("current", hardware=True)
        repeat_failure = self.finish(self.reproduce(failure))
        self.assertEqual(repeat_failure["status"], "failed")
        self.assertEqual(repeat_failure["error"], failure["error"])

        compiled = self.finish(self.submit(recipe, action="compile"))
        self.assertEqual(compiled["status"], "succeeded")
        with self.assertRaisesRegex(WorkspaceError, "Only a recorded simulation"):
            self.reproduce(compiled)

        hardware = self.recipe("instrument", backend="hardware:fixture")
        ticket = self.service.call("hardware_preflight", {"path": hardware["path"], "revision": hardware["revision"]})
        acquired = self.finish(self.submit(hardware, approval=ticket["approval"]))
        self.assertEqual(acquired["status"], "succeeded")
        with self.assertRaisesRegex(WorkspaceError, "new current-hardware preflight"):
            self.reproduce(acquired)
