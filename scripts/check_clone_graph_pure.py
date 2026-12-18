#!/usr/bin/env python3
"""Pure Graph pricing and policy regressions with all external I/O prohibited."""
import importlib
import math
import sys
import unittest
from collections import defaultdict
from contextlib import ExitStack
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.dont_write_bytecode = True
importlib.import_module("pure_check_bootstrap").setup_pure_check("Clone Graph")
p = importlib.import_module("app.graph.pricing")
v = importlib.import_module("app.graph.validator")
r = importlib.import_module("app.graph.validator_prompt_recipe")
policy = importlib.import_module("app.graph.preset_policy")
runtime = importlib.import_module("app.graph.runtime")
registry = importlib.import_module("app.graph.registry")
Node = importlib.import_module("app.graph.schemas").GraphWorkflowNode
Definition = importlib.import_module("app.graph.schemas").GraphNodeDefinition
Workflow = importlib.import_module("app.graph.schemas").GraphWorkflow
Port = importlib.import_module("app.graph.schemas").GraphNodePort
Edge = importlib.import_module("app.graph.schemas").GraphWorkflowEdge


def definition(kind="model.kie.memory", **kwargs):
    return Definition(type=kind, title="Memory", category="Memory", **kwargs)


class PresetPolicyContracts(unittest.TestCase):
    def test_validation_retains_invalid_selection_while_execution_falls_back(self):
        cases = (([], "", []), ([" m ", "", "n"], "m", ["m", "n"]), (["n"], " m ", ["m", "n"]), ([], " m ", ["m"]))
        for compatible, default, expected in cases:
            preset = {"model_key": default, "applies_to_models_json": compatible}
            for selection in ("", " m ", "n", "incompatible"):
                node = Node(id="n", type="preset.render", fields={"preset_model_key": selection})
                selected, candidates = v._preset_model_key_for_node(node, preset)
                self.assertEqual(candidates, expected)
                self.assertEqual(selected, selection.strip() or (expected[0] if expected else ""))
                fallback = selected if not expected or selected in expected else expected[0]
                self.assertEqual(p._selected_preset_model_key(node, preset), fallback)
                executor = importlib.import_module("app.graph.executors.preset_ops").PresetRenderExecutor()
                self.assertEqual(executor._selected_model_key(node, preset), fallback)

    def test_option_merging_preserves_zero_false_and_permissive_empty_catalog(self):
        fields = {"unrelated_field": 7, "model_option__known": 0, "model_option__flag": False,
                  "model_option__none": None, "model_option__blank": "", "model_option__": 7, "model_option__unknown": 8}
        prefix = importlib.import_module("app.graph.preset_catalog").MODEL_OPTION_FIELD_PREFIX
        fields = {key.replace("model_option__", prefix): value for key, value in fields.items()}
        for raw, expected in (({}, {"base": 1, "known": 0, "flag": False, "unknown": 8}),
                              ({"options": {"known": {}, "flag": {}}}, {"base": 1, "known": 0, "flag": False}),
                              ({"options": []}, {"base": 1, "known": 0, "flag": False, "unknown": 8})):
            with patch.object(policy.kie_adapter, "list_models", return_value=[{"key": "m", "raw": raw}]):
                self.assertEqual(policy.preset_model_options(fields, {"default_options_json": {"base": 1}}, "m"), expected)
        for malformed in (None, [], "invalid"):
            with patch.object(policy.kie_adapter, "list_models", return_value=[]):
                self.assertEqual(policy.preset_model_options({}, {"default_options_json": malformed}, "m"), {})
        with patch.object(policy.kie_adapter, "list_models", return_value=[]):
            node = Node(id="n", type="preset.render")
            self.assertEqual(policy.preset_model_options({}, {}, "gpt-image-2"), {})
            for key in ("gpt-image-2", "GPT_IMAGE_2", "gpt-image-2-5-flare-image-to-image"):
                self.assertEqual(p._preset_model_options(node, {}, key), {"resolution": "1K"})

    def test_executor_request_uses_shared_options_and_execution_fallback(self):
        executor = importlib.import_module("app.graph.executors.preset_ops")
        prefix = importlib.import_module("app.graph.preset_catalog").MODEL_OPTION_FIELD_PREFIX
        node = Node(id="n", type="preset.render", fields={"preset_id": "p", "preset_model_key": "wrong", prefix + "resolution": "4K", "text__subject": "Mug"})
        preset = {"model_key": "gpt-image-2", "default_options_json": {"quality": "high"}, "input_schema_json": [{"key": "subject"}]}
        model = {"key": "gpt-image-2", "task_modes": ["text_to_image"], "raw": {"options": {"resolution": {}}}}
        context = Mock()
        context.inputs_for.return_value = []
        with patch.object(executor.store, "get_preset", return_value=preset), patch.object(executor.kie_adapter, "list_models", return_value=[model]), patch.object(executor, "submit_and_wait_for_kie_request", return_value={}) as submit:
            executor.PresetRenderExecutor().execute(node, context)
        request = submit.call_args.kwargs["request"].model_dump(exclude_none=True)
        self.assertEqual(request["model_key"], "gpt-image-2")
        self.assertEqual(request["options"], {"quality": "high", "resolution": "4K"})
        self.assertEqual(request["preset_text_values"], {"subject": "Mug"})
        self.assertEqual(request["output_count"], 1)
        self.assertEqual(request["task_mode"], "text_to_image")
        self.assertEqual(request["images"], [])
        self.assertEqual(request["preset_id"], "p")
        node.fields = {"preset_id": "p"}
        with patch.object(executor.store, "get_preset", return_value={"input_schema_json": []}), self.assertRaisesRegex(ValueError, "does not define a compatible model"):
            executor.PresetRenderExecutor().execute(node, context)


