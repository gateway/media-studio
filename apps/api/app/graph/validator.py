from __future__ import annotations

from collections import defaultdict, deque
import json
from typing import Any, Dict, List, Set

from .execution_policy import node_execution_mode as _node_execution_mode
from .. import store
from ..seedance import end_frame_needs_start, is_frame_reference_video_model
from .execution_cache import cached_artifacts_available, cached_output_for_node, cached_output_media_available
from .normalization import materialize_workflow_defaults
from .layer_validation import validate_layer_settings
from .segment_validation import validate_segment_settings
from .prompt_image_policy import prompt_provider_supports_images
from .prompt_provider_defaults import studio_default_prompt_provider_config
from .registry import registry
from .prompt_recipe_catalog import title_from_key
from .preset_policy import preset_model_for_validation
from .schemas import GraphError, GraphValidationResult, GraphWorkflow, GraphWorkflowNode
from .validator_prompt_recipe import (
    validate_prompt_recipe_node_setup,
    validate_prompt_recipe_runtime,
)

PRESET_TEST_TEMPLATE_IDS = {"preset_style_t2i_sandbox_v1", "preset_style_i2i_sandbox_v1"}


def _field_value(fields: Dict[str, Any], definition: object, field_id: str) -> Any:
    if field_id in fields and fields[field_id] not in (None, ""):
        return fields[field_id]
    for field in getattr(definition, "fields", []) or []:
        if getattr(field, "id", None) == field_id:
            return getattr(field, "default", None)
    return None


def _values_equal(left: Any, right: Any) -> bool:
    return str(left if left is not None else "") == str(right if right is not None else "")


def visible_condition_passes(condition: Any, fields: Dict[str, Any], definition: object) -> bool:
    if not isinstance(condition, dict) or not condition.get("field"):
        return True
    current = _field_value(fields, definition, str(condition.get("field") or ""))
    if "equals" in condition:
        return _values_equal(current, condition.get("equals"))
    if "not_equals" in condition:
        return not _values_equal(current, condition.get("not_equals"))
    if isinstance(condition.get("in"), list):
        return any(_values_equal(current, item) for item in condition.get("in") or [])
    if isinstance(condition.get("not_in"), list):
        return not any(_values_equal(current, item) for item in condition.get("not_in") or [])
    return True


def _visible_ports(definition, direction: str, fields: Dict[str, Any]) -> List[object]:
    return [
        port
        for port in definition.ports.get(direction, [])
        if visible_condition_passes(getattr(port, "visible_if", None), fields, definition)
    ]


def _port_map(definition, direction: str, fields: Dict[str, Any] | None = None) -> Dict[str, object]:
    ports = _visible_ports(definition, direction, fields or {})
    return {port.id: port for port in ports}


def _port_accepts(source_type: str, target_port: object) -> bool:
    target_type = getattr(target_port, "type", "")
    if source_type == "any" or target_type == "any":
        return True
    accepted = getattr(target_port, "accepts", None) or [target_type]
    return source_type in accepted or "any" in accepted


def connection_errors(edge, source, target, source_def, target_def, incoming_count):
    """Pure connection contract, also used before applying disabled-node edits."""
    if source is None or target is None:
        return [GraphError(code="missing_edge_node", message="Edge references a missing node.", edge_id=edge.id)]
    if source_def is None or target_def is None:
        return [GraphError(code="unknown_node_type", message="Connection has an unknown node type.", edge_id=edge.id)]
    output = _port_map(source_def, "outputs", source.fields).get(edge.source_port)
    input_port = _port_map(target_def, "inputs", target.fields).get(edge.target_port)
    if not output:
        return [GraphError(code="missing_source_port", message=f"Unknown source port: {edge.source_port}", edge_id=edge.id, port_id=edge.source_port)]
    if not input_port:
        return [GraphError(code="missing_target_port", message=f"Unknown target port: {edge.target_port}", edge_id=edge.id, port_id=edge.target_port)]
    errors = []
    if not _port_accepts(output.type, input_port):
        errors.append(GraphError(code="incompatible_edge", message=f"Cannot connect {output.type} to {input_port.type}.", edge_id=edge.id))
    maximum = input_port.max if input_port.array else 1
    if maximum is not None and incoming_count > maximum:
        errors.append(GraphError(code="input_cardinality_exceeded", message="Too many edges connected to input.", edge_id=edge.id, port_id=edge.target_port))
    return errors


