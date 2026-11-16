"""Exercise the catalogue mapping without collecting database-backed fixtures."""

from enum import Enum
from types import SimpleNamespace
from unittest import TestCase, main
from unittest.mock import patch

from app.kie_adapter import _studio_image_guidance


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


if __name__ == "__main__":
    main()
