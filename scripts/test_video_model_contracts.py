# Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
"""Pure SDK/catalog checks. Run directly; never collect the DB-backed pytest conftest."""
from __future__ import annotations

import ast
import importlib
from collections import defaultdict
from pathlib import Path
import sys
from types import ModuleType
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[1]
SDK = ROOT.parent / "kie-ai" / "kie_codex_bootstrap"
sys.path.insert(0, str(ROOT / "apps" / "api"))

# Registry definition builders need no store or provider implementation.
for name in ("app.store", "app.kie_adapter"):
    sys.modules[name] = ModuleType(name)
system_nodes = ModuleType("app.graph.system_nodes")
system_nodes.system_node_definitions = lambda: []
sys.modules[system_nodes.__name__] = system_nodes
GraphNodeRegistry = importlib.import_module("app.graph.registry").GraphNodeRegistry
graph_schemas = importlib.import_module("app.graph.schemas")
GraphWorkflowNode = graph_schemas.GraphWorkflowNode
GraphError = graph_schemas.GraphError
derive_studio_model_support = importlib.import_module("app.model_support").derive_studio_model_support
video_contract = importlib.import_module("app.seedance")
is_frame_reference_video_model = video_contract.is_frame_reference_video_model
end_frame_needs_start = video_contract.end_frame_needs_start


def pure_function(path, name, namespace):
    tree = ast.parse((ROOT / path).read_text())
    function = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name)
    code = compile(ast.fix_missing_locations(ast.Module(body=[ast.ImportFrom(module="__future__", names=[ast.alias(name="annotations")], level=0), function], type_ignores=[])), str(path), "exec")
    exec(code, namespace)
    return namespace[name]


class VideoModelContracts(unittest.TestCase):
    def test_definitions_from_readonly_sdk(self):
        for key in ("seedance-2.6", "happywan", "happywan-prime"):
            with self.subTest(key=key):
                raw = yaml.safe_load((SDK / "specs" / "models" / (key.replace("-", "_").replace(".", "_") + ".yaml")).read_text())
                model = {"key": key, "label": raw["label"], "raw": raw, "task_modes": raw["task_modes"], "input_patterns": list(raw["prompt"]["default_profile_keys_by_input_pattern"]), "options": raw["options"], "media_types": ["video"]}
                self.assertTrue(derive_studio_model_support(model)["studio_exposed"])
                definition = GraphNodeRegistry()._kie_model_definition(model)
                self.assertEqual(definition.type, "model.kie." + key.replace("-", "_").replace(".", "_"))
                self.assertEqual(definition.source["model_key"], key)
                inputs = {port.id: port for port in definition.ports["inputs"]}
                self.assertEqual(inputs["reference_images"].max, 50 if key.startswith("happywan") else 30)
                self.assertEqual(inputs["reference_videos"].max, 10)
                self.assertEqual(inputs["reference_audios"].max, 10)
                self.assertEqual(inputs["end_frame"].max, 1)
                fields = {field.id: field for field in definition.fields}
                self.assertEqual(fields["resolution"].default.lower(), "720p")
                self.assertEqual(fields["resolution"].options, raw["options"]["resolution"]["allowed"])
                self.assertEqual(fields["duration"].options, [-1])
                self.assertEqual(fields["duration"].max, 45 if key.startswith("happywan") else 30)
                self.assertIn("image", [port.id for port in definition.ports["outputs"]])
                if key == "happywan-prime":
                    self.assertEqual(fields["dynamic_range"].visible_if, {"field": "resolution", "equals": "4K"})

    def test_end_only_and_mixed_mode_validation(self):
        validate = pure_function("apps/api/app/graph/validator.py", "_validate_seedance_input_mode", {
            "is_frame_reference_video_model": is_frame_reference_video_model, "end_frame_needs_start": end_frame_needs_start, "GraphError": GraphError})
        for key in ("seedance-2.6", "happywan", "happywan-prime"):
            node = GraphWorkflowNode(id="video", type="model.kie." + key.replace("-", "_").replace(".", "_"), position={"x": 0, "y": 0}, fields={})
            definition = type("Definition", (), {"source": {"kind": "kie_model", "model_key": key}})()
            incoming = defaultdict(int, {("video", "end_frame"): 1})
            errors = []
            validate(node, definition, available_incoming_by_target_port=incoming, errors=errors)
            self.assertEqual(bool(errors), key == "seedance-2.6")
            incoming[("video", "reference_videos")] = 1
            errors = []
            validate(node, definition, available_incoming_by_target_port=incoming, errors=errors)
            self.assertTrue(any("mutually_exclusive" in error.code for error in errors))

    def test_reference_task_mode(self):
        select = pure_function("apps/api/app/graph/executors/kie_model.py", "_select_task_mode", {
            "is_frame_reference_video_model": is_frame_reference_video_model, "_normalized_model_key": lambda value: value})
        for key in ("seedance-2.6", "happywan", "happywan-prime"):
            self.assertEqual(select(["text_to_video", "reference_to_video"], output_media_type="video", has_images=False, has_videos=False, has_audios=True, model_key=key), "reference_to_video")


if __name__ == "__main__":
    unittest.main()
