#!/usr/bin/env python3
"""NB3-05 database-free result replay. No startup, provider calls, media writes or pytest.

Uses the prior private PNGs (or --fixtures DIR) read-only. Downloads, artifact
creation and all persistence are replaced with in-memory implementations.
"""
from __future__ import annotations

import copy
import hashlib
import importlib
import json
import os
import socket
import sqlite3
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "apps/api"))


def prohibit_io(*args, **kwargs):
    raise AssertionError("NB3 result checks prohibit database and network access")


def audit_no_mutation(event, args):
    if event == "open":
        _, mode, flags = args
        if (mode and any(character in mode for character in "wax+")) or flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND):
            prohibit_io()
    elif event in {"os.mkdir", "os.remove", "os.rename", "os.rmdir", "subprocess.Popen"}:
        prohibit_io()


sys.addaudithook(audit_no_mutation)
sqlite3.connect = prohibit_io
socket.socket.connect = prohibit_io
socket.create_connection = prohibit_io
runner_module = importlib.import_module("app.runner")
layers = importlib.import_module("app.runner_layers")
artifacts = importlib.import_module("app.graph.artifacts")
kie_model = importlib.import_module("app.graph.executors.kie_model")
image_ops = importlib.import_module("app.graph.executors.image_ops")
schemas = importlib.import_module("app.graph.schemas")
FIXTURES = ROOT.parent / "kie-ai/kie-api-nano-banana-3/outputs/nb3-live-20261213"
if "--fixtures" in sys.argv:
    index = sys.argv.index("--fixtures")
    FIXTURES = Path(sys.argv[index + 1])
    del sys.argv[index:index + 2]
NAMES = ["background.png", "mug.png", "ball.png"]
URLS = ["https://example.invalid/" + name for name in NAMES]


class Replay:
    def __init__(self, *, missing=(), invalid=(), mismatch=(), opaque=(), publish_failed=(), count="auto", urls=None):
        self.job = {"job_id": "pure-layer-job", "model_key": layers.LAYERS_MODEL, "status": "running",
                    "resolved_options_json": {"num_layers": count}, "submit_response_json": {},
                    "validation_json": {}, "prompt_context_json": {}, "raw_prompt": "", "final_status_json": {}}
        self.assets = {}
        self.downloads = []
        self.published = []
        self.events = []
        self.status = {"state": "succeeded", "output_urls": URLS if urls is None else urls}
        self.missing, self.invalid, self.mismatch, self.opaque, self.publish_failed = missing, invalid, mismatch, opaque, publish_failed
        self.inspect_original = layers.inspect_layer
        self.current_index = 0

    def update(self, job_id, values):
        self.job.update(copy.deepcopy(values))
        return copy.deepcopy(self.job)

    def save(self, asset):
        self.assets[asset["asset_id"]] = copy.deepcopy(asset)
        return copy.deepcopy(asset)

    def download(self, url, destination, output_format):
        ordinal = int(Path(destination).stem.rsplit("-", 1)[1]) - 1
        self.current_index = ordinal
        self.downloads.append((ordinal, output_format))
        if ordinal in self.missing:
            raise OSError("Simulated unavailable download")

    def inspect(self, destination):
        ordinal = int(destination.stem.rsplit("-", 1)[1]) - 1
        if ordinal in self.invalid:
            raise ValueError("Simulated undecodable image")
        # Exercise the actual PNG reader on the prior original, without copies.
        result = self.inspect_original(FIXTURES / NAMES[min(ordinal, 2)])
        if ordinal in self.mismatch:
            result["width"] += 1
        if ordinal in self.opaque:
            result["alpha"] = None
        return result

    def artifact(self, request):
        # Real publish_job_artifact invokes this SDK boundary; no files created.
        index = int(request["slug"].rsplit("-", 1)[1]) - 1
        self.current_index = index
        if index in self.publish_failed:
            raise OSError("Simulated artifact save failure")
        self.published.append(copy.deepcopy(request))
        return {"run_id": f"run-{index}", "run_dir": str(layers.settings.outputs_dir / f"pure-{index}"),
                "outputs": [{"original_path": "original/output_01.png", "width": 1024, "height": 1024}]}

    def run(self):
        with patch.object(layers.store, "get_job", side_effect=lambda _: copy.deepcopy(self.job)), \
             patch.object(layers.store, "update_job", side_effect=self.update), \
             patch.object(layers.store, "get_assets_by_job_id", side_effect=lambda _: list(copy.deepcopy(self.assets).values())), \
             patch.object(layers.store, "create_or_update_asset", side_effect=lambda asset: self.save({"asset_id": asset.get("asset_id", f"asset-{self.current_index}"), **asset})), \
             patch.object(layers.store, "append_job_event", side_effect=lambda *args: self.events.append(copy.deepcopy(args))), \
             patch.object(layers.kie_adapter, "download_job_output", side_effect=self.download), \
             patch.object(layers.kie_adapter, "create_run_artifact", side_effect=self.artifact), \
             patch.object(layers, "inspect_layer", side_effect=self.inspect):
            return runner_module.MediaRunner()._finalize_job_from_status(copy.deepcopy(self.job), copy.deepcopy(self.status))

    @property
    def group(self):
        return self.job["artifact_json"]["result_group"]


