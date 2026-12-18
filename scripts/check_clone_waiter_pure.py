#!/usr/bin/env python3
"""KIE polling regression checks using a fake clock, queue and in-memory outputs."""
import importlib
import sys
import unittest
from contextlib import ExitStack
from types import SimpleNamespace
from unittest.mock import patch

sys.dont_write_bytecode = True
importlib.import_module("pure_check_bootstrap").setup_pure_check("Clone waiter")
k = importlib.import_module("app.graph.executors.kie_model")
runner = importlib.import_module("app.runner").runner
schemas = importlib.import_module("app.graph.schemas")


class Clock:
    def __init__(self):
        self.now = 0.0
        self.sleeps = []

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds


class WaiterContracts(unittest.TestCase):
    def scenario(self, recover, statuses, *, error=None, assets=None, cancel_at=None, disappear=False, tick_times=()):
        clock = Clock()
        job = {"job_id": "job", "status": statuses[0], "provider_task_id": "task", "error": error}
        metrics = {}
        cancel_checks = []
        def cancelled():
            cancel_checks.append(clock.now)
            return cancel_at is not None and clock.now >= cancel_at
        context = SimpleNamespace(run_id="memory", record_node_metric=lambda _node, key, value: metrics.__setitem__(key, value), is_cancel_requested=cancelled)
        sequence = iter(statuses[1:])
        times = iter(tick_times)
        def tick():
            job["status"] = next(sequence, job["status"])
            clock.now = next(times, clock.now)
        node = schemas.GraphWorkflowNode(id="n", type="model.kie.memory")
        stack = ExitStack()
        stack.enter_context(patch.object(k.time, "time", side_effect=lambda: clock.now))
        stack.enter_context(patch.object(k.time, "perf_counter", side_effect=lambda: clock.now))
        stack.enter_context(patch.object(k.time, "sleep", side_effect=clock.sleep))
        stack.enter_context(patch.object(k.store, "get_job", side_effect=lambda _: None if disappear else job))
        stack.enter_context(patch.object(k.store, "get_assets_by_job_id", return_value=assets if assets is not None else [{"asset_id": "a"}, {"asset_id": "b"}]))
        submit = stack.enter_context(patch.object(k.service, "submit_jobs", return_value=({"batch_id": "batch"}, [job])))
        stack.enter_context(patch.object(k.service, "build_validation_bundle"))
        stack.enter_context(patch.object(k, "emit"))
        tick_spy = stack.enter_context(patch.object(runner, "tick", side_effect=tick))
        cancel = stack.enter_context(patch.object(k, "cancel_batch_jobs"))
        stack.enter_context(patch.object(k.registry, "get_definition", return_value=schemas.GraphNodeDefinition(type=node.type, title="Memory", category="Memory", source={"model_key": "m"})))
        def invoke():
            if recover:
                return k.wait_for_existing_kie_job(node=node, context=context, job_id="job", batch_id="batch")
            return k.submit_and_wait_for_kie_request(node=node, context=context, request=k.ValidateRequest(model_key="m"), model_key="m")
        return SimpleNamespace(stack=stack, invoke=invoke, metrics=metrics, clock=clock, checks=cancel_checks, submit=submit, tick=tick_spy, cancel=cancel)

    def test_both_wrappers_poll_once_finalize_ordered_assets_and_metrics(self):
        for recover in (False, True):
            case = self.scenario(recover, ["queued", "completed"])
            with case.stack:
                outputs = case.invoke()
            self.assertEqual([ref.asset_id for ref in outputs["image"]], ["a", "b"])
            self.assertEqual(outputs["job"][0].metadata, {"batch_id": "batch"})
            namespace = "kie_recovery" if recover else "kie"
            self.assertEqual(case.metrics[namespace + "_poll_count"], 1)
            self.assertEqual(case.metrics[namespace + "_polling_duration_seconds"], 0.5)
            self.assertEqual(case.metrics[namespace + "_poll_interval_seconds"], 0.5)
            self.assertEqual(case.metrics["submission_stage"], "provider_result")
            self.assertIs(case.metrics["provider_submitted"], True)
            self.assertEqual(case.submit.call_count, 0 if recover else 1)
            self.assertEqual(case.clock.sleeps, [0.25, 0.25])

    def test_polling_uses_elapsed_time_transitions_and_rounds_duration(self):
        for recover in (False, True):
            case = self.scenario(recover, ["queued", "running", "running", "completed"], tick_times=(10, 45, 180.123456))
            with case.stack:
                case.invoke()
            namespace = "kie_recovery" if recover else "kie"
            self.assertEqual(case.metrics[namespace + "_poll_count"], 3)
            self.assertEqual(case.metrics[namespace + "_poll_interval_seconds"], 4)
            self.assertEqual(case.metrics[namespace + "_polling_duration_seconds"], 184.1235)
            self.assertAlmostEqual(sum(case.clock.sleeps), 7)
            self.assertLessEqual(max(case.clock.sleeps), 0.25)

    def test_terminal_failures_and_missing_assets_have_exact_errors(self):
        cases = (("failed", None, None, "KIE job did not complete: failed"), ("cancelled", None, None, "KIE job did not complete: cancelled"), ("completed", None, [], "KIE job completed without creating an asset."))
        for recover in (False, True):
            for status, error, assets, message in cases:
                case = self.scenario(recover, [status], error=error, assets=assets)
                with case.stack, self.assertRaises(ValueError) as caught:
                    case.invoke()
                self.assertEqual(str(caught.exception), message)
                self.assertEqual(case.tick.call_count, 0)
            case = self.scenario(recover, ["failed"], error="Insufficient CREDIT balance")
            with case.stack, self.assertRaises(ValueError) as caught:
                case.invoke()
            self.assertEqual(str(caught.exception), "Insufficient CREDIT balance Account readiness is unverified; displayed Studio credits do not prove this model's funding. The account/provider mismatch cause is unknown.")

    def test_cancellation_before_poll_and_inside_sleep_targets_the_same_batch(self):
        for recover in (False, True):
            for cancel_at, ticks in ((0, 0), (0.25, 1)):
                case = self.scenario(recover, ["running"], cancel_at=cancel_at)
                with case.stack, self.assertRaises(k.GraphRunCancelled) as caught:
                    case.invoke()
                self.assertEqual(str(caught.exception), k.GRAPH_RUN_CANCELLED_MESSAGE)
                case.cancel.assert_called_once_with("batch")
                self.assertEqual(case.tick.call_count, ticks)
                self.assertTrue(all(b - a <= 0.25 for a, b in zip(case.checks, case.checks[1:])))

    def test_recovery_missing_record_and_fresh_missing_refresh_fallback(self):
        case = self.scenario(True, ["completed"], disappear=True)
        with case.stack, self.assertRaisesRegex(ValueError, "Cannot recover KIE job job: job record not found"):
            case.invoke()
        case = self.scenario(False, ["completed"], disappear=True)
        with case.stack:
            self.assertEqual([ref.asset_id for ref in case.invoke()["image"]], ["a", "b"])

    def test_unknown_submission_and_adaptive_intervals(self):
        node = schemas.GraphWorkflowNode(id="n", type="memory")
        metrics = {}
        context = SimpleNamespace(is_cancel_requested=lambda: False, record_node_metric=lambda _node, key, value: metrics.__setitem__(key, value))
        current = {"job_id": "job", "status": "failed"}
        with patch.object(k.store, "get_job", return_value=None), self.assertRaises(ValueError):
            k._finalize_kie_job(node, context, "job", "batch", current)
        self.assertIsNone(metrics["provider_submitted"])
        self.assertEqual(metrics["submission_stage"], "provider_submission_unknown")
        for elapsed, interval in ((0, 0.5), (9.999, 0.5), (10, 1), (44.999, 1), (45, 2), (179.999, 2), (180, 4)):
            self.assertEqual(k._adaptive_graph_kie_poll_interval(elapsed), interval)

    def test_cancelled_final_refresh_raises_cancellation_message(self):
        context = SimpleNamespace(is_cancel_requested=lambda: True)
        with patch.object(k.store, "get_job", return_value={"status": "cancelled"}), self.assertRaises(k.GraphRunCancelled) as caught:
            k._finalize_kie_job(None, context, "job", "batch", {"status": "completed"})
        self.assertEqual(str(caught.exception), k.GRAPH_RUN_CANCELLED_MESSAGE)


if __name__ == "__main__":
    unittest.main()
