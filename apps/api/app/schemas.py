from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field, PrivateAttr, model_validator

from .queue_limits import (
    QUEUE_DEFAULT_POLL_SECONDS_MAX,
    QUEUE_DEFAULT_POLL_SECONDS_MIN,
    QUEUE_MAX_CONCURRENT_JOBS_MAX,
    QUEUE_MAX_CONCURRENT_JOBS_MIN,
    QUEUE_MAX_RETRY_ATTEMPTS_MAX,
    QUEUE_MAX_RETRY_ATTEMPTS_MIN,
)
MODEL_QUEUE_MAX_OUTPUTS_PER_RUN_MIN = 1
MODEL_QUEUE_MAX_OUTPUTS_PER_RUN_MAX = 10


class HealthResponse(BaseModel):
    status: str
    app: str
    install_id: str
    supervisor: Optional[str] = None
    kie_api_repo_connected: bool = False
    kie_api_key_configured: bool = False
    live_submit_enabled: bool = False
    openrouter_api_key_configured: bool = False
    local_openai_configured: bool = False
    local_openai_ready: bool = False
    codex_local_command_available: bool = False
    codex_local_login_configured: bool = False
    codex_local_ready: bool = False
    media_assistant_enabled: bool = False
    runner_name: str = "Media Studio Runner"
    runner_mode: str = "embedded"
    runner_attached_to: str = "Media Studio API"
    runner_process_name: Optional[str] = None
    runner_launch_mode: str = "manual"
    runner_active: bool = False
    runner_health: str = "needs_attention"
    heartbeat_age_seconds: Optional[int] = None
    heartbeat_max_age_seconds: Optional[int] = None
    queue_enabled: bool = True
    queued_jobs: int = 0
    running_jobs: int = 0
    last_scheduler_tick: Optional[str] = None
    pricing_source: Optional[str] = None
    pricing_version: Optional[str] = None
    kie_api_module_path: Optional[str] = None
    kie_spec_version: Optional[str] = None
    kie_models_total: int = 0
    kie_models_studio_exposed: int = 0
    kie_models_studio_hidden: int = 0
    issues: List[str] = Field(default_factory=list)


class MediaRefInput(BaseModel):
    asset_id: Optional[str] = None
    reference_id: Optional[str] = None
    url: Optional[str] = None
    path: Optional[str] = None
    filename: Optional[str] = None
    mime_type: Optional[str] = None
    role: Optional[str] = None
    width: Optional[int] = None
    height: Optional[int] = None
    duration_seconds: Optional[float] = None


class QueueSettingsResponse(BaseModel):
    setting_id: int = 1
    max_concurrent_jobs: int
    queue_enabled: bool
    default_poll_seconds: int
    max_retry_attempts: int
    max_concurrent_jobs_min: int = QUEUE_MAX_CONCURRENT_JOBS_MIN
    max_concurrent_jobs_max: int = QUEUE_MAX_CONCURRENT_JOBS_MAX
    default_poll_seconds_min: int = QUEUE_DEFAULT_POLL_SECONDS_MIN
    default_poll_seconds_max: int = QUEUE_DEFAULT_POLL_SECONDS_MAX
    max_retry_attempts_min: int = QUEUE_MAX_RETRY_ATTEMPTS_MIN
    max_retry_attempts_max: int = QUEUE_MAX_RETRY_ATTEMPTS_MAX


class QueueSettingsUpdate(BaseModel):
    max_concurrent_jobs: Optional[int] = Field(
        default=None,
        ge=QUEUE_MAX_CONCURRENT_JOBS_MIN,
        le=QUEUE_MAX_CONCURRENT_JOBS_MAX,
    )
    queue_enabled: Optional[bool] = None
    default_poll_seconds: Optional[int] = Field(
        default=None,
        ge=QUEUE_DEFAULT_POLL_SECONDS_MIN,
        le=QUEUE_DEFAULT_POLL_SECONDS_MAX,
    )
    max_retry_attempts: Optional[int] = Field(
        default=None,
        ge=QUEUE_MAX_RETRY_ATTEMPTS_MIN,
        le=QUEUE_MAX_RETRY_ATTEMPTS_MAX,
    )


class ModelQueuePolicyResponse(BaseModel):
    model_key: str
    enabled: bool
    max_outputs_per_run: int


class ModelQueuePolicyUpdate(BaseModel):
    enabled: Optional[bool] = None
    max_outputs_per_run: Optional[int] = Field(
        default=None,
        ge=MODEL_QUEUE_MAX_OUTPUTS_PER_RUN_MIN,
        le=MODEL_QUEUE_MAX_OUTPUTS_PER_RUN_MAX,
    )