def graph_outputs(replay):
    node = schemas.GraphWorkflowNode(id="layers", type="model.kie.layers", fields={})
    with patch.object(kie_model.registry, "get_definition", return_value=SimpleNamespace(source={"model_key": layers.LAYERS_MODEL, "output_media_type": "image"})):
        outputs = kie_model.completed_kie_job_outputs(node=node, job=json.loads(json.dumps(replay.job)), assets=list(reversed(list(replay.assets.values()))), batch_id="batch")
    return node, outputs


class LayerResults(unittest.TestCase):
    def test_original_fixtures_are_png_with_positioned_alpha_and_unchanged(self):
        before = {name: hashlib.sha256((FIXTURES / name).read_bytes()).hexdigest() for name in NAMES}
        expected = json.loads((FIXTURES / "nano-banana-3-layer-decomposition.json").read_text())
        self.assertEqual(before, {item["name"]: item["sha256"] for item in expected["outputs"]})
        replay = Replay()
        replay.run()
        self.assertEqual([layers.inspect_layer(FIXTURES / name)["alpha"] for name in NAMES], [[255, 255], [0, 255], [0, 255]])
        self.assertEqual(before, {name: hashlib.sha256((FIXTURES / name).read_bytes()).hexdigest() for name in NAMES})

    def test_complete_set_persists_on_every_asset_and_job_after_json_reload(self):
        replay = Replay()
        result = replay.run()
        self.assertEqual(result["status"], "completed")
        self.assertTrue(replay.group["complete"])
        self.assertEqual(replay.downloads, [(0, "png"), (1, "png"), (2, "png")])
        self.assertEqual([item["ordinal"] for item in replay.group["slots"]], [0, 1, 2])
        self.assertEqual(replay.group["group_id"], replay.job["job_id"])
        for asset in replay.assets.values():
            saved = json.loads(json.dumps(asset))["payload_json"]["graph"]
            self.assertEqual(saved["output_metadata"]["result_group"], replay.group)
        self.assertEqual([request["outputs"][0]["metadata"]["provider_ordinal"] for request in replay.published], [0, 1, 2])

    def test_missing_middle_keeps_third_download_and_original_position(self):
        replay = Replay(missing={1})
        replay.run()
        self.assertEqual(list(replay.assets), ["asset-0", "asset-2"])
        self.assertEqual([slot["status"] for slot in replay.group["slots"]], ["available", "download_failed", "available"])
        self.assertEqual(len(replay.downloads), 3)
        self.assertFalse(replay.group["complete"])
        self.assertTrue(replay.assets["asset-0"]["payload_json"]["graph"]["output_metadata"]["result_group"]["issues"])

    def test_missing_background_retains_objects_but_cannot_align(self):
        replay = Replay(missing={0})
        replay.run()
        self.assertEqual(list(replay.assets), ["asset-1", "asset-2"])
        self.assertFalse(replay.group["complete"])

    def test_duplicate_url_does_not_collapse_ordinals(self):
        replay = Replay(urls=[URLS[0], URLS[0], URLS[2]])
        replay.run()
        self.assertEqual(list(replay.assets), ["asset-0", "asset-2"])
        self.assertEqual(replay.group["slots"][1]["status"], "duplicate")
        self.assertFalse(replay.group["complete"])

    def test_invalid_url_does_not_collapse_ordinals(self):
        replay = Replay(urls=[URLS[0], None, URLS[2]])
        replay.run()
        self.assertEqual(list(replay.assets), ["asset-0", "asset-2"])
        self.assertEqual(replay.group["slots"][1]["status"], "missing")

    def test_undecodable_middle_does_not_drop_later_downloads(self):
        replay = Replay(invalid={1})
        replay.run()
        self.assertEqual(list(replay.assets), ["asset-0", "asset-2"])
        self.assertEqual(replay.group["slots"][1]["status"], "invalid_image")

    def test_mismatched_dimensions_remain_downloadable_but_block_editing(self):
        replay = Replay(mismatch={1})
        replay.run()
        self.assertEqual(len(replay.assets), 3)
        self.assertEqual(replay.group["slots"][1]["status"], "size_mismatch")
        self.assertFalse(replay.group["complete"])

    def test_missing_object_alpha_remains_downloadable_but_blocks_editing(self):
        replay = Replay(opaque={1})
        replay.run()
        self.assertEqual(len(replay.assets), 3)
        self.assertEqual(replay.group["slots"][1]["status"], "missing_alpha")
        self.assertFalse(replay.group["complete"])

    def test_publish_failure_still_publishes_later_layers(self):
        replay = Replay(publish_failed={1})
        replay.run()
        self.assertEqual(list(replay.assets), ["asset-0", "asset-2"])
        self.assertEqual(replay.group["slots"][1]["status"], "publish_failed")
        self.assertFalse(replay.group["complete"])

    def test_zero_files_fails_with_a_saved_manifest(self):
        replay = Replay(urls=[])
        result = replay.run()
        self.assertEqual(result["status"], "failed")
        self.assertFalse(replay.group["complete"])

    def test_bad_count_and_explicit_count_discrepancy_are_incomplete(self):
        for replay in (Replay(urls=URLS[:2]), Replay(count=4)):
            replay.run()
            self.assertFalse(replay.group["complete"])
            self.assertTrue(replay.group["issues"])

    def test_repeat_terminal_status_does_not_republish(self):
        replay = Replay()
        replay.run()
        replay.run()
        self.assertEqual(len(replay.downloads), 3)
        self.assertEqual(len(replay.assets), 3)
        self.assertTrue(replay.group["complete"])

    def test_graph_reloads_provider_order_and_persists_gap(self):
        replay = Replay(missing={1})
        replay.run()
        node, outputs = graph_outputs(replay)
        self.assertEqual([ref.asset_id for ref in outputs["image"]], ["asset-0", "asset-2"])
        created = []
        def create(payload):
            created.append(copy.deepcopy(payload))
            return {"artifact_id": str(len(created))}
        with patch.object(artifacts.store, "create_graph_artifact", side_effect=create):
            registered = artifacts.register_output_artifacts(workflow_id="workflow", run_id="run", node=node, outputs=outputs, input_refs=[])
        self.assertEqual([item["output_index"] for item in created if item["output_port"] == "image"], [0, 2])
        restored = artifacts.output_payload_to_refs(json.loads(json.dumps({port: [ref.model_dump() for ref in refs] for port, refs in registered.items()})))
        self.assertEqual([ref.metadata["provider_ordinal"] for ref in restored["image"]], [0, 2])
        split_node = schemas.GraphWorkflowNode(id="split", type="image.split", fields={"outputs": 3})
        context = SimpleNamespace(inputs_for=lambda *_: restored["image"], record_node_metric=lambda *_: None)
        split = image_ops.ImageSplitExecutor().execute(split_node, context)
        self.assertEqual(list(split), ["image_1", "image_3"])
        self.assertEqual(split["image_3"][0].asset_id, "asset-2")

    def test_split_default_retains_the_last_surviving_position(self):
        replay = Replay(missing={1})
        replay.run()
        _, outputs = graph_outputs(replay)
        node = schemas.GraphWorkflowNode(id="split", type="image.split", fields={})
        context = SimpleNamespace(inputs_for=lambda *_: outputs["image"], record_node_metric=lambda *_: None)
        result = image_ops.ImageSplitExecutor().execute(node, context)
        self.assertEqual(list(result), ["image_1", "image_3"])

    def test_six_layers_and_background_only_survivor_keep_their_identity(self):
        for replay in (Replay(urls=URLS + ["https://example.invalid/extra-" + str(i) + ".png" for i in range(3)]), Replay(missing={1, 2})):
            replay.run()
            _, outputs = graph_outputs(replay)
            self.assertEqual([ref.metadata["provider_ordinal"] for ref in outputs["image"]], [slot["ordinal"] for slot in replay.group["slots"] if slot.get("asset_id")])
            self.assertEqual(replay.group["complete"], len(replay.assets) == 6)

    def test_legacy_graph_uses_persisted_indices_instead_of_timestamps(self):
        replay = Replay()
        replay.run()
        replay.job.pop("artifact_json")
        replay.job["final_status_json"] = {}
        _, outputs = graph_outputs(replay)
        self.assertEqual([ref.metadata["provider_ordinal"] for ref in outputs["image"]], [0, 1, 2])
        self.assertFalse(outputs["image"][0].metadata["result_group_complete"])

    def test_failed_and_pending_provider_states_keep_existing_behavior(self):
        failed = Replay()
        failed.status = {"state": "failed", "error_message": "Provider failed"}
        result = failed.run()
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["error"], "Provider failed")
        self.assertEqual(failed.downloads, [])
        pending = Replay()
        pending.status = {"state": "running"}
        self.assertEqual(pending.run()["status"], "running")
        self.assertEqual(pending.downloads, [])

    def test_ordinary_split_preserves_order_and_rejects_excess_outputs(self):
        refs = [schemas.GraphOutputRef(kind="asset", media_type="image", asset_id=str(index)) for index in range(2)]
        context = SimpleNamespace(inputs_for=lambda *_: refs, record_node_metric=lambda *_: None)
        node = schemas.GraphWorkflowNode(id="split", type="image.split", fields={"outputs": 2})
        result = image_ops.ImageSplitExecutor().execute(node, context)
        self.assertEqual([result[port][0].asset_id for port in result], ["0", "1"])
        node.fields["outputs"] = 3
        with self.assertRaisesRegex(ValueError, "only received 2 images"):
            image_ops.ImageSplitExecutor().execute(node, context)

    def test_suno_result_branch_still_returns_tracks_and_job(self):
        node = schemas.GraphWorkflowNode(id="music", type="model.kie.music", fields={})
        job = {"job_id": "music-job"}
        track = schemas.GraphOutputRef(kind="value", media_type="music_track", value={"title": "Track"})
        with patch.object(kie_model.registry, "get_definition", return_value=SimpleNamespace(source={"model_key": "suno-generate-music"})), \
             patch.object(kie_model, "_suno_track_outputs", return_value={"track_1": [track], "track_2": []}):
            result = kie_model.completed_kie_job_outputs(node=node, job=job, assets=[], batch_id="batch")
        self.assertEqual(set(result), {"track_1", "job"})
        self.assertEqual(result["track_1"][0], track)
        self.assertEqual(result["job"][0].job_id, "music-job")

    def test_other_models_keep_existing_graph_and_runner_behavior(self):
        replay = Replay()
        replay.job["model_key"] = "nano-banana-pro"
        replay.run()
        self.assertEqual(len(replay.assets), 3)
        self.assertNotIn("result_group", replay.job["artifact_json"])
        node = schemas.GraphWorkflowNode(id="normal", type="model.kie.normal", fields={})
        with patch.object(kie_model.registry, "get_definition", return_value=SimpleNamespace(source={"model_key": "nano-banana-pro"})):
            outputs = kie_model.completed_kie_job_outputs(node=node, job=replay.job, assets=list(replay.assets.values()), batch_id="batch")
        self.assertEqual(len(outputs["image"]), 3)
        self.assertEqual(outputs["image"][0].metadata, {})


if __name__ == "__main__":
    unittest.main(verbosity=2)
