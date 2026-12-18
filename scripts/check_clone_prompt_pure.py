#!/usr/bin/env python3
"""No-I/O prompt executor tests for shared value, dispatch and metadata policies."""
import importlib
import sys
import unittest
from contextlib import ExitStack
from unittest.mock import Mock, patch

sys.dont_write_bytecode = True
importlib.import_module("pure_check_bootstrap").setup_pure_check("Clone prompt")
p = importlib.import_module("app.graph.executors.prompt_ops")
Node = importlib.import_module("app.graph.schemas").GraphWorkflowNode
Ref = importlib.import_module("app.graph.schemas").GraphOutputRef


class PromptSharedContracts(unittest.TestCase):
    def test_custom_field_precedence_preserves_zero_false_and_untyped_values(self):
        for typed, external, expected in ((0, 2, 0), (False, True, False), ([], 2, []), (None, "external", "external"), ("", 0, 0), (None, "", "default"), ("", None, "default")):
            self.assertEqual(p._recipe_field_value({"key": typed}, {"key": external}, {"default_value": "default"}, "key"), expected)

    def test_chat_dispatch_preserves_native_defaults_and_response_option_presence(self):
        messages = [{"role": "user", "content": "Prompt"}]
        for kind in ("codex_local", "openrouter"):
            provider = {"provider_kind": kind, "provider_model_id": "model", "provider_api_key": None, "provider_base_url": "https://example.invalid"}
            for extra in ({}, {"response_format": None}, {"response_format": {"type": "json_object"}}):
                with patch.object(p.enhancement_provider, "run_codex_local_chat", return_value={"generated_text": "Native"}) as native, patch.object(p.enhancement_provider, "run_openai_compatible_chat", return_value={"generated_text": "Compatible"}) as compatible:
                    result = p._run_provider_chat(provider, messages=messages, temperature=None, max_tokens=None, error_context="memory", **extra)
                expected = {"model_id": "model", "messages": messages, "error_context": "memory", **extra}
                if kind == "codex_local":
                    native.assert_called_once_with(**expected)
                    compatible.assert_not_called()
                    self.assertEqual(result["generated_text"], "Native")
                else:
                    compatible.assert_called_once_with(**expected, provider_kind=kind, base_url="https://example.invalid", api_key="", temperature=None, max_tokens=None)
                    native.assert_not_called()
                    self.assertEqual(result["generated_text"], "Compatible")

    def test_metadata_keeps_provider_fallbacks_warning_identity_and_default_mode(self):
        provider = {"provider_kind": "openrouter", "provider_model_id": "model"}
        warnings = ["one"]
        result = p._prompt_provider_metadata(provider, {"warnings": warnings}, has_image=True, temperature=None, max_tokens=None)
        self.assertEqual(result, {"provider_kind": "openrouter", "provider_model_id": "model", "has_image": True, "temperature": None, "max_tokens": None, "runtime_defaults": "provider", "warnings": ["one"]})
        self.assertIs(result["warnings"], warnings)
        self.assertEqual(p._prompt_provider_metadata(provider, {"warnings": "bad"}, has_image=False, temperature=0, max_tokens=64)["runtime_defaults"], "overridden")
        self.assertEqual(p._prompt_provider_metadata(provider, {}, has_image=False, temperature=0, max_tokens=64)["warnings"], [])

    def test_actual_prompt_and_analyzer_callers_keep_outputs_and_metrics(self):
        provider = {"provider_kind": "openrouter", "provider_model_id": "model", "provider_api_key": None, "provider_base_url": "https://example.invalid"}
        output = {"generated_text": "  Output  ", "warnings": ["one"]}
        for executor, kind, output_port in ((p.PromptLlmExecutor(), "prompt.llm", "metadata"), (p.PromptImageAnalyzerExecutor(), "prompt.image_analyzer", "result")):
            node = Node(id="n", type=kind, fields={"system_prompt": "System", "user_prompt": "User"})
            context = Mock()
            context.inputs_for.side_effect = lambda _node, port, kind=kind: [Ref(kind="asset", media_type="image", asset_id="image")] if kind == "prompt.image_analyzer" and port == "image" else []
            with ExitStack() as stack:
                stack.enter_context(patch.object(p, "_provider_config", return_value=provider))
                stack.enter_context(patch.object(p, "graph_ref_path", return_value="/memory/image.png"))
                stack.enter_context(patch.object(p, "_image_analyzer_messages", return_value=[]))
                stack.enter_context(patch.object(p, "_record_llm_usage_metric"))
                stack.enter_context(patch.object(p.enhancement_provider, "run_openai_compatible_chat", return_value=output))
                stack.enter_context(patch.object(p.enhancement_provider, "run_openai_compatible_prompt_node", return_value=output))
                outputs = executor.execute(node, context)
            self.assertEqual(outputs["text"][0].value, "Output")
            metadata = outputs[output_port][0].value
            self.assertEqual(metadata["provider_kind"], "openrouter")
            self.assertEqual(metadata["runtime_defaults"], "provider")
            self.assertEqual(metadata["warnings"], ["one"])
            self.assertEqual([call.args[1] for call in context.record_node_metric.call_args_list], ["provider_kind", "provider_model_id", "has_image"])


if __name__ == "__main__":
    unittest.main()