def validate_model_field_values(definition, fields):
    """Reject incompatible retained/explicit values during model replacement."""
    for field in definition.fields:
        value = fields.get(field.id)
        if value is None or value == "":
            continue  # Required connected inputs are validated with the complete graph.
        options = [option.get("value") if isinstance(option, dict) else option for option in field.options]
        if options and not any(_values_equal(value, option) for option in options):
            raise ValueError(f"Choose a supported value for {field.label}: {options}.")
        if field.type == "boolean" and not isinstance(value, bool):
            raise ValueError(f"{field.label} requires a boolean value.")
        if field.type in {"text", "textarea", "select"} and not isinstance(value, (str, int, float)):
            raise ValueError(f"{field.label} requires a scalar value.")
        if field.type in {"number", "integer", "float"}:
            try:
                numeric = float(value)
            except (TypeError, ValueError):
                raise ValueError(f"{field.label} requires a number.") from None
            import math
            if isinstance(value, bool) or not math.isfinite(numeric) or (field.type == "integer" and not numeric.is_integer()) or (field.min is not None and numeric < field.min) or (field.max is not None and numeric > field.max):
                raise ValueError(f"{field.label} is outside the supported range.")


def _empty_field(value: Any) -> bool:
    return value is None or value == "" or value == [] or value == {}


def _dict_field(value: Any) -> Dict[str, Any]:
    if isinstance(value, dict):
        return value
    if isinstance(value, str) and value.strip():
        try:
            parsed = json.loads(value)
        except json.JSONDecodeError:
            return {}
        return parsed if isinstance(parsed, dict) else {}
    return {}


def _slug(value: str) -> str:
    return "".join(character if character.isalnum() else "_" for character in value.lower()).strip("_")


def _assistant_prompt_hash(prompt: str) -> str:
    import hashlib

    return hashlib.sha256(repr(prompt or "").encode("utf-8")).hexdigest()[:12]


def _node_title(node: GraphWorkflowNode) -> str:
    metadata = node.metadata if isinstance(node.metadata, dict) else {}
    ui = metadata.get("ui") if isinstance(metadata.get("ui"), dict) else {}
    return str(ui.get("customTitle") or "")


def _draft_preset_prompt_text(workflow: GraphWorkflow) -> str:
    for node in workflow.nodes:
        if node.type == "prompt.text" and _node_title(node).lower() == "draft preset prompt":
            return str(node.fields.get("text") or "").strip()
    return ""


def _validate_assistant_prompt_quality_gate(workflow: GraphWorkflow, errors: List[GraphError]) -> None:
    metadata = workflow.metadata if isinstance(workflow.metadata, dict) else {}
    assistant_plan = metadata.get("assistant_plan") if isinstance(metadata.get("assistant_plan"), dict) else {}
    if str(assistant_plan.get("template_id") or "") not in PRESET_TEST_TEMPLATE_IDS:
        return
    if not assistant_plan.get("prompt_quality_gate_required"):
        return
    if assistant_plan.get("prompt_quality_passed") is not True:
        errors.append(
            GraphError(
                code="preset_prompt_quality_failed",
                message="Preset test workflow prompt has not passed the Media Assistant prompt quality gate.",
            )
        )
        return
    prompt_text = _draft_preset_prompt_text(workflow)
    expected_hash = str(assistant_plan.get("prompt_quality_prompt_hash") or "")
    if not prompt_text or not expected_hash or _assistant_prompt_hash(prompt_text) != expected_hash:
        errors.append(
            GraphError(
                code="preset_prompt_quality_stale",
                message="Draft preset prompt changed after Media Assistant quality validation. Ask the assistant to review the updated prompt before running.",
            )
        )