class EstimateContracts(unittest.TestCase):
    def test_complete_model_and_preset_envelopes_in_each_execution_mode(self):
        model = definition(source={"model_key": "m", "task_modes": ["text_to_image"], "output_media_type": "image"})
        preset = {"model_key": "m", "applies_to_models_json": [], "default_options_json": {}}
        summary = {"assumptions": ["first", "second"], "has_numeric_estimate": True, "estimated_cost_usd": 0.2}
        warning = p.GraphError(code="memory_warning", message="Memory warning", node_id="n")
        def estimate(_request, _snapshot, _count, _id, warnings):
            warnings.append(warning)
            return summary
        for kind, count in ((model.type, 3), ("preset.render", 1)):
            for mode in ("enabled", "frozen", "bypassed", "muted"):
                node = Node(id="n", type=kind, fields={"preset_id": "p", "output_count": 3}, metadata={"execution": {"mode": mode}})
                workflow = Workflow(nodes=[node])
                caller = p._estimate_media_preset_node if kind == "preset.render" else p._estimate_model_node
                with patch.object(p.store, "get_preset", return_value=preset), patch.object(p.kie_adapter, "list_models", return_value=[{"key": "m", "task_modes": ["text_to_image"]}]), patch.object(p, "_estimate_kie_request", side_effect=estimate):
                    result = caller(workflow, node, model, {}, {})
                self.assertEqual((result.node_id, result.node_type, result.model_key, result.output_count), ("n", kind, "m", count))
                if mode == "enabled":
                    self.assertEqual(result.pricing_summary, summary)
                    self.assertEqual(result.assumptions[:2], ["first", "second"])
                    self.assertEqual(result.warnings, [warning])
                    self.assertEqual(len(result.assumptions), 3 if kind == "preset.render" else 2)
                    self.assertEqual(result.task_mode, "text_to_image")
                else:
                    self.assertEqual(result.pricing_summary, {**p.ZERO_PRICING_SUMMARY, "model_key": "m", "output_count": count})
                    self.assertEqual(result.assumptions, [f"Execution mode {mode} reuses or skips outputs and does not add new KIE spend."])
                    self.assertEqual(result.warnings, [])
                    self.assertIsNone(result.task_mode)

    def test_missing_preset_and_model_errors_keep_identity_and_count(self):
        node = Node(id="n", type="preset.render", fields={"preset_id": "p"})
        for preset, code, status in ((None, "missing_media_preset_pricing", "unknown_media_preset"), ({"model_key": ""}, "missing_media_preset_model", "unknown_media_preset_model")):
            with patch.object(p.store, "get_preset", return_value=preset):
                result = p._estimate_media_preset_node(Workflow(nodes=[node]), node, definition(), {}, {})
            self.assertEqual(result.warnings[0].code, code)
            self.assertEqual(result.output_count, 1)
            self.assertEqual(result.pricing_summary["pricing_status"], status)

    def test_llm_budget_bounds_and_default_errors_in_both_callers(self):
        for default in (None, 0, "300", 1200):
            d = definition("prompt.llm", limits={"max_tokens": {"default": default}})
            for value in (None, 0, -1, "63", "65", 100, 9000, "invalid"):
                node = Node(id="n", type="prompt.llm", fields={"max_tokens": value, "user_prompt": "memory"})
                prompt = p._estimate_prompt_llm_call(Workflow(nodes=[node]), node, d, {})
                generic = p._estimate_generic_external_llm_call(node, d)
                fallback = int(default or 1200)
                try:
                    bounded = int(value)
                except (TypeError, ValueError):
                    bounded = fallback
                bounded = max(64, min(4000, bounded))
                expected = max(64, min(bounded, math.ceil(bounded * p.DEFAULT_PROMPT_LLM_COMPLETION_RATIO)))
                self.assertEqual(prompt["completion_tokens"], expected)
                self.assertEqual(generic["completion_tokens"], expected)
                self.assertEqual(generic["image_count"], 0)
        d = definition("prompt.llm", limits={"max_tokens": {"default": "invalid"}})
        node = Node(id="n", type="prompt.llm", fields={"max_tokens": 100})
        for caller, args in ((p._estimate_prompt_llm_call, (Workflow(), node, d, {})), (p._estimate_generic_external_llm_call, (node, d))):
            with self.assertRaises(ValueError):
                caller(*args)

    def test_unknown_model_estimator_error_and_invalid_output_count(self):
        node = Node(id="n", type="model.kie.unknown", fields={"output_count": "invalid"})
        d = definition(node.type)
        snapshot = {"missing_model_keys": ["unknown"]}
        with patch.object(p.kie_adapter, "estimate_request_cost", side_effect=ValueError("Unknown model")):
            result = p._estimate_model_node(Workflow(nodes=[node]), node, d, {}, snapshot)
        self.assertEqual(result.output_count, 1)
        self.assertEqual(result.model_key, "unknown")
        self.assertEqual([warning.code for warning in result.warnings], ["graph_pricing_estimate_failed", "missing_model_pricing"])

    def test_malformed_llm_inputs_retain_caller_exceptions(self):
        node = Node(id="n", type="prompt.llm", fields={"max_tokens": []})
        d = definition("prompt.llm")
        self.assertEqual(p._estimate_prompt_llm_call(Workflow(), node, d, {})["completion_tokens"], 660)
        with self.assertRaises(TypeError):
            p._estimate_generic_external_llm_call(node, d)
        node.fields = {"max_tokens": 100}
        d.limits = {"max_tokens": "invalid"}
        with self.assertRaises(AttributeError):
            p._estimate_prompt_llm_call(Workflow(), node, d, {})
        with self.assertRaises(AttributeError):
            p._estimate_generic_external_llm_call(node, d)

    def test_prompt_image_accounting_stays_local(self):
        node = Node(id="n", type="prompt.llm", fields={"system_prompt": "system", "user_prompt": "user", "image_instruction": "image", "mode": "mode"})
        source = Node(id="source", type="source")
        edge = Edge(id="e", source="source", source_port="out", target="n", target_port="image")
        defs = {"source": definition("source", ports={"inputs": [], "outputs": [Port(id="out", label="Image", type="image")]})}
        result = p._estimate_prompt_llm_call(Workflow(nodes=[source, node], edges=[edge]), node, definition(), defs)
        self.assertEqual(result["image_count"], 1)
        self.assertEqual(result["prompt_tokens"], p._estimate_prompt_tokens(["system", "user", "image", "mode"]))


