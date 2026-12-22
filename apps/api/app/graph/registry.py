from __future__ import annotations

from typing import Any, Dict, List, Optional

from .. import kie_adapter, store
from ..model_support import supports_still_video_references
from ..seedance import is_frame_reference_video_model as _is_frame_reference_video_model
from .definition_validator import validate_node_definitions
from .model_option_fields import (
    graph_field_from_model_option,
    is_suno_model as _is_suno_model,
    is_supported_graph_model_option,
    suno_graph_fields,
)
from .schemas import GraphNodeDefinition, GraphNodeField, GraphNodePort
from .system_nodes import system_node_definitions


def _media_port_contract(ports: List[GraphNodePort]) -> Dict[str, List[Dict[str, Any]]]:
    return {
        plural: [
            {"id": port.id, "label": port.label, "required": port.required,
             "min": port.min, "max": port.max, "description": port.description}
            for port in ports if port.type == media_type
        ]
        for media_type, plural in (("image", "images"), ("video", "videos"), ("audio", "audios"))
    }


SUPPORTED_GRAPH_MODEL_INPUTS = {"image", "video", "audio"}
IMAGE_TASK_MODE_HINTS = {"text_to_image", "image_edit", "image_generation", "text_to_picture"}
VIDEO_TASK_MODE_HINTS = {
    "image_to_video",
    "text_to_video",
    "video_to_video",
    "motion_control",
    "i2v",
    "t2v",
    "v2v",
}
AUDIO_TASK_MODE_HINTS = {"text_to_audio", "video_to_audio", "audio_generation", "text_to_music", "music_generation"}
def _title_from_key(value: str) -> str:
    return " ".join(part.capitalize() for part in value.replace("_", " ").replace("-", " ").split())


def _slug(value: str) -> str:
    return "".join(character if character.isalnum() else "_" for character in value.lower()).strip("_")


def _model_task_modes(model: Dict[str, Any]) -> List[str]:
    raw = model.get("raw") or {}
    task_modes = model.get("task_modes") or raw.get("task_modes") or []
    return [str(item).lower() for item in task_modes if item is not None]


def _declared_model_output(task_modes: set[str]) -> Optional[str]:
    for hints, media_type in ((VIDEO_TASK_MODE_HINTS, "video"), (AUDIO_TASK_MODE_HINTS, "audio"), (IMAGE_TASK_MODE_HINTS, "image")):
        if task_modes.intersection(hints):
            return media_type
    return None


def _graph_model_output_media_type(model: Dict[str, Any]) -> str:
    task_modes = set(_model_task_modes(model))
    model_key = str(model.get("key") or "").lower()
    raw = model.get("raw") or {}
    provider_model = str(raw.get("provider_model") or "").lower()
    hint_text = " ".join([model_key, provider_model])
    declared_output = _declared_model_output(task_modes)
    if declared_output:
        return declared_output
    if any(
        hint in hint_text for hint in ("image-to-video", "text-to-video", "video-to-video", "i2v", "t2v", "v2v")
    ):
        return "video"
    if any(hint in hint_text for hint in ("audio", "music", "suno")):
        return "audio"
    media_types = set(str(item).lower() for item in (model.get("media_types") or []))
    if "video" in media_types:
        return "video"
    if "audio" in media_types:
        return "audio"
    return "image"


def _graph_option_schema(model: Dict[str, Any], key: str, option: Any) -> Optional[Dict[str, Any]]:
    if model["key"] in {"seedance-2.6", "happywan", "happywan-prime"}:
        return _new_video_option_schema(model["key"], key, option)
    if model["key"] not in {"nano-banana-3", "nano-banana-3-upscale", "nano-banana-3-layer-decomposition", "nano-banana-3-segment"}:
        return option if isinstance(option, dict) else {}
    option = next((row for row in model["studio_dynamic_options"] if row["key"] == key), None)
    if option is None:
        return None
    return _labeled_graph_choices(option)


def _labeled_graph_choices(option: Dict[str, Any]) -> Dict[str, Any]:
    labels = option.get("ui_choice_labels") or {}
    return {**option, "allowed": [
        {"value": choice, "label": labels.get(str(choice), str(choice))}
        for choice in option.get("allowed") or []
    ]}


