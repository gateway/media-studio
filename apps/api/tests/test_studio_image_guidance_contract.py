"""Exercise the catalogue mapping without collecting database-backed fixtures."""

from enum import Enum
from types import SimpleNamespace
from unittest import TestCase, main
from unittest.mock import patch

from app.kie_adapter import _studio_image_guidance
from app.schemas import ValidateRequest
from app.service_image_guidance import MASK_EDIT_INSTRUCTIONS, apply_mask_edit_instructions


class StudioImageGuidanceContractTest(TestCase):
    def setUp(self):
        self.mode = SimpleNamespace(value="image_edit")
        self.spec = SimpleNamespace(key="edit-card", task_modes=[self.mode])
        self.roles = Enum("EditRole", {"MASK": "mask", "MARKUP": "markup"})

    def capabilities(self, sdk):
        with patch("app.kie_adapter.get_kie_module", return_value=sdk):
            return _studio_image_guidance(self.spec)

    def test_mask_and_markup_are_independent(self):
        contract = SimpleNamespace(
            MODEL_KEYS={self.spec.key},
            EDIT_ROLE_FIELDS={self.roles.MASK: "mask_url"},
        )
        sdk = SimpleNamespace(_gpt_image_2_6=contract)
        self.assertEqual(self.capabilities(sdk), {"mask": ["gif", "svg"]})
        contract.EDIT_ROLE_FIELDS = {self.roles.MARKUP: "markup"}
        self.assertEqual(self.capabilities(sdk), {"markup": []})

    def test_missing_contract_fails_closed(self):
        self.assertEqual(self.capabilities(SimpleNamespace()), {})

    def test_unsupported_model_and_mode_fail_closed(self):
        sdk = SimpleNamespace(_gpt_image_2_6=SimpleNamespace(
            MODEL_KEYS=set(),
            EDIT_ROLE_FIELDS={self.roles.MASK: "mask_url"},
        ))
        self.assertEqual(self.capabilities(sdk), {})
        sdk._gpt_image_2_6.MODEL_KEYS = {self.spec.key}
        self.spec.task_modes = [SimpleNamespace(value="text_to_image")]
        self.assertEqual(self.capabilities(sdk), {})


class StudioMaskPromptContractTest(TestCase):
    def setUp(self):
        self.request = ValidateRequest(model_key="edit-card")
        self.prompt = "Turn this into a blue dragon."

    def test_applied_mask_and_retained_retry_share_the_same_final_prompt(self):
        applied = self.request.model_validate({
            "model_key": "edit-card",
            "image_guidance": {"source": "asset:asset_example", "revision": "a" * 32},
        })
        self.request._uses_saved_image_inputs = True
        images = [{"path": "original.png"}, {"role": "mask", "path": "selected.png"}]
        expected = f"{self.prompt}\n\n{MASK_EDIT_INSTRUCTIONS}"
        self.assertEqual(apply_mask_edit_instructions(applied, self.prompt, images), expected)
        self.assertEqual(apply_mask_edit_instructions(self.request, self.prompt, images), expected)
        self.assertEqual(apply_mask_edit_instructions(self.request, expected, images), expected)
        self.assertEqual(apply_mask_edit_instructions(self.request, "  ", images), "  ")

    def test_plain_markup_and_manual_mask_have_no_added_instructions(self):
        self.assertEqual(apply_mask_edit_instructions(self.request, self.prompt, [{"role": "mask"}]), self.prompt)
        self.request._uses_saved_image_inputs = True
        self.assertEqual(apply_mask_edit_instructions(self.request, self.prompt, [{"role": "markup"}]), self.prompt)


if __name__ == "__main__":
    main()