class ModelSummary(BaseModel):
    key: str
    label: str
    provider_model: Optional[str] = None
    task_modes: List[str] = Field(default_factory=list)
    media_types: List[str] = Field(default_factory=list)
    input_patterns: List[str] = Field(default_factory=list)
    supports_output_count: bool = True
    raw: Dict[str, Any] = Field(default_factory=dict)
    studio_exposed: bool = True
    studio_support_status: Optional[str] = None
    studio_supported_input_patterns: List[str] = Field(default_factory=list)
    studio_unsupported_input_patterns: List[str] = Field(default_factory=list)
    studio_unsupported_option_keys: List[str] = Field(default_factory=list)
    studio_dynamic_options: List[Dict[str, Any]] = Field(default_factory=list)
    studio_image_guidance: Dict[str, List[str]] = Field(default_factory=dict)
    studio_hidden_reason: Optional[str] = None
    studio_support_summary: Optional[str] = None
    kie_spec_version: Optional[str] = None


class PricingResponse(BaseModel):
    version: Optional[str] = None
    label: Optional[str] = None
    released_on: Optional[str] = None
    refreshed_at: Optional[str] = None
    source: str = "unavailable"
    source_kind: Optional[str] = None
    source_url: Optional[str] = None
    currency: str = "USD"
    notes: List[str] = Field(default_factory=list)
    rules: List[Dict[str, Any]] = Field(default_factory=list)
    cache_status: Optional[str] = None
    refresh_error: Optional[str] = None
    is_authoritative: bool = False
    pricing_status: Optional[str] = None
    priced_model_keys: List[str] = Field(default_factory=list)
    missing_model_keys: List[str] = Field(default_factory=list)
    unmapped_source_rows: List[Dict[str, Any]] = Field(default_factory=list)
    is_stale: bool = False


class PricingEstimateResponse(BaseModel):
    prompt_context: Dict[str, Any]
    validation: Dict[str, Any]
    preflight: Dict[str, Any]
    pricing_summary: Dict[str, Any]
    final_prompt: Optional[str] = None
    resolved_options: Dict[str, Any] = Field(default_factory=dict)
    warnings: List[str] = Field(default_factory=list)


class CreditsResponse(BaseModel):
    available_credits: Optional[float] = None
    raw: Dict[str, Any] = Field(default_factory=dict)


class TextFieldConfig(BaseModel):
    key: str
    label: str
    placeholder: Optional[str] = None
    default_value: Optional[str] = None
    required: bool = False


class ImageSlotConfig(BaseModel):
    key: str
    label: str
    max_files: int = 1
    help_text: Optional[str] = None
    required: bool = False