def _kie_model_fields(model: Dict[str, Any], prompt_label: str, placeholder: str) -> List[GraphNodeField]:
    raw = model.get("raw") or {}
    model_key = model["key"]
    raw_options = raw.get("options") or {}
    if _is_suno_model(model_key):
        return suno_graph_fields(raw_options)
    fields = ([] if model_key == "nano-banana-3-upscale" else [_model_prompt_field(model, prompt_label, placeholder)])
    fields.extend(_kie_option_fields(model, raw_options))
    if model_key == "nano-banana-3":
        fields.append(GraphNodeField(
            id="reference_video_url", label="YouTube link", type="text", default="",
            help_text="Optional public YouTube link. Use a link or connect one video, up to ten minutes.",
        ))
    return fields


def _model_prompt_field(model: Dict[str, Any], label: str, placeholder: str) -> GraphNodeField:
    raw = model.get("raw") or {}
    required = bool((raw.get("prompt") or {}).get("required")) if model["key"] == "nano-banana-3" else False
    if model["key"] in {"nano-banana-3-layer-decomposition", "nano-banana-3-segment"}:
        label = "Prompt (optional)"
        placeholder = "Optional instructions for the cutouts." if model["key"] == "nano-banana-3-segment" else "Optionally describe how to separate the scene."
    return GraphNodeField(id="prompt", label=label, type="textarea", required=required,
                          default="", placeholder=placeholder, connectable=True, port_type="text",
                          max_chars=(raw.get("prompt") or {}).get("max_chars") if model["key"] in {"nano-banana-3-layer-decomposition", "nano-banana-3-segment"} else None)


def _kie_option_fields(model: Dict[str, Any], raw_options: Dict[str, Any]) -> List[GraphNodeField]:
    fields = []
    for key, option in raw_options.items():
        if not is_supported_graph_model_option(model["key"], str(key)):
            continue
        schema = _graph_option_schema(model, str(key), option)
        field = graph_field_from_model_option(str(key), schema) if schema is not None else None
        if field:
            fields.append(field)
    return fields


def _layout_ui(definition: GraphNodeDefinition) -> GraphNodeDefinition:
    ui = dict(definition.ui or {})
    default_size = ui.get("default_size") if isinstance(ui.get("default_size"), dict) else {}
    default_width = int(default_size.get("width") or 320)
    default_height = int(default_size.get("height") or 260)
    visible_fields = [field for field in definition.fields if not field.hidden and field.visible_if is None]
    visible_ports = [
        port
        for port in [*definition.ports.get("inputs", []), *definition.ports.get("outputs", [])]
        if not port.advanced and port.visible_if is None
    ]
    textarea_count = sum(1 for field in visible_fields if field.type == "textarea")
    preview = bool(ui.get("preview")) or definition.type.startswith("media.load_") or definition.type.startswith("media.save_")
    computed_min_height = 132 + len(visible_fields) * 52 + len(visible_ports) * 28 + textarea_count * 70 + (140 if preview else 0)
    computed_min_width = 260 if preview else 240
    if definition.category.startswith("Models/"):
        computed_min_width = max(computed_min_width, 340)
        computed_min_height = max(computed_min_height, 440)
    if definition.type == "preset.render":
        computed_min_width = max(computed_min_width, 340)
        computed_min_height = max(computed_min_height, 380)
    if definition.type == "prompt.recipe":
        computed_min_width = max(computed_min_width, 360)
        computed_min_height = max(computed_min_height, 420)

    min_width = max(computed_min_width, int(ui.get("min_width") or 0))
    min_height = max(computed_min_height, int(ui.get("min_height") or 0))
    default_width = max(default_width, min_width)
    default_height = max(default_height, min_height)
    accent = str(ui.get("accent") or "blue")
    ui["default_size"] = {"width": default_width, "height": default_height}
    ui.setdefault("min_size", {"width": min_width, "height": min_height})
    ui.setdefault("max_size", {"width": max(default_width, 860), "height": max(default_height, 1200)})
    ui.setdefault("color", accent)
    ui.setdefault("accent", accent)
    ui.setdefault("icon", "info")
    ui.setdefault("preview", preview)
    ui.setdefault("field_layout", "stack")
    definition.ui = ui
    return definition


