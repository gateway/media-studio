from __future__ import annotations

from typing import Any, Dict, List

from ... import kie_adapter, store
from ...schemas import MediaRefInput, ValidateRequest
from ..preset_policy import preset_model_for_execution, preset_model_options
from ..field_values import dict_field as _dict_field
from ..schemas import GraphOutputRef, GraphWorkflowNode
from .base import GraphExecutionContext, GraphExecutor
from .kie_model import _select_task_mode, submit_and_wait_for_kie_request


def _graph_ref_to_media_input(ref: GraphOutputRef) -> MediaRefInput:
    return MediaRefInput(asset_id=ref.asset_id, reference_id=ref.reference_id)


def _graph_ref_to_media_ref(ref: GraphOutputRef) -> Dict[str, Any]:
    return _graph_ref_to_media_input(ref).model_dump(exclude_none=True)


class PresetRenderExecutor(GraphExecutor):
    node_type = "preset.render"

    def execute(self, node: GraphWorkflowNode, context: GraphExecutionContext) -> Dict[str, List[GraphOutputRef]]:
        preset_id = str(node.fields.get("preset_id") or "").strip()
        if not preset_id:
            raise ValueError("Media Preset requires a preset.")
        preset = store.get_preset(preset_id)
        if not preset:
            raise ValueError("Media Preset does not exist.")

        text_values: Dict[str, str] = {
            key: str(value)
            for key, value in _dict_field(node.fields.get("text_values") or node.fields.get("text_values_json")).items()
            if value is not None and value != ""
        }
        image_slots: Dict[str, List[MediaRefInput]] = {}
        for field in preset.get("input_schema_json") or []:
            key = str(field.get("key") or "").strip()
            if not key:
                continue
            dynamic_value = node.fields.get(f"text__{_slug(key)}")
            if dynamic_value is not None and dynamic_value != "":
                text_values[key] = str(dynamic_value)
        for slot in preset.get("input_slots_json") or []:
            key = str(slot.get("key") or "").strip()
            if not key:
                continue
            selected = [_graph_ref_to_media_input(ref) for ref in context.inputs_for(node, f"slot__{_slug(key)}")]
            if selected:
                image_slots[key] = selected
        image_inputs = [item for refs in image_slots.values() for item in refs]
        model_key = self._selected_model_key(node, preset)
        if not model_key:
            raise ValueError("Media Preset does not define a compatible model.")
        model = next((item for item in kie_adapter.list_models() if str(item.get("key") or "") == model_key), {})
        task_modes = [str(item) for item in ((model or {}).get("task_modes") or ((model or {}).get("raw") or {}).get("task_modes") or [])]
        task_mode = _select_task_mode(
            task_modes,
            output_media_type="image",
            has_images=bool(image_inputs),
            has_videos=False,
            has_audios=False,
            model_key=model_key,
        )
        options = preset_model_options(node.fields, preset, model_key)
        context.record_node_metric(node, "preset_text_field_count", len(text_values))
        context.record_node_metric(node, "preset_image_ref_count", len(image_inputs))
        request = ValidateRequest(
            model_key=model_key,
            task_mode=task_mode,
            prompt="",
            images=image_inputs,
            options=options,
            preset_id=preset_id,
            preset_text_values=text_values,
            preset_image_slots=image_slots,
            output_count=1,
        )
        return submit_and_wait_for_kie_request(node=node, context=context, request=request, model_key=model_key)

    def _selected_model_key(self, node: GraphWorkflowNode, preset: Dict[str, Any]) -> str:
        return preset_model_for_execution(node.fields, preset)


def _slug(value: str) -> str:
    return "".join(character if character.isalnum() else "_" for character in value.lower()).strip("_")