def _preset_id_for_node(node: GraphWorkflowNode, definition) -> str:
    preset_id = str(node.fields.get("preset_id") or "").strip()
    if preset_id:
        return preset_id
    return ""


def _preset_model_key_for_node(node: GraphWorkflowNode, preset: Dict[str, Any]) -> tuple[str, List[str]]:
    return preset_model_for_validation(node.fields, preset)


def _preset_slot_required_for_port(node: GraphWorkflowNode, port_id: str) -> bool | None:
    if node.type != "preset.render" or not port_id.startswith("slot__"):
        return None
    preset_id = _preset_id_for_node(node, None)
    if not preset_id:
        return None
    preset = store.get_preset(preset_id)
    if not preset:
        return None
    for slot in preset.get("input_slots_json") or []:
        key = str(slot.get("key") or "").strip()
        if key and f"slot__{_slug(key)}" == port_id:
            return bool(slot.get("required"))
    return None



def _prompt_node_provider_supports_images(node: GraphWorkflowNode) -> bool | None:
    capabilities = {}
    if str(node.fields.get("provider") or "studio_default").strip() != "studio_default":
        capabilities = _dict_field(node.fields.get("provider_capabilities_json"))
    return prompt_provider_supports_images(node.fields, capabilities, default_config=studio_default_prompt_provider_config)


def _validate_seedance_input_mode(
    node: GraphWorkflowNode,
    definition,
    *,
    available_incoming_by_target_port: Dict[tuple[str, str], int],
    errors: List[GraphError],
) -> None:
    source = definition.source if isinstance(definition.source, dict) else {}
    if source.get("kind") != "kie_model" or not is_frame_reference_video_model(source.get("model_key")):
        return

    start_count = available_incoming_by_target_port[(node.id, "start_frame")]
    end_count = available_incoming_by_target_port[(node.id, "end_frame")]
    reference_counts = {
        "reference_images": available_incoming_by_target_port[(node.id, "reference_images")]
        + available_incoming_by_target_port[(node.id, "image_refs")],
        "reference_videos": available_incoming_by_target_port[(node.id, "reference_videos")]
        + available_incoming_by_target_port[(node.id, "video_refs")],
        "reference_audios": available_incoming_by_target_port[(node.id, "reference_audios")]
        + available_incoming_by_target_port[(node.id, "audio_refs")],
    }
    has_frame_mode = start_count > 0 or end_count > 0
    has_reference_mode = any(count > 0 for count in reference_counts.values())

    if end_frame_needs_start(source.get("model_key"), start_count, end_count):
        errors.append(
            GraphError(
                code="seedance_last_frame_requires_start_frame",
                message="Seedance needs a Start Frame when an End Frame is connected.",
                node_id=node.id,
                port_id="end_frame",
            )
        )
    if has_frame_mode and has_reference_mode:
        errors.append(
            GraphError(
                code="seedance_input_modes_are_mutually_exclusive",
                message="Seedance can use Start/End Frames or multimodal references, but not both in the same run.",
                node_id=node.id,
                port_id="start_frame" if start_count > 0 else "end_frame",
            )
        )


def _validate_nb3_mask_input_mode(node, definition, incoming, errors) -> None:
    if definition.source.get("model_key") != "nano-banana-3" or not incoming[(node.id, "mask")]:
        return
    from ..nb3_masks import mask_input_error
    image_count = sum(incoming[(node.id, port)] for port in ("image_refs", "start_frame", "end_frame"))
    has_video = bool(incoming[(node.id, "video_refs")] or node.fields.get("reference_video_url"))
    message = mask_input_error(image_count, has_video, node.fields)
    if message:
        errors.append(GraphError(code="invalid_edit_selection", message=message, node_id=node.id, port_id="mask"))