def _model_image_ports(model_key: str, raw_inputs: Dict[str, Any], output_media_type: str) -> List[GraphNodePort]:
    image_input = raw_inputs.get("image") or {}
    required_min = int(image_input.get("required_min") or 0)
    raw_max = image_input.get("required_max")
    required_max = int((raw_max if raw_max not in (None, "") else image_input.get("required_min")) or 0)
    if required_min <= 0 and required_max <= 0:
        return []
    normalized_key = model_key.lower()
    if _is_frame_reference_video_model(model_key):
        image_limit = required_max or None
        return [
            GraphNodePort(
                id="start_frame",
                label="Start Frame",
                type="image",
                min=0,
                max=1,
                required=False,
                accepts=["image"],
                description="Optional opening frame. Do not mix Start/End Frames with reference images, videos, or audio.",
            ),
            GraphNodePort(
                id="end_frame",
                label="End Frame",
                type="image",
                min=0,
                max=1,
                required=False,
                accepts=["image"],
                description=_end_frame_description(model_key),
            ),
            GraphNodePort(
                id="reference_images",
                label="Reference Images",
                type="image",
                array=True,
                min=0,
                max=image_limit,
                required=False,
                accepts=["image"],
                description="Reference images for multimodal reference-to-video. Do not mix with Start or End Frame inputs.",
            ),
        ]
    if output_media_type == "video" and required_max == 2 and "i2v" in normalized_key:
        return [
            GraphNodePort(
                id="start_frame",
                label="Start Frame",
                type="image",
                min=1,
                max=1,
                required=True,
                accepts=["image"],
                description="First image frame sent to the image-to-video model.",
            ),
            GraphNodePort(
                id="end_frame",
                label="End Frame",
                type="image",
                min=1 if required_min >= 2 else 0,
                max=1,
                required=required_min >= 2,
                accepts=["image"],
                description="Optional final image frame sent after the start frame.",
            ),
        ]
    label = {"nano-banana-3-upscale": "Source image", "nano-banana-3-layer-decomposition": "Source image", "nano-banana-3-segment": "Source image"}.get(model_key, "Reference Images")
    if output_media_type == "video" and required_max == 1:
        label = "Reference Image"
    return [
        GraphNodePort(
            id="image_refs",
            label=label,
            type="image",
            array=model_key not in {"nano-banana-3-upscale", "nano-banana-3-layer-decomposition", "nano-banana-3-segment"},
            min=required_min,
            max=required_max or None,
            required=bool(required_min),
            accepts=["image"],
            description=f"Accepts {required_max or 'multiple'} image reference{'s' if (required_max or 0) != 1 else ''}.",
        )
    ]


def _model_mask_ports(model_key: str) -> List[GraphNodePort]:
    if model_key == "nano-banana-3-segment":
        return [GraphNodePort(id="marked_image", label="Marked copy", type="image", max=1, accepts=["image"],
                              description="Optional same-size JPEG or PNG copy with red boxes or circles, up to 50 MB. Name objects, connect this copy, or use both.")]
    if model_key != "nano-banana-3":
        return []
    return [GraphNodePort(
        id="mask", label="Edit selection", type="image", max=1, accepts=["image"],
        description="Optional aligned PNG for image 1. White edits; black preserves. Use 1–13 images, Auto aspect ratio and background, and no video.",
    )]


def _max_reference_images(ports: List[GraphNodePort], raw_inputs: dict) -> int:
    return sum((port.max or 0) for port in ports if port.type == "image" and port.id not in {"mask", "marked_image"}) or int((raw_inputs.get("image") or {}).get("required_max") or 0)