class CapabilityAndExecutionContracts(unittest.TestCase):
    def test_default_and_explicit_capability_adapter_differences(self):
        callers = ((v, v._prompt_node_provider_supports_images), (r, r._prompt_recipe_provider_supports_images))
        for module, caller in callers:
            for config, expected in (({}, None), ({"provider_kind": "builtin", "provider_supports_images": True}, None), ({"provider_kind": "openrouter"}, None), ({"provider_kind": "openrouter", "provider_supports_images": False}, False), ({"provider_kind": "openrouter", "provider_supports_images": "yes"}, True)):
                node = Node(id="n", type="prompt.llm", fields={"provider_capabilities_json": "malformed"})
                with patch.object(module, "studio_default_prompt_provider_config", return_value=config):
                    self.assertIs(caller(node), expected)
            for capability, explicit, expected in (({"supports_image_input": False, "supports_images": True}, True, False), ({"supports_image_input": "true", "supports_images": False}, True, False), ([], False, False), ({}, "yes", None)):
                node = Node(id="n", type="prompt.llm", fields={"provider": "openrouter", "provider_capabilities_json": capability, "provider_supports_images": explicit})
                self.assertIs(caller(node), expected)
        for raw, expected in (('{"supports_images": true}', True), ("invalid", None), ('[true]', None)):
            node = Node(id="n", type="prompt.recipe", fields={"provider": "openrouter", "provider_capabilities_json": raw})
            self.assertIs(v._prompt_node_provider_supports_images(node), expected)
            self.assertIsNone(r._prompt_recipe_provider_supports_images(node))

    def test_recipe_validation_errors_and_warnings_stay_intact(self):
        node = Node(id="n", type="prompt.recipe", fields={"provider": "openrouter"})
        context = {"recipe": {}, "external_variables": {}, "image_input": {"enabled": True, "required": True}, "image_mode": "direct_reference"}
        for capability, expected in ((None, "prompt_recipe_image_capability_unknown"), (False, "prompt_recipe_model_not_image_capable"), (True, None)):
            node.fields["provider_supports_images"] = capability
            counts = defaultdict(int, {("n", "image_refs"): 1})
            errors, warnings = [], []
            r.validate_prompt_recipe_runtime(node, prompt_recipe_context=context, incoming_by_target_port=counts, available_incoming_by_target_port=counts, empty_field=lambda x: not x, errors=errors, warnings=warnings)
            self.assertEqual([error.code for error in errors], [expected] if expected else [])
            self.assertEqual(warnings, [])
        errors, warnings = [], []
        r.validate_prompt_recipe_runtime(node, prompt_recipe_context=context, incoming_by_target_port=defaultdict(int), available_incoming_by_target_port=defaultdict(int), empty_field=lambda x: not x, errors=errors, warnings=warnings)
        self.assertIn("missing_prompt_recipe_image_input", [error.code for error in errors])
        self.assertIn("prompt_recipe_images_not_connected", [warning.code for warning in warnings])

    def test_execution_mode_all_three_adapters_have_exact_fallback(self):
        for execution in (None, [], "frozen", {}, {"mode": None}, {"mode": ""}, {"mode": "FROZEN"}, {"mode": " frozen "}, {"mode": 1}, *({"mode": value} for value in ("enabled", "frozen", "bypassed", "muted"))):
            node = Node(id="n", type="memory", metadata={"execution": execution})
            expected = execution.get("mode") if isinstance(execution, dict) else None
            expected = expected if expected in ("enabled", "frozen", "bypassed", "muted") else "enabled"
            for caller in (runtime._node_execution_mode, v._node_execution_mode, p._node_execution_mode):
                self.assertEqual(caller(node), expected)
        self.assertEqual(runtime._node_execution_mode(Node(id="n", type="memory")), "enabled")

    def test_mocked_workflow_applies_disabled_modes_without_executor_or_persistence(self):
        ref = importlib.import_module("app.graph.schemas").GraphOutputRef(kind="value", media_type="text", value="retained")
        outputs = {"out": [ref]}
        for mode, status in (("frozen", "cached"), ("muted", "skipped"), ("bypassed", "bypassed")):
            node = Node(id="n", type="memory", metadata={"execution": {"mode": mode}})
            workflow = Workflow(workflow_id="wf", nodes=[node])
            d = definition("memory", execution={"bypass_mode": {"input": "in", "output": "out"}})
            compiled = SimpleNamespace(execution_order=["n"], nodes={"n": SimpleNamespace(depends_on=[])}, node_definitions={"memory": d})
            fake_store = Mock()
            fake_store.get_graph_run.return_value = {"status": "queued", "workflow_id": "wf", "workflow_json": workflow.model_dump()}
            app_runtime = runtime.GraphRuntime()
            app_runtime.executors = {"memory": Mock()}
            with ExitStack() as stack:
                stack.enter_context(patch.object(runtime, "store", fake_store))
                stack.enter_context(patch.object(runtime, "materialize_workflow_defaults", side_effect=lambda value: value))
                stack.enter_context(patch.object(app_runtime, "_compile_run_for_start", return_value=compiled))
                stack.enter_context(patch.object(app_runtime, "_finalize_failed_run", side_effect=AssertionError("unexpected failed workflow")))
                stack.enter_context(patch.object(runtime.GraphExecutionContext, "is_cancel_requested", return_value=False))
                stack.enter_context(patch.object(runtime.GraphExecutionContext, "inputs_for", return_value=[ref]))
                stack.enter_context(patch.object(runtime, "cached_output_for_node", return_value={"run_id": "cached", "output_snapshot_json": runtime._output_payload(outputs)}))
                stack.enter_context(patch.object(runtime, "cached_artifacts_available", return_value=True))
                stack.enter_context(patch.object(runtime, "cached_output_media_available", return_value=True))
                stack.enter_context(patch.object(runtime, "_usable_cached_output_for_node", return_value=(outputs, "cached")))
                stack.enter_context(patch.object(runtime, "emit"))
                app_runtime._execute_run("memory", resume=False)
            app_runtime.executors["memory"].execute.assert_not_called()
            update = fake_store.update_graph_run_node.call_args.args[2]
            self.assertEqual(update["status"], status)
            self.assertEqual(update["output_snapshot_json"], runtime._output_payload(outputs))
            final = fake_store.update_graph_run.call_args.args[1]
            self.assertEqual(final["status"], "completed")

    def test_shared_executor_dict_coercion_preserves_strict_parsing(self):
        prompt = importlib.import_module("app.graph.executors.prompt_ops")
        preset = importlib.import_module("app.graph.executors.preset_ops")
        for caller in (prompt._dict_value, preset._dict_field):
            record = {"value": 1}
            self.assertIs(caller(record), record)
            for value, expected in ((None, {}), ([], {}), ("  ", {}), ('{"value": 2}', {"value": 2}), ('[1]', {}), ('null', {})):
                self.assertEqual(caller(value), expected)
            with self.assertRaises(ValueError):
                caller("invalid JSON")

    def test_shared_recipe_variable_selection_keeps_order_identity_and_enabled_coercion(self):
        refs = importlib.import_module("app.graph.prompt_recipe_refs")
        values = [{"key": " a ", "required": True}, {"key": "", "enabled": True}, {"key": "off", "enabled": False}, {"key": "b", "enabled": "false"}]
        selected = list(refs.enabled_prompt_recipe_variables({"input_variables_json": values}))
        self.assertEqual([key for key, _value in selected], ["a", "b"])
        self.assertIs(selected[0][1], values[0])
        self.assertIs(selected[1][1], values[3])
        self.assertEqual(list(refs.enabled_prompt_recipe_variables({})), [])

    def test_media_projection_retains_order_nulls_zeroes_and_empty_arrays(self):
        ports = [Port(id=kind + str(i), label="", type=kind, min=0, max=None, description="") for i, kind in enumerate(("image", "text", "audio", "image", "video"))]
        result = registry._media_port_contract(ports)
        self.assertEqual(list(result), ["images", "videos", "audios"])
        self.assertEqual([item["id"] for item in result["images"]], ["image0", "image3"])
        self.assertEqual(result["images"][0], {"id": "image0", "label": "", "required": False, "min": 0, "max": None, "description": ""})
        self.assertEqual(registry._media_port_contract([]), {"images": [], "videos": [], "audios": []})


if __name__ == "__main__":
    unittest.main()
