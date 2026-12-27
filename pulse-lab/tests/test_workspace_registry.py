"""Exercise project selection, run isolation, and the fixed-project CLI default."""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from pulselab.service import ApiError
from pulselab.workspace import WorkspaceError
from pulselab.workspace_registry import WorkspaceRegistry

WORKER = """
import json
import sys
from pathlib import Path

request = json.load(sys.stdin)
Path(request["artifacts_dir"], "capture.txt").write_text(str(VALUE))
results = [{"point": point, "metrics": {"signal": VALUE}} for point in request["points"]]
print(json.dumps({"version": 1, "ok": True, "results": results, "artifacts": {"capture": "capture.txt"}}))
"""


class WorkspaceRegistryTest(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory(prefix="pulse-workspaces-")
        self.addCleanup(self.scratch.cleanup)
        self.root = Path(self.scratch.name).resolve()
        self.state = self.root / "hub"
        self.state.mkdir()

    def registry(self, default=None):
        registry = WorkspaceRegistry(self.state, default)
        self.addCleanup(registry.close)
        return registry

    def open(self, registry, name):
        return registry.call("open_workspace", {
            "root": str(self.root / name), "name": name, "initialize": True,
        }, None)

    def test_empty_hub_and_exclusive_profile_creation(self):
        registry = self.registry()
        self.assertEqual(registry.list_workspaces(), {"default": None, "workspaces": []})
        with self.assertRaises(ApiError) as missing:
            registry.call("workspace", None, None)
        self.assertEqual(missing.exception.code, "workspace_required")

        project = self.root / "oscillators"
        with self.assertRaises(ApiError):
            registry.open_workspace(str(project))
        self.assertFalse(project.exists())
        item = self.open(registry, "oscillators")
        profile = project / "pulse-lab.json"
        saved = profile.read_bytes()
        reopened = registry.open_workspace(str(project), initialize=True, name="Other name")
        self.assertEqual(item, reopened)
        self.assertEqual(profile.read_bytes(), saved)
        self.assertEqual(json.loads(saved), {"version": 1, "name": "oscillators", "environment": {}})

    def test_isolated_sources_runs_and_artifacts_survive_hub_restart(self):
        registry = self.registry()
        first = self.open(registry, "readout")
        second = self.open(registry, "coupler")
        first_id, second_id = first["id"], second["id"]

        def submit(identifier, value):
            registry.call("create_file", {"path": "worker.py", "text": f"VALUE = {value}\n" + WORKER}, identifier)
            recipe = registry.call("create_recipe", {"path": "sweep.lab.json", "recipe": {
                "version": 1, "name": "Signal", "target": "local",
                "routine": {"kind": "command", "source": "worker.py", "entry": "main",
                            "command": [sys.executable, "{source}"]},
                "axes": [],
            }}, identifier)
            return registry.call("submit", {"path": recipe["path"], "revision": recipe["revision"]}, identifier)["id"]

        run_a, run_b = submit(first_id, 11), submit(second_id, 22)
        for identifier, run, value in ((first_id, run_a, 11), (second_id, run_b, 22)):
            result = registry.service(identifier).runs.wait(run, timeout=10)
            self.assertEqual(result["status"], "succeeded")
            self.assertEqual(result["results"][0]["metrics"], {"signal": value})
            artifact = registry.call("read_artifact", {"id": run, "name": "capture"}, identifier)
            self.assertEqual(artifact["text"], str(value))
            self.assertEqual(parse_qs(urlsplit(artifact["downloadUrl"]).query)["workspace"], [identifier])

        with self.assertRaises(WorkspaceError):
            registry.call("read_artifact", {"id": run_a, "name": "capture"}, second_id)
        with self.assertRaises(ApiError) as invalid:
            registry.call("list_runs", None, "missing")
        self.assertEqual(invalid.exception.code, "workspace_not_found")
        registry.close()

        reopened = self.registry()
        self.assertEqual(reopened.open_workspace(first["root"]), first)
        self.assertEqual(reopened.call("get_run", {"id": run_b}, second_id)["id"], run_b)
        self.assertIsNone(reopened.list_workspaces()["default"])

    def test_explicit_cli_default_does_not_turn_into_hub_default(self):
        project = self.root / "ions"
        project.mkdir()
        (project / "pulse-lab.json").write_text('{"version": 1, "name": "Ion schedule"}')
        registry = self.registry(project)
        default = registry.list_workspaces()["default"]
        self.assertEqual(registry.call("workspace", None, None)["name"], "Ion schedule")
        self.assertEqual(registry.call("workspace", None, default)["root"], str(project))
        registry.close()

        neutral = self.registry()
        self.assertIsNone(neutral.list_workspaces()["default"])
        self.assertEqual(neutral.call("workspace", None, default)["root"], str(project))
        self.assertEqual(neutral.service(default).state, self.state)