class GraphNodeRegistry:
    def __init__(self) -> None:
        self._definitions: Optional[List[GraphNodeDefinition]] = None

    def invalidate(self) -> None:
        self._definitions = None

    def list_definitions(self, *, refresh: bool = False) -> List[GraphNodeDefinition]:
        if self._definitions is None or refresh:
            self._definitions = self._build_definitions()
            try:
                fingerprint = kie_adapter.model_diagnostics().get("kie_spec_version") or "unknown"
                store.cache_graph_node_definitions(
                    str(fingerprint),
                    [item.model_dump(mode="json") for item in self._definitions],
                )
            except Exception:
                pass
        return list(self._definitions)

    def get_definition(self, node_type: str) -> GraphNodeDefinition:
        for definition in self.list_definitions():
            if definition.type == node_type:
                return definition
        raise KeyError(node_type)

    def definitions_by_type(self) -> Dict[str, GraphNodeDefinition]:
        return {definition.type: definition for definition in self.list_definitions()}

    def _build_definitions(self) -> List[GraphNodeDefinition]:
        definitions = system_node_definitions()
        seen_model_nodes = {definition.type for definition in definitions}
        for model in self._graph_supported_models():
            definition = self._kie_model_definition(model)
            if definition.type in seen_model_nodes:
                continue
            definitions.append(definition)
            seen_model_nodes.add(definition.type)
        definitions = [_layout_ui(definition) for definition in definitions]
        validate_node_definitions(definitions)
        return definitions

    def _graph_supported_models(self) -> List[Dict[str, Any]]:
        models = kie_adapter.list_models()
        supported: List[Dict[str, Any]] = []
        for model in models:
            output_media_type = _graph_model_output_media_type(model)
            media_types = set(str(item).lower() for item in (model.get("media_types") or []))
            task_modes = set(_model_task_modes(model))
            raw = model.get("raw") or {}
            hint_text = f"{str(model.get('key') or '').lower()} {str(raw.get('provider_model') or '').lower()}"
            has_media_hint = (
                bool(media_types.intersection({"image", "video", "audio"}))
                or bool(task_modes.intersection(IMAGE_TASK_MODE_HINTS))
                or bool(task_modes.intersection(VIDEO_TASK_MODE_HINTS | AUDIO_TASK_MODE_HINTS))
                or any(hint in hint_text for hint in ("text-to-image", "image-edit", "image-to-video", "text-to-video", "video-to-video", "i2v", "t2v", "v2v", "music", "suno"))
            )
            if output_media_type not in {"image", "video", "audio"} or not has_media_hint:
                continue
            if model.get("studio_exposed") is False and output_media_type != "audio":
                continue
            raw_inputs = (model.get("raw") or {}).get("inputs") or {}
            unknown_input_types = set(raw_inputs.keys()).difference(SUPPORTED_GRAPH_MODEL_INPUTS)
            if unknown_input_types:
                continue
            supported.append(model)
        return supported

    def _kie_model_definition(self, model: Dict[str, Any]) -> GraphNodeDefinition:
        raw = model.get("raw") or {}
        raw_inputs = raw.get("inputs") or {}
        model_key = str(model.get("key") or "unknown-model")
        output_media_type = _graph_model_output_media_type(model)
        node_type = "model.kie.nano_banana_pro" if model_key in {"nano-banana-pro", "nanobanana-pro", "nano_banana_pro"} else f"model.kie.{_slug(model_key)}"
        is_suno_model = _is_suno_model(model_key)
        promptless_upscale = model_key == "nano-banana-3-upscale"
        allowed_input_media_types = {"image"} if output_media_type == "image" else {"image", "video", "audio"} if output_media_type == "video" else {"audio", "video"}
        if supports_still_video_references(model):
            allowed_input_media_types.add("video")
        prompt_label = "Music Prompt" if output_media_type == "audio" else "Prompt"
        prompt_placeholder = (
            "Describe the song, paste lyrics, or connect prompt text..."
            if output_media_type == "audio"
            else "Describe the image to generate or edit..."
        )
        fields = _kie_model_fields(model, prompt_label, prompt_placeholder)
        input_ports = (
            [
                GraphNodePort(
                    id="song_description",
                    label="Song Description",
                    type="text",
                    required=False,
                    max=1,
                    accepts=["text"],
                    visible_if={"field": "custom_mode", "not_equals": True},
                ),
                GraphNodePort(
                    id="lyrics",
                    label="Lyrics",
                    type="text",
                    required=False,
                    max=1,
                    accepts=["text"],
                    visible_if={"field": "custom_mode", "equals": True},
                ),
            ]
            if is_suno_model
            else [] if promptless_upscale
            else [GraphNodePort(id="prompt", label="Prompt", type="text", required=False, max=1, accepts=["text"])]
        )
        input_ports.extend(_model_image_ports(model_key, raw_inputs, output_media_type))
        input_ports.extend(_model_mask_ports(model_key))
        for media_type in ("image", "video", "audio"):
            if media_type == "image":
                continue
            if media_type not in allowed_input_media_types:
                continue
            media_input = raw_inputs.get(media_type) or {}
            required_min = int(media_input.get("required_min") or 0)
            required_max = int(media_input.get("required_max") or 0)
            if required_min <= 0 and required_max <= 0:
                continue
            port_id = f"{media_type}_refs"
            port_label = f"{_title_from_key(media_type)} Refs" if media_type != "image" else "Reference Images"
            description = None
            if supports_still_video_references(model) and media_type == "video":
                port_label = "Video reference"
                description = "Optional MP4, MOV or WebM, up to 100 MB and ten minutes. Produces one still image."
            if _is_frame_reference_video_model(model_key):
                port_id = f"reference_{media_type}s"
                port_label = "Reference Videos" if media_type == "video" else "Reference Audio"
                description = f"Optional model reference {_title_from_key(media_type).lower()} inputs. Do not mix with Start or End Frame inputs."
            input_ports.append(
                GraphNodePort(
                    id=port_id,
                    label=port_label,
                    type=media_type,
                    array=True,
                    min=required_min,
                    max=required_max or None,
                    required=bool(required_min),
                    accepts=[media_type],
                    description=description,
                )
            )
        max_images = _max_reference_images(input_ports, raw_inputs)
        output_ports = (
            [
                GraphNodePort(id="track_1", label="Music Track 1", type="music_track"),
                GraphNodePort(id="track_2", label="Music Track 2", type="music_track"),
                GraphNodePort(id="job", label="Job", type="job", advanced=True),
            ]
            if is_suno_model
            else [
                GraphNodePort(id=output_media_type, label=_title_from_key(output_media_type), type=output_media_type),
                *(
                    [
                        GraphNodePort(
                            id="image",
                            label="Last Frame",
                            type="image",
                            description="Still image returned when Output Last Frame is enabled.",
                            visible_if={"field": "return_last_frame", "equals": True},
                        )
                    ]
                    if _is_frame_reference_video_model(model_key) and output_media_type == "video"
                    else []
                ),
                GraphNodePort(id="job", label="Job", type="job", advanced=True),
            ]
        )
        return GraphNodeDefinition(
            type=node_type,
            title=str(model.get("label") or _title_from_key(model_key)),
            description=f"KIE {output_media_type} model node using Media Studio validation, pricing, submit, and polling.",
            help_text=(
                "Runs Suno music generation. Each output track includes audio, cover artwork, and provider metadata. Connect each track to Save Music Track."
                if is_suno_model
                else "Enlarges one JPEG or PNG without a prompt and preserves its aspect ratio. Returns one image. Auto uses JPEG."
                if promptless_upscale
                else "Cuts out named objects, marked objects, or both as separate transparent images in order. Original keeps placement after scaling to the source; centered may crop or redraw. No background is returned."
                if model_key == "nano-banana-3-segment"
                else "Runs a KIE model. Credits are estimated from current fields and connected media before Run."
                if not _is_frame_reference_video_model(model_key)
                else f"Runs {model.get('label') or 'Seedance'}. Use either Start/End Frames or multimodal references, not both in one run."
            ),
            category=f"Models/{_title_from_key(output_media_type)}",
            search_aliases=[part for part in [*_slug(model_key).split("_"), output_media_type, "kie", "model"] if part],
            tags=["model", output_media_type, "kie"],
            source={
                "kind": "kie_model",
                "model_key": model_key,
                "kie_spec_version": model.get("kie_spec_version"),
                "output_media_type": output_media_type,
                "task_modes": model.get("task_modes") or [],
            },
            execution={"executor": "kie.model", "mode": "async", "cacheable": True, "output_node": False, "retryable": True},
            limits={
                "max_input_images": max_images or None,
                "input_contract": _media_port_contract(input_ports),
                "output_count": {"default": 1, "max": 1},
                "expected_outputs": {"music_tracks": 2} if is_suno_model else None,
            },
            ui={
                "default_size": {"width": 380, "height": 560},
                "accent": "cyan" if output_media_type == "video" else "audio" if output_media_type == "audio" else "blue",
                "icon": "video" if output_media_type == "video" else "audio" if output_media_type == "audio" else "sparkles",
            },
            ports={
                "inputs": input_ports,
                "outputs": output_ports,
            },
            fields=fields,
        )

registry = GraphNodeRegistry()


def _new_video_option_schema(model_key: str, key: str, option: Dict[str, Any]) -> Dict[str, Any]:
    if model_key == "happywan-prime" and key == "dynamic_range":
        return {**option, "ui_visible_when": {"resolution": "4K"}}
    if key == "resolution":
        return {**option, "default": "720P" if model_key.startswith("happywan") else "720p"}
    return option


def _end_frame_description(model_key: str) -> str:
    if model_key in {"happywan", "happywan-prime"}:
        return "Optional closing frame. Cannot be mixed with multimodal references."
    return "Optional closing frame. Requires a Start Frame and cannot be mixed with multimodal references."