class PresetUpsertRequest(BaseModel):
    key: str
    label: str
    description: Optional[str] = None
    category: str = "general"
    status: str = "active"
    model_key: Optional[str] = None
    source_kind: str = "custom"
    base_builtin_key: Optional[str] = None
    applies_to_models: List[str] = Field(default_factory=list)
    applies_to_models_json: List[str] = Field(default_factory=list)
    applies_to_task_modes: List[str] = Field(default_factory=list)
    applies_to_task_modes_json: List[str] = Field(default_factory=list)
    applies_to_input_patterns: List[str] = Field(default_factory=list)
    applies_to_input_patterns_json: List[str] = Field(default_factory=list)
    prompt_template: Optional[str] = None
    system_prompt_template: Optional[str] = None
    system_prompt_ids: List[str] = Field(default_factory=list)
    default_options_json: Dict[str, Any] = Field(default_factory=dict)
    rules_json: Dict[str, Any] = Field(default_factory=dict)
    requires_image: bool = False
    requires_video: bool = False
    requires_audio: bool = False
    input_schema_json: List[Dict[str, Any]] = Field(default_factory=list)
    input_slots_json: List[Dict[str, Any]] = Field(default_factory=list)
    thumbnail_path: Optional[str] = None
    thumbnail_url: Optional[str] = None
    notes: Optional[str] = None
    version: str = "v1"
    priority: int = 100

    @model_validator(mode="after")
    def validate_fixed_prompt(self):
        if not self.input_schema_json and not (self.prompt_template or "").strip():
            raise ValueError("A fixed-prompt preset requires complete prompt text.")
        return self

    @model_validator(mode="before")
    @classmethod
    def normalize_scope_fields(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        merged = dict(data)
        if not merged.get("applies_to_models") and merged.get("applies_to_models_json"):
            merged["applies_to_models"] = merged["applies_to_models_json"]
        if not merged.get("applies_to_task_modes") and merged.get("applies_to_task_modes_json"):
            merged["applies_to_task_modes"] = merged["applies_to_task_modes_json"]
        if not merged.get("applies_to_input_patterns") and merged.get("applies_to_input_patterns_json"):
            merged["applies_to_input_patterns"] = merged["applies_to_input_patterns_json"]
        return merged


class PresetRecord(BaseModel):
    preset_id: str
    key: str
    label: str
    description: Optional[str] = None
    category: str = "general"
    status: str = "active"
    model_key: Optional[str] = None
    source_kind: str = "custom"
    base_builtin_key: Optional[str] = None
    applies_to_models: List[str] = Field(default_factory=list)
    applies_to_models_json: List[str] = Field(default_factory=list)
    applies_to_task_modes: List[str] = Field(default_factory=list)
    applies_to_task_modes_json: List[str] = Field(default_factory=list)
    applies_to_input_patterns: List[str] = Field(default_factory=list)
    applies_to_input_patterns_json: List[str] = Field(default_factory=list)
    prompt_template: Optional[str] = None
    system_prompt_template: Optional[str] = None
    system_prompt_ids_json: List[str] = Field(default_factory=list)
    default_options_json: Dict[str, Any] = Field(default_factory=dict)
    rules_json: Dict[str, Any] = Field(default_factory=dict)
    requires_image: bool = False
    requires_video: bool = False
    requires_audio: bool = False
    input_schema_json: List[Dict[str, Any]] = Field(default_factory=list)
    input_slots_json: List[Dict[str, Any]] = Field(default_factory=list)
    thumbnail_path: Optional[str] = None
    thumbnail_url: Optional[str] = None
    notes: Optional[str] = None
    version: Optional[str] = None
    priority: int = 100
    created_at: Optional[str] = None
    updated_at: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def mirror_scope_fields(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        merged = dict(data)
        applies_to_models = merged.get("applies_to_models") or merged.get("applies_to_models_json") or []
        applies_to_task_modes = merged.get("applies_to_task_modes") or merged.get("applies_to_task_modes_json") or []
        applies_to_input_patterns = (
            merged.get("applies_to_input_patterns") or merged.get("applies_to_input_patterns_json") or []
        )
        merged["applies_to_models"] = applies_to_models
        merged["applies_to_models_json"] = applies_to_models
        merged["applies_to_task_modes"] = applies_to_task_modes
        merged["applies_to_task_modes_json"] = applies_to_task_modes
        merged["applies_to_input_patterns"] = applies_to_input_patterns
        merged["applies_to_input_patterns_json"] = applies_to_input_patterns
        return merged


class PresetListResponse(BaseModel):
    items: List[PresetRecord] = Field(default_factory=list)
    total: int = 0
    limit: int = 60
    offset: int = 0
    next_offset: Optional[int] = None


class PresetSummaryRecord(BaseModel):
    preset_id: str
    key: str
    label: str
    description: Optional[str] = None
    category: str = "general"
    status: str = "active"
    model_key: Optional[str] = None
    source_kind: str = "custom"
    base_builtin_key: Optional[str] = None
    applies_to_models: List[str] = Field(default_factory=list, validation_alias="applies_to_models_json")
    applies_to_task_modes: List[str] = Field(default_factory=list, validation_alias="applies_to_task_modes_json")
    applies_to_input_patterns: List[str] = Field(default_factory=list, validation_alias="applies_to_input_patterns_json")
    requires_image: bool = False
    requires_video: bool = False
    requires_audio: bool = False
    thumbnail_path: Optional[str] = None
    thumbnail_url: Optional[str] = None
    version: Optional[str] = None
    priority: int = 100
    created_at: Optional[str] = None
    updated_at: Optional[str] = None
    input_schema_count: int = 0
    input_slots_count: int = 0
    image_input_policy: str = "none"


class PresetSummaryListResponse(BaseModel):
    items: List[PresetSummaryRecord] = Field(default_factory=list)
    total: int = 0
    limit: int = 60
    offset: int = 0
    next_offset: Optional[int] = None


class PromptRecipeVariable(BaseModel):
    key: str
    token: Optional[str] = None
    label: str
    enabled: bool = True
    required: bool = False
    default_value: Optional[str] = ""
    description: Optional[str] = ""
    input_kind: str = "none"
    reference_role: str = "none"


class PromptRecipeCustomField(BaseModel):
    key: str
    label: str
    type: str = "text"
    placeholder: Optional[str] = None
    default_value: Optional[Any] = ""
    required: bool = False
    help_text: Optional[str] = None
    options: List[str] = Field(default_factory=list)
    input_kind: str = "none"
    reference_role: str = "none"


class PromptRecipeImageInputConfig(BaseModel):
    enabled: bool = False
    required: bool = False
    mode: str = "none"
    analysis_variable: str = "image_analysis"
    max_files: int = 0
    reference_roles: List[str] = Field(default_factory=list)


class PromptRecipeUpsertRequest(BaseModel):
    key: str
    label: str
    description: Optional[str] = ""
    category: str
    status: str = "active"
    system_prompt_template: str
    image_analysis_prompt: Optional[str] = ""
    user_prompt_placeholder: str = "{{user_prompt}}"
    output_format: str = "single_prompt"
    output_contract_json: Dict[str, Any] = Field(default_factory=dict)
    output_contract: Dict[str, Any] = Field(default_factory=dict)
    input_variables_json: List[PromptRecipeVariable] = Field(default_factory=list)
    input_variables: List[PromptRecipeVariable] = Field(default_factory=list)
    custom_fields_json: List[PromptRecipeCustomField] = Field(default_factory=list)
    custom_fields: List[PromptRecipeCustomField] = Field(default_factory=list)
    image_input_json: PromptRecipeImageInputConfig = Field(default_factory=PromptRecipeImageInputConfig)
    image_input: Optional[PromptRecipeImageInputConfig] = None
    validation_warnings_json: List[str] = Field(default_factory=list)
    validation_warnings: List[str] = Field(default_factory=list)
    default_options_json: Dict[str, Any] = Field(default_factory=dict)
    default_options: Dict[str, Any] = Field(default_factory=dict)
    rules_json: Dict[str, Any] = Field(default_factory=dict)
    rules: Dict[str, Any] = Field(default_factory=dict)
    thumbnail_path: Optional[str] = None
    thumbnail_url: Optional[str] = None
    notes: Optional[str] = ""
    source_kind: str = "custom"
    version: str = "1"
    priority: int = 0

    @model_validator(mode="before")
    @classmethod
    def normalize_alias_fields(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        merged = dict(data)
        alias_pairs = (
            ("output_contract", "output_contract_json"),
            ("input_variables", "input_variables_json"),
            ("custom_fields", "custom_fields_json"),
            ("image_input", "image_input_json"),
            ("validation_warnings", "validation_warnings_json"),
            ("default_options", "default_options_json"),
            ("rules", "rules_json"),
        )
        for alias, json_name in alias_pairs:
            if json_name not in merged and alias in merged:
                merged[json_name] = merged[alias]
            if alias not in merged and json_name in merged:
                merged[alias] = merged[json_name]
        return merged


class PromptRecipeRecord(BaseModel):
    recipe_id: str
    key: str
    label: str
    description: Optional[str] = ""
    category: str
    status: str = "active"
    system_prompt_template: str
    image_analysis_prompt: Optional[str] = ""
    user_prompt_placeholder: str = "{{user_prompt}}"
    output_format: str = "single_prompt"
    output_contract_json: Dict[str, Any] = Field(default_factory=dict)
    output_contract: Dict[str, Any] = Field(default_factory=dict)
    input_variables_json: List[Dict[str, Any]] = Field(default_factory=list)
    input_variables: List[Dict[str, Any]] = Field(default_factory=list)
    custom_fields_json: List[Dict[str, Any]] = Field(default_factory=list)
    custom_fields: List[Dict[str, Any]] = Field(default_factory=list)
    image_input_json: Dict[str, Any] = Field(default_factory=dict)
    image_input: Dict[str, Any] = Field(default_factory=dict)
    validation_warnings_json: List[str] = Field(default_factory=list)
    validation_warnings: List[str] = Field(default_factory=list)
    default_options_json: Dict[str, Any] = Field(default_factory=dict)
    default_options: Dict[str, Any] = Field(default_factory=dict)
    rules_json: Dict[str, Any] = Field(default_factory=dict)
    rules: Dict[str, Any] = Field(default_factory=dict)
    thumbnail_path: Optional[str] = None
    thumbnail_url: Optional[str] = None
    notes: Optional[str] = ""
    source_kind: str = "custom"
    version: Optional[str] = None
    priority: int = 0
    created_at: Optional[str] = None
    updated_at: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def mirror_alias_fields(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        merged = dict(data)
        alias_pairs = (
            ("output_contract", "output_contract_json"),
            ("input_variables", "input_variables_json"),
            ("custom_fields", "custom_fields_json"),
            ("image_input", "image_input_json"),
            ("validation_warnings", "validation_warnings_json"),
            ("default_options", "default_options_json"),
            ("rules", "rules_json"),
        )
        for alias, json_name in alias_pairs:
            value = merged.get(alias) if alias in merged else merged.get(json_name)
            if value is None:
                value = [] if json_name in {"input_variables_json", "custom_fields_json", "validation_warnings_json"} else {}
            merged[alias] = value
            merged[json_name] = value
        return merged


class PromptRecipeDraftRequest(BaseModel):
    idea: str
    provider_kind: Optional[str] = None
    provider_model_id: Optional[str] = None
    provider_base_url: Optional[str] = None
    category: Optional[str] = None
    output_format: Optional[str] = None
    image_input_mode: Optional[str] = None


class PromptRecipeDraftResponse(BaseModel):
    ok: bool = True
    draft: PromptRecipeUpsertRequest
    validation_warnings: List[str] = Field(default_factory=list)
    drafting_model: Dict[str, str] = Field(default_factory=dict)


class SystemPromptUpsertRequest(BaseModel):
    key: str
    label: str
    status: str = "active"
    content: str
    role_tag: Optional[str] = None
    applies_to_models_json: List[str] = Field(default_factory=list)
    applies_to_task_modes_json: List[str] = Field(default_factory=list)
    applies_to_input_patterns_json: List[str] = Field(default_factory=list)


class SystemPromptRecord(BaseModel):
    prompt_id: str
    key: str
    label: str
    status: str = "active"
    content: str
    role_tag: Optional[str] = None
    applies_to_models_json: List[str] = Field(default_factory=list)
    applies_to_task_modes_json: List[str] = Field(default_factory=list)
    applies_to_input_patterns_json: List[str] = Field(default_factory=list)
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class EnhancementConfigUpsertRequest(BaseModel):
    model_key: str
    label: str
    helper_profile: Optional[str] = None
    provider_kind: str = "builtin"
    provider_label: Optional[str] = None
    provider_model_id: Optional[str] = None
    provider_api_key: Optional[str] = None
    provider_base_url: Optional[str] = None
    provider_supports_images: bool = False
    provider_status: Optional[str] = None
    provider_last_tested_at: Optional[str] = None
    provider_capabilities_json: Dict[str, Any] = Field(default_factory=dict)
    system_prompt: Optional[str] = None
    image_analysis_prompt: Optional[str] = None
    supports_text_enhancement: bool = True
    supports_image_analysis: bool = False


class EnhancementConfigRecord(BaseModel):
    config_id: str
    model_key: str
    label: str
    helper_profile: Optional[str] = None
    provider_kind: str = "builtin"
    provider_label: Optional[str] = None
    provider_model_id: Optional[str] = None
    provider_api_key_configured: bool = False
    provider_base_url_configured: bool = False
    provider_credential_source: Optional[str] = None
    provider_supports_images: bool = False
    provider_status: Optional[str] = None
    provider_last_tested_at: Optional[str] = None
    provider_capabilities_json: Dict[str, Any] = Field(default_factory=dict)
    system_prompt: Optional[str] = None
    image_analysis_prompt: Optional[str] = None
    supports_text_enhancement: bool = True
    supports_image_analysis: bool = False
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class EnhancementProviderModel(BaseModel):
    id: str
    label: str
    provider: str
    supports_images: bool = False
    input_modalities: List[str] = Field(default_factory=list)
    raw: Dict[str, Any] = Field(default_factory=dict)


class ProviderConnectionUpsertRequest(BaseModel):
    api_key: Optional[str] = None
    base_url: Optional[str] = None


class EnhancementProviderProbeRequest(BaseModel):
    provider_kind: str
    model_key: Optional[str] = None
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    selected_model_id: Optional[str] = None
    require_images: bool = False
    probe_mode: str = "catalog"


class EnhancementProviderProbeResponse(BaseModel):
    ok: bool = True
    provider: str
    credential_source: Optional[str] = None
    selected_model: Optional[EnhancementProviderModel] = None
    available_models: List[EnhancementProviderModel] = Field(default_factory=list)


class PromptRecipeDraftingConfigUpsertRequest(BaseModel):
    enabled: bool = True
    provider_kind: str = "codex_local"
    provider_label: Optional[str] = None
    provider_model_id: Optional[str] = None
    provider_base_url: Optional[str] = None
    provider_supports_images: bool = True
    provider_status: Optional[str] = None
    provider_last_tested_at: Optional[str] = None
    provider_capabilities_json: Dict[str, Any] = Field(default_factory=dict)
    temperature: float = 0.2
    max_tokens: int = 1800


class PromptRecipeDraftingConfigRecord(BaseModel):
    config_key: str
    enabled: bool = True
    provider_kind: str = "codex_local"
    provider_label: Optional[str] = None
    provider_model_id: Optional[str] = None
    provider_base_url_configured: bool = False
    provider_credential_source: Optional[str] = None
    provider_supports_images: bool = True
    provider_status: Optional[str] = None
    provider_last_tested_at: Optional[str] = None
    provider_capabilities_json: Dict[str, Any] = Field(default_factory=dict)
    temperature: float = 0.2
    max_tokens: int = 1800
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class AssistantImageModelDefaults(BaseModel):
    text_to_image: Optional[str] = Field(default=None, min_length=1, max_length=160)
    image_to_image: Optional[str] = Field(default=None, min_length=1, max_length=160)


class MediaAssistantConfigUpsertRequest(PromptRecipeDraftingConfigUpsertRequest):
    image_model_defaults_json: Optional[AssistantImageModelDefaults] = None


class MediaAssistantConfigRecord(PromptRecipeDraftingConfigRecord):
    supports_media_studio_tools: bool = True
    image_model_defaults_json: AssistantImageModelDefaults = Field(default_factory=AssistantImageModelDefaults)
    image_model_choices_json: Dict[str, List[Dict[str, str]]] = Field(default_factory=dict)


class ExternalLlmUsageTotals(BaseModel):
    event_count: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    reasoning_tokens: int = 0
    cached_tokens: int = 0
    cache_write_tokens: int = 0
    cost_usd: float = 0.0


class ExternalLlmUsageRecord(BaseModel):
    usage_event_id: str
    provider_kind: str
    provider_model_id: str
    provider_response_id: Optional[str] = None
    source_kind: str
    workflow_id: Optional[str] = None
    run_id: Optional[str] = None
    node_id: Optional[str] = None
    recipe_id: Optional[str] = None
    model_key: Optional[str] = None
    task_mode: Optional[str] = None
    usage_json: Dict[str, Any] = Field(default_factory=dict)
    prompt_tokens: Optional[int] = None
    completion_tokens: Optional[int] = None
    total_tokens: Optional[int] = None
    reasoning_tokens: Optional[int] = None
    cached_tokens: Optional[int] = None
    cache_write_tokens: Optional[int] = None
    cost_usd: Optional[float] = None
    metadata_json: Dict[str, Any] = Field(default_factory=dict)
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class ExternalLlmUsageListResponse(BaseModel):
    items: List[ExternalLlmUsageRecord] = Field(default_factory=list)
    total: int = 0
    limit: int = 0
    offset: int = 0


class ExternalLlmUsageSummaryResponse(BaseModel):
    provider_kind: str = "external_llm"
    currency: str = "USD"
    today: ExternalLlmUsageTotals = Field(default_factory=ExternalLlmUsageTotals)
    last_7d: ExternalLlmUsageTotals = Field(default_factory=ExternalLlmUsageTotals)
    last_30d: ExternalLlmUsageTotals = Field(default_factory=ExternalLlmUsageTotals)
    lifetime: ExternalLlmUsageTotals = Field(default_factory=ExternalLlmUsageTotals)
    generated_at: Optional[str] = None


class PromptContextRequest(BaseModel):
    model_key: str
    task_mode: Optional[str] = None
    prompt: Optional[str] = None
    images: List[MediaRefInput] = Field(default_factory=list)
    videos: List[MediaRefInput] = Field(default_factory=list)
    audios: List[MediaRefInput] = Field(default_factory=list)
    options: Dict[str, Any] = Field(default_factory=dict)
    prompt_profile_key: Optional[str] = None
    system_prompt_override: Optional[str] = None


class PromptContextResponse(BaseModel):
    prompt_context: Dict[str, Any]


STUDIO_GUIDANCE_SOURCE_PATTERN = r"^(asset|reference):[A-Za-z0-9_-]{1,128}$"
STUDIO_GUIDANCE_REVISION_PATTERN = r"^[a-f0-9]{32}$"


class StudioImageGuidanceInput(BaseModel):
    source: str = Field(pattern=STUDIO_GUIDANCE_SOURCE_PATTERN)
    revision: str = Field(pattern=STUDIO_GUIDANCE_REVISION_PATTERN)


class ValidateRequest(BaseModel):
    model_key: str
    task_mode: Optional[str] = None
    prompt: Optional[str] = None
    images: List[MediaRefInput] = Field(default_factory=list)
    videos: List[MediaRefInput] = Field(default_factory=list)
    audios: List[MediaRefInput] = Field(default_factory=list)
    options: Dict[str, Any] = Field(default_factory=dict)
    preset_id: Optional[str] = None
    callback_url: Optional[str] = None
    preset_text_values: Dict[str, str] = Field(default_factory=dict)
    preset_image_slots: Dict[str, List[MediaRefInput]] = Field(default_factory=dict)
    selected_system_prompt_ids: List[str] = Field(default_factory=list)
    source_asset_id: Optional[str] = None
    project_id: Optional[str] = None
    output_count: int = Field(
        default=1,
        ge=MODEL_QUEUE_MAX_OUTPUTS_PER_RUN_MIN,
        le=MODEL_QUEUE_MAX_OUTPUTS_PER_RUN_MAX,
    )
    enhance: Optional[bool] = None
    prompt_policy: Optional[str] = None
    prompt_profile_key: Optional[str] = None
    system_prompt_override: Optional[str] = None
    image_guidance: Optional[StudioImageGuidanceInput] = None
    _uses_saved_image_inputs: bool = PrivateAttr(False)

    @model_validator(mode="before")
    @classmethod
    def normalize_legacy_web_payload_fields(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        merged = dict(data)
        if not merged.get("preset_text_values") and isinstance(merged.get("preset_inputs_json"), dict):
            merged["preset_text_values"] = merged["preset_inputs_json"]
        if not merged.get("preset_image_slots") and isinstance(merged.get("preset_slot_values_json"), dict):
            merged["preset_image_slots"] = merged["preset_slot_values_json"]
        if not merged.get("selected_system_prompt_ids") and isinstance(merged.get("system_prompt_ids"), list):
            merged["selected_system_prompt_ids"] = merged["system_prompt_ids"]
        return merged


class ValidateResponse(BaseModel):
    prompt_context: Dict[str, Any]
    validation: Dict[str, Any]
    preflight: Dict[str, Any]
    pricing_summary: Dict[str, Any] = Field(default_factory=dict)
    final_prompt: Optional[str] = None
    resolved_options: Dict[str, Any] = Field(default_factory=dict)
    warnings: List[str] = Field(default_factory=list)


class EnhancePreviewRequest(ValidateRequest):
    pass


class EnhancePreviewResponse(BaseModel):
    prompt_context: Dict[str, Any]
    enhancement: Dict[str, Any]
    validation: Dict[str, Any]
    raw_prompt: Optional[str] = None
    enhanced_prompt: Optional[str] = None
    final_prompt_used: Optional[str] = None
    image_analysis: Optional[Any] = None
    warnings: List[str] = Field(default_factory=list)
    enhancement_config: Optional[EnhancementConfigRecord] = None
    provider_kind: Optional[str] = None
    provider_label: Optional[str] = None
    provider_model_id: Optional[str] = None
    resolved_options: Dict[str, Any] = Field(default_factory=dict)


class JobSubmitRequest(ValidateRequest):
    pass


class FavoriteAssetRequest(BaseModel):
    favorited: bool = True


class ProjectUpsertRequest(BaseModel):
    name: str
    description: Optional[str] = None
    cover_asset_id: Optional[str] = None
    cover_reference_id: Optional[str] = None
    hidden_from_global_gallery: bool = False
    status: Optional[str] = None


class ProjectRecord(BaseModel):
    project_id: str
    name: str
    description: Optional[str] = None
    status: str = "active"
    cover_asset_id: Optional[str] = None
    cover_reference_id: Optional[str] = None
    hidden_from_global_gallery: bool = False
    cover_image_url: Optional[str] = None
    cover_thumb_url: Optional[str] = None
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class ProjectListResponse(BaseModel):
    items: List[ProjectRecord] = Field(default_factory=list)


class ReferenceMediaRegisterRequest(BaseModel):
    kind: str
    original_filename: Optional[str] = None
    stored_path: str
    mime_type: Optional[str] = None
    file_size_bytes: int
    sha256: str
    width: Optional[int] = None
    height: Optional[int] = None
    duration_seconds: Optional[float] = None
    thumb_path: Optional[str] = None
    poster_path: Optional[str] = None
    usage_count: int = 1
    last_used_at: Optional[str] = None
    metadata_json: Dict[str, Any] = Field(default_factory=dict)


class ReferenceMediaRecord(BaseModel):
    source: Literal["generated", "uploaded", "saved"] = "saved"
    reference_id: str
    kind: str
    status: str = "active"
    attached_project_ids: List[str] = Field(default_factory=list)
    original_filename: Optional[str] = None
    stored_path: str
    mime_type: Optional[str] = None
    file_size_bytes: int = 0
    sha256: str
    width: Optional[int] = None
    height: Optional[int] = None
    duration_seconds: Optional[float] = None
    thumb_path: Optional[str] = None
    poster_path: Optional[str] = None
    usage_count: int = 0
    last_used_at: Optional[str] = None
    metadata_json: Dict[str, Any] = Field(default_factory=dict)
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class ReferenceMediaListResponse(BaseModel):
    items: List[ReferenceMediaRecord] = Field(default_factory=list)
    limit: int = 0
    offset: int = 0


class JobRecord(BaseModel):
    job_id: str
    batch_id: str
    batch_index: int
    project_id: Optional[str] = None
    provider_task_id: Optional[str] = None
    status: str
    queued_at: Optional[str] = None
    started_at: Optional[str] = None
    finished_at: Optional[str] = None
    scheduler_attempts: int = 0
    last_polled_at: Optional[str] = None
    queue_position: Optional[int] = None
    model_key: str
    task_mode: Optional[str] = None
    source_asset_id: Optional[str] = None
    requested_preset_key: Optional[str] = None
    resolved_preset_key: Optional[str] = None
    preset_source: Optional[str] = None
    raw_prompt: Optional[str] = None
    enhanced_prompt: Optional[str] = None
    final_prompt_used: Optional[str] = None
    selected_system_prompt_ids_json: List[str] = Field(default_factory=list)
    selected_system_prompts_json: List[Dict[str, Any]] = Field(default_factory=list)
    resolved_system_prompt_json: Dict[str, Any] = Field(default_factory=dict)
    resolved_options_json: Dict[str, Any] = Field(default_factory=dict)
    normalized_request_json: Dict[str, Any] = Field(default_factory=dict)
    prompt_context_json: Dict[str, Any] = Field(default_factory=dict)
    validation_json: Dict[str, Any] = Field(default_factory=dict)
    preflight_json: Dict[str, Any] = Field(default_factory=dict)
    prepared_json: Dict[str, Any] = Field(default_factory=dict)
    submit_response_json: Dict[str, Any] = Field(default_factory=dict)
    final_status_json: Dict[str, Any] = Field(default_factory=dict)
    artifact_json: Dict[str, Any] = Field(default_factory=dict)
    error: Optional[str] = None
    dismissed: bool = False
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class BatchRecord(BaseModel):
    batch_id: str
    status: str
    model_key: str
    project_id: Optional[str] = None
    task_mode: Optional[str] = None
    requested_outputs: int
    queued_count: int = 0
    running_count: int = 0
    completed_count: int = 0
    failed_count: int = 0
    cancelled_count: int = 0
    source_asset_id: Optional[str] = None
    requested_preset_key: Optional[str] = None
    resolved_preset_key: Optional[str] = None
    preset_source: Optional[str] = None
    request_summary_json: Dict[str, Any] = Field(default_factory=dict)
    jobs: List[JobRecord] = Field(default_factory=list)
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class JobEventRecord(BaseModel):
    event_id: str
    job_id: str
    event_type: str
    payload_json: Dict[str, Any] = Field(default_factory=dict)
    created_at: Optional[str] = None


class AssetRecord(BaseModel):
    asset_id: str
    job_id: str
    project_id: Optional[str] = None
    provider_task_id: Optional[str] = None
    run_id: Optional[str] = None
    source_asset_id: Optional[str] = None
    generation_kind: Optional[str] = None
    favorited: bool = False
    favorited_at: Optional[str] = None
    dismissed: bool = False
    created_at: Optional[str] = None
    model_key: str
    status: str
    task_mode: Optional[str] = None
    prompt_summary: Optional[str] = None
    artifact_run_dir: Optional[str] = None
    manifest_path: Optional[str] = None
    run_json_path: Optional[str] = None
    hero_original_path: Optional[str] = None
    hero_web_path: Optional[str] = None
    hero_thumb_path: Optional[str] = None
    hero_poster_path: Optional[str] = None
    width: Optional[int] = None
    height: Optional[int] = None
    duration_seconds: Optional[float] = None
    remote_output_url: Optional[str] = None
    preset_key: Optional[str] = None
    preset_source: Optional[str] = None
    tags_json: List[str] = Field(default_factory=list)
    payload_json: Dict[str, Any] = Field(default_factory=dict)


class AssetListResponse(BaseModel):
    items: List[AssetRecord] = Field(default_factory=list)
    next_cursor: Optional[str] = None


class JobsListResponse(BaseModel):
    items: List[JobRecord] = Field(default_factory=list)


class JobEventsResponse(BaseModel):
    items: List[JobEventRecord] = Field(default_factory=list)


class BatchesListResponse(BaseModel):
    items: List[BatchRecord] = Field(default_factory=list)
    total: int = 0
    limit: int = 0
    offset: int = 0


class SubmitResponse(BaseModel):
    batch: BatchRecord
    jobs: List[JobRecord]