def _validate_cached_output(
    workflow_id: str, node: GraphWorkflowNode, execution_mode: str, errors: List[GraphError],
) -> Dict[str, Any] | None:
    """Muted nodes discard unusable cache; frozen nodes retain it and report why."""
    cached = cached_output_for_node(workflow_id, node) if workflow_id else None
    if not cached:
        return cached
    cached_run_id = str(cached.get("run_id") or "")
    if not cached_artifacts_available(node, cached_run_id):
        code = "frozen_artifact_missing"
        message = "Frozen node references cached artifacts that no longer exist."
    elif not cached_output_media_available(cached.get("output_snapshot_json") or {}):
        code = "frozen_media_missing"
        message = "Frozen node references cached media that no longer exists."
    else:
        return cached
    if execution_mode == "muted":
        return None
    errors.append(GraphError(code=code, message=message, node_id=node.id))
    return cached


def validate_workflow(workflow: GraphWorkflow) -> GraphValidationResult:
    workflow = materialize_workflow_defaults(workflow)
    definitions = registry.definitions_by_type()
    errors: List[GraphError] = []
    warnings: List[GraphError] = []
    _validate_assistant_prompt_quality_gate(workflow, errors)
    from .result_binding import validate_result_binding
    for source_node in workflow.nodes:
        try:
            validate_result_binding(source_node)
        except (ValueError, OSError) as error:
            errors.append(GraphError(code='source_result_changed', message=str(error), node_id=source_node.id))
    workflow_id = workflow.workflow_id or str(workflow.metadata.get("workflow_id") or "")
    frozen_cache_by_node_id: Dict[str, Dict[str, Any] | None] = {}
    muted_cache_by_node_id: Dict[str, Dict[str, Any] | None] = {}
    prompt_recipe_context_by_node_id: Dict[str, Dict[str, Any]] = {}

    node_ids: Set[str] = set()
    nodes_by_id: Dict[str, GraphWorkflowNode] = {}
    for node in workflow.nodes:
        if node.id in node_ids:
            errors.append(GraphError(code="duplicate_node_id", message=f"Duplicate node id: {node.id}", node_id=node.id))
            continue
        node_ids.add(node.id)
        nodes_by_id[node.id] = node
        definition = definitions.get(node.type)
        if not definition:
            errors.append(GraphError(code="missing_node_type", message=f"Unknown node type: {node.type}", node_id=node.id))
            continue
        execution_mode = _node_execution_mode(node)
        if execution_mode in {"muted", "frozen"}:
            cached = _validate_cached_output(workflow_id, node, execution_mode, errors)
            if execution_mode == "muted":
                muted_cache_by_node_id[node.id] = cached
            else:
                frozen_cache_by_node_id[node.id] = cached
        if execution_mode == "bypassed" and not isinstance(definition.execution.get("bypass_mode"), dict):
            errors.append(
                GraphError(
                    code="unsupported_bypass",
                    message="This node type does not support bypass.",
                    node_id=node.id,
                )
            )
        if execution_mode in {"muted", "bypassed", "frozen"}:
            continue
        validate_layer_settings(node, definition, errors)
        for field in definition.fields:
            if field.required and _empty_field(node.fields.get(field.id)):
                errors.append(
                    GraphError(code="missing_required_field", message=f"Missing required field: {field.label}", node_id=node.id, field_id=field.id)
                )
        if node.fields.get("asset_id") and not store.get_asset(str(node.fields["asset_id"])):
            errors.append(GraphError(code="missing_asset", message="Referenced asset does not exist.", node_id=node.id, field_id="asset_id"))
        if node.fields.get("reference_id") and not store.get_reference_media(str(node.fields["reference_id"])):
            errors.append(GraphError(code="missing_reference_media", message="Referenced reference media does not exist.", node_id=node.id, field_id="reference_id"))
        preset_id = _preset_id_for_node(node, definition)
        if node.type == "preset.render" and preset_id:
            preset = store.get_preset(preset_id)
            if not preset:
                errors.append(GraphError(code="missing_preset", message="Referenced preset does not exist.", node_id=node.id, field_id="preset_id"))
            else:
                text_values = _dict_field(node.fields.get("text_values") or node.fields.get("text_values_json"))
                for field in preset.get("input_schema_json") or []:
                    key = str(field.get("key") or "").strip()
                    dynamic_value = node.fields.get(f"text__{_slug(key)}")
                    if key and dynamic_value is not None and dynamic_value != "":
                        text_values[key] = dynamic_value
                for field in preset.get("input_schema_json") or []:
                    key = str(field.get("key") or "").strip()
                    if field.get("required") and not str(text_values.get(key) or field.get("default_value") or "").strip():
                        errors.append(
                            GraphError(
                                code="missing_preset_text",
                                message=f"Enter {field.get('label') or title_from_key(key)} for {_node_title(node) or preset.get('label') or 'this preset'} before running.",
                                node_id=node.id,
                                field_id=f"text__{_slug(key)}",
                            )
                        )
                model_key, compatible_models = _preset_model_key_for_node(node, preset)
                if not model_key:
                    errors.append(GraphError(code="missing_preset_model", message="Media Preset has no compatible model.", node_id=node.id, field_id="preset_model_key"))
                elif compatible_models and model_key not in compatible_models:
                    errors.append(
                        GraphError(
                            code="preset_model_not_compatible",
                            message="Selected model is not compatible with this Media Preset.",
                            node_id=node.id,
                            field_id="preset_model_key",
                        )
                    )
        if node.type == "prompt.recipe":
            prompt_recipe_context = validate_prompt_recipe_node_setup(node, definition, errors=errors)
            if prompt_recipe_context:
                prompt_recipe_context_by_node_id[node.id] = prompt_recipe_context

    edge_ids: Set[str] = set()
    incoming_by_target_port: Dict[tuple[str, str], int] = defaultdict(int)
    available_incoming_by_target_port: Dict[tuple[str, str], int] = defaultdict(int)
    outgoing: Dict[str, List[str]] = defaultdict(list)
    outgoing_by_source_port: Dict[tuple[str, str], int] = defaultdict(int)
    indegree: Dict[str, int] = {node.id: 0 for node in workflow.nodes}
    for edge in workflow.edges:
        if edge.id in edge_ids:
            errors.append(GraphError(code="duplicate_edge_id", message=f"Duplicate edge id: {edge.id}", edge_id=edge.id))
            continue
        edge_ids.add(edge.id)
        source = nodes_by_id.get(edge.source)
        target = nodes_by_id.get(edge.target)
        source_def = definitions.get(source.type) if source else None
        target_def = definitions.get(target.type) if target else None
        errors.extend(connection_errors(edge, source, target, source_def, target_def,
                                        incoming_by_target_port[(edge.target, edge.target_port)] + 1))
        if not source or not target or not source_def or not target_def:
            continue
        source_port = _port_map(source_def, "outputs", source.fields).get(edge.source_port)
        target_port = _port_map(target_def, "inputs", target.fields).get(edge.target_port)
        if not source_port or not target_port:
            continue
        source_mode = _node_execution_mode(source)
        target_mode = _node_execution_mode(target)
        source_has_muted_cache = source_mode == "muted" and bool(muted_cache_by_node_id.get(source.id))
        if source_mode == "muted" and not source_has_muted_cache and target_mode in {"enabled", "bypassed"}:
            if getattr(target_port, "required", False):
                errors.append(
                    GraphError(
                        code="muted_required_dependency",
                        message="Required input depends on a muted node with no cached output.",
                        node_id=target.id,
                        edge_id=edge.id,
                        port_id=edge.target_port,
                    )
                )
            else:
                warnings.append(
                    GraphError(
                        code="muted_optional_dependency",
                        message="Optional input depends on a muted node with no cached output and will receive no data.",
                        node_id=target.id,
                        edge_id=edge.id,
                        port_id=edge.target_port,
                    )
                )
        source_has_available_output = (source_mode != "muted" or source_has_muted_cache) and not (
            source_mode == "frozen" and not frozen_cache_by_node_id.get(source.id)
        )
        if source_mode == "frozen" and not frozen_cache_by_node_id.get(source.id) and target_mode in {"enabled", "bypassed"}:
            if getattr(target_port, "required", False):
                errors.append(
                    GraphError(
                        code="frozen_dependency_missing",
                        message="Required input depends on a frozen node with no cached output.",
                        node_id=target.id,
                        edge_id=edge.id,
                        port_id=edge.target_port,
                    )
                )
            else:
                warnings.append(
                    GraphError(
                        code="frozen_optional_dependency_missing",
                        message="Optional input depends on a frozen node with no cached output and will receive no data.",
                        node_id=target.id,
                        edge_id=edge.id,
                        port_id=edge.target_port,
                    )
                )
        if source.type in {"media.load_image", "media.load_video", "media.load_audio"} and not source.fields.get("asset_id") and not source.fields.get("reference_id"):
            target_requires_media = _preset_slot_required_for_port(target, edge.target_port)
            if target_requires_media is None:
                target_requires_media = bool(source.fields.get("required_media") or getattr(target_port, "required", False))
            if target_requires_media:
                errors.append(
                    GraphError(
                        code="missing_media_reference",
                        message="Load media needs an asset or reference media for this required input.",
                        node_id=source.id,
                        edge_id=edge.id,
                    )
                )
            else:
                warnings.append(
                    GraphError(
                        code="empty_optional_media_input",
                        message="Empty Load Image is connected to an optional input and will be skipped.",
                        node_id=source.id,
                        edge_id=edge.id,
                    )
                )
        key = (edge.target, edge.target_port)
        incoming_by_target_port[key] += 1
        if source_has_available_output:
            available_incoming_by_target_port[key] += 1
        outgoing[edge.source].append(edge.target)
        outgoing_by_source_port[(edge.source, edge.source_port)] += 1
        indegree[edge.target] = indegree.get(edge.target, 0) + 1

    for node in workflow.nodes:
        definition = definitions.get(node.type)
        if not definition:
            continue
        execution_mode = _node_execution_mode(node)
        if execution_mode == "muted":
            continue
        if execution_mode == "bypassed":
            bypass_mode = definition.execution.get("bypass_mode") if isinstance(definition.execution.get("bypass_mode"), dict) else {}
            input_port = str(bypass_mode.get("input") or "")
            if not input_port or available_incoming_by_target_port[(node.id, input_port)] < 1:
                errors.append(
                    GraphError(
                        code="missing_bypass_input",
                        message="Bypassed node needs a compatible input to pass through.",
                        node_id=node.id,
                        port_id=input_port or None,
                    )
                )
            continue
        if execution_mode == "frozen":
            continue
        for port in _visible_ports(definition, "inputs", node.fields):
            if port.required and available_incoming_by_target_port[(node.id, port.id)] < max(1, port.min):
                errors.append(GraphError(code="missing_required_input", message=f"Missing required input: {port.label}", node_id=node.id, port_id=port.id))
        if node.type == "prompt.llm" and available_incoming_by_target_port[(node.id, "image")] > 0:
            supports_images = _prompt_node_provider_supports_images(node)
            image_field_id = "model_id" if str(node.fields.get("provider") or "studio_default").strip() != "studio_default" else "provider"
            if supports_images is None:
                errors.append(
                    GraphError(
                        code="prompt_llm_image_capability_unknown",
                        message="Refresh and reselect the LLM model before using image input.",
                        node_id=node.id,
                        field_id=image_field_id,
                    )
                )
            elif not supports_images:
                errors.append(
                    GraphError(
                        code="prompt_llm_model_not_image_capable",
                        message="The selected LLM Prompt model is not marked as image-capable.",
                        node_id=node.id,
                        field_id=image_field_id,
                    )
                )
        if definition.source.get("kind") == "kie_model":
            _validate_seedance_input_mode(
                node,
                definition,
                available_incoming_by_target_port=available_incoming_by_target_port,
                errors=errors,
            )
            _validate_nb3_mask_input_mode(node, definition, available_incoming_by_target_port, errors)
            validate_segment_settings(node, definition, available_incoming_by_target_port, errors)
            media_output_ports = [port for port in _visible_ports(definition, "outputs", node.fields) if getattr(port, "type", "") in {"image", "video", "audio"}]
            if media_output_ports and not any(outgoing_by_source_port[(node.id, port.id)] > 0 for port in media_output_ports):
                labels = ", ".join(getattr(port, "label", port.id) for port in media_output_ports)
                errors.append(
                    GraphError(
                        code="model_output_unconnected",
                        message=f"Connect the model output before running. Unused output: {labels}.",
                        node_id=node.id,
                        port_id=media_output_ports[0].id,
                    )
                )
        preset_id = _preset_id_for_node(node, definition)
        if node.type == "preset.render" and preset_id:
            preset = store.get_preset(preset_id)
            if preset:
                for slot in preset.get("input_slots_json") or []:
                    key = str(slot.get("key") or "").strip()
                    port_id = f"slot__{_slug(key)}"
                    connected_count = incoming_by_target_port[(node.id, port_id)]
                    available_count = available_incoming_by_target_port[(node.id, port_id)]
                    if slot.get("required") and available_count <= 0:
                        errors.append(
                            GraphError(
                                code="missing_preset_image_slot",
                                message=f"Choose media for {slot.get('label') or title_from_key(key)} in {_node_title(node) or preset.get('label') or 'this preset'} before running.",
                                node_id=node.id,
                                port_id=port_id,
                            )
                        )
                    max_files = int(slot.get("max_files") or 1)
                    if max_files > 0 and connected_count > max_files:
                        errors.append(
                            GraphError(
                                code="preset_image_slot_max_exceeded",
                                message=f"Too many images connected to preset image slot: {key}",
                                node_id=node.id,
                                port_id=port_id,
                            )
                        )
        if node.type == "prompt.recipe":
            prompt_recipe_context = prompt_recipe_context_by_node_id.get(node.id)
            if prompt_recipe_context:
                validate_prompt_recipe_runtime(
                    node,
                    prompt_recipe_context=prompt_recipe_context,
                    incoming_by_target_port=incoming_by_target_port,
                    available_incoming_by_target_port=available_incoming_by_target_port,
                    empty_field=_empty_field,
                    errors=errors,
                    warnings=warnings,
                )

    visited_count = 0
    queue = deque([node_id for node_id, count in indegree.items() if count == 0])
    while queue:
        node_id = queue.popleft()
        visited_count += 1
        for target_id in outgoing[node_id]:
            indegree[target_id] -= 1
            if indegree[target_id] == 0:
                queue.append(target_id)
    if workflow.nodes and visited_count != len(workflow.nodes):
        errors.append(GraphError(code="cycle_detected", message="Workflow contains a cycle."))

    connected_node_ids = {edge.source for edge in workflow.edges} | {edge.target for edge in workflow.edges}
    for node in workflow.nodes:
        if node.type == "utility.note":
            continue
        if len(workflow.nodes) > 1 and node.id not in connected_node_ids:
            warnings.append(GraphError(code="disconnected_node", message="Node is disconnected.", node_id=node.id))

    return GraphValidationResult(valid=not errors, errors=errors, warnings=warnings)
