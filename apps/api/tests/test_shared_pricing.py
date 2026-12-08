"""Prove admin refresh and canonical estimates use the same SDK snapshot."""
from datetime import datetime, timedelta, timezone
import importlib

import pytest


@pytest.fixture(params=["nano-banana-2", "gpt-image-2-6-sunburst-text-to-image"])
def refreshed_pricing(app_modules, monkeypatch, request):
    adapter = app_modules["main"].kie_adapter
    sdk = adapter.get_kie_module()
    raw = {"model_key": request.param, "prompt": "A ceramic mug."}
    bundled = adapter.estimate_request_cost(raw)
    snapshot = sdk.registry.loader.load_latest_pricing_snapshot().model_copy(deep=True)
    snapshot.version = "shared-refresh-regression"
    snapshot.label = "Refreshed rates"
    snapshot.released_on = datetime.now(timezone.utc).isoformat()
    snapshot.notes = ["Observed planning prices; actual usage may differ."]
    rule = next(rule for rule in snapshot.rules if rule.model_key == request.param)
    if rule.billing_unit == "million_tokens":
        rule.token_rates["image_output"].credits *= 2
        rule.token_rates["image_output"].usd *= 2
    else:
        rule.base_credits *= 2
        rule.base_cost_usd *= 2
    refresh = importlib.import_module("kie_api.services.pricing_refresh")
    monkeypatch.setattr(refresh, "fetch_site_pricing_catalog", lambda: object())
    monkeypatch.setattr(refresh, "build_supported_model_snapshot", lambda capture: snapshot)
    return adapter, raw, bundled, snapshot, refresh


@pytest.fixture
def active_pricing(client, refreshed_pricing):
    response = client.post("/media/pricing/refresh")
    assert response.status_code == 200, response.text
    adapter, raw, bundled, snapshot, refresh = refreshed_pricing
    return adapter, raw, bundled, snapshot, adapter.estimate_request_cost(raw)


def test_refresh_updates_adapter_rates(active_pricing):
    adapter, raw, bundled, snapshot, estimate = active_pricing
    assert estimate["estimated_credits"] > bundled["estimated_credits"]
    assert estimate["estimated_cost_usd"] > bundled["estimated_cost_usd"]
    assert estimate["pricing_version"] == snapshot.version
    assert estimate["pricing_source_kind"] == snapshot.source_kind
    assert estimate["assumptions"][0] == snapshot.notes[0]
    assert estimate["has_numeric_estimate"] and not estimate["is_authoritative"]


def test_refresh_preserves_display_and_estimate_authority(client, active_pricing):
    adapter, raw, bundled, snapshot, estimate = active_pricing
    displayed = client.get("/media/pricing").json()
    assert displayed["version"] == estimate["pricing_version"]
    assert displayed["cache_status"] == "refreshed_live"
    assert not displayed["is_authoritative"]
    assert not estimate["is_known"]


def test_refresh_updates_raw_and_validated_preflight(active_pricing):
    adapter, raw, bundled, snapshot, estimate = active_pricing
    for request in (raw, adapter.validate_request(raw)):
        preflight = adapter.run_preflight(request)
        assert preflight["estimated_cost"] == estimate
        assert preflight["can_submit"]


def test_refresh_updates_api_output_scaling(client, active_pricing):
    adapter, raw, bundled, snapshot, estimate = active_pricing
    response = client.post("/media/pricing/estimate", json={**raw, "output_count": 3})
    assert response.status_code == 200, response.text
    summary = response.json()["pricing_summary"]
    assert summary["pricing_version"] == snapshot.version
    assert summary["per_output"]["estimated_credits"] == pytest.approx(estimate["estimated_credits"])
    assert summary["total"]["estimated_credits"] == pytest.approx(3 * estimate["estimated_credits"])
    assert not summary["is_authoritative"] and not summary["has_unknown_pricing"]


def test_refresh_updates_graph_output_scaling(client, active_pricing):
    adapter, raw, bundled, snapshot, estimate = active_pricing
    from app.graph.registry import registry
    definition = next(d for d in registry.list_definitions(refresh=True) if d.source.get("model_key") == raw["model_key"])
    response = client.post("/media/graph/estimate", json={
        "schema_version": 1, "name": "Shared refreshed prices",
        "nodes": [{"id": "image", "type": definition.type, "position": {"x": 0, "y": 0},
                   "fields": {"prompt": raw["prompt"], "resolution": "1K", "quality": "medium", "output_count": 3}}],
        "edges": [],
    })
    assert response.status_code == 200, response.text
    graph_summary = response.json()["nodes"]["image"]["pricing_summary"]
    assert graph_summary["pricing_version"] == snapshot.version
    assert graph_summary["per_output"]["estimated_credits"] == pytest.approx(estimate["estimated_credits"])
    assert graph_summary["total"]["estimated_credits"] == pytest.approx(3 * estimate["estimated_credits"])


def test_failed_refresh_keeps_active_stale_rates_and_ttl_falls_back(refreshed_pricing, monkeypatch):
    adapter, raw, bundled, snapshot, refresh = refreshed_pricing
    snapshot.released_on = "2000-01-01T00:00:00+00:00"
    adapter.refresh_pricing_snapshot()
    expected = adapter.estimate_request_cost(raw)
    def unavailable():
        raise RuntimeError("offline refresh")
    monkeypatch.setattr(refresh, "fetch_site_pricing_catalog", unavailable)
    fallback = adapter.refresh_pricing_snapshot_if_stale()
    assert fallback["is_stale"] and fallback["refresh_error"] == "offline refresh"
    assert fallback["version"] == snapshot.version
    assert adapter.estimate_request_cost(raw) == expected
    assert adapter.run_preflight(raw)["estimated_cost"] == expected
    monkeypatch.setattr(adapter, "_pricing_snapshot_cache_expires_at", datetime.now(timezone.utc) - timedelta(seconds=1))
    assert adapter.estimate_request_cost(raw) == bundled
    assert adapter.pricing_snapshot()["cache_status"] == "resource_snapshot"


def test_missing_active_rule_stays_unknown_instead_of_using_bundled_price(refreshed_pricing):
    adapter, raw, _, snapshot, _ = refreshed_pricing
    snapshot.rules = [rule for rule in snapshot.rules if rule.model_key != raw["model_key"]]
    adapter.refresh_pricing_snapshot()
    for estimate in (adapter.estimate_request_cost(raw), adapter.run_preflight(raw)["estimated_cost"]):
        assert estimate["pricing_version"] == snapshot.version
        assert estimate["pricing_status"] == "unknown"
        assert not estimate["has_numeric_estimate"] and not estimate["is_known"]
        assert estimate["estimated_credits"] is None


def test_unavailable_snapshot_does_not_silently_use_sdk_resource(app_modules, monkeypatch):
    adapter = app_modules["main"].kie_adapter
    loader = adapter.get_kie_module().registry.loader
    def unavailable():
        raise RuntimeError("resource unavailable")
    monkeypatch.setattr(loader, "load_latest_pricing_snapshot", unavailable)
    estimate = adapter.estimate_request_cost({"model_key": "nano-banana-2", "prompt": "A mug."})
    assert estimate["pricing_version"] == "unavailable"
    assert estimate["pricing_source_kind"] == "unavailable"
    assert not estimate["has_numeric_estimate"]


@pytest.mark.parametrize("options", [{"quality": "auto"}, {"aspect_ratio": "16:9"}, {"output_format": "gif"}, {"output_format": "svg"}])
def test_refreshed_token_rates_keep_unsupported_usage_estimates_empty(app_modules, monkeypatch, options):
    adapter = app_modules["main"].kie_adapter
    snapshot = adapter.pricing_snapshot()
    snapshot["version"] = "active-usage-fallback"
    monkeypatch.setattr(adapter, "pricing_snapshot", lambda force_refresh=False: snapshot)
    raw = {"model_key": "gpt-image-2-6-sunburst-text-to-image", "prompt": "A mug.", "options": options}
    estimate = adapter.estimate_request_cost(raw)
    assert estimate["pricing_version"] == snapshot["version"]
    assert estimate["billing_unit"] == "million_tokens"
    assert estimate["pricing_status"] != "unknown"
    assert not estimate["has_numeric_estimate"]
    assert estimate["estimated_credits"] is None


@pytest.fixture
def changing_snapshot(app_modules, monkeypatch):
    adapter = app_modules["main"].kie_adapter
    from app.pricing import normalize_pricing_snapshot
    snapshot = adapter.get_kie_module().registry.loader.load_latest_pricing_snapshot().model_dump(mode="json")
    snapshot["version"] = "snapshot-A"
    rule = next(rule for rule in snapshot["rules"] if rule["model_key"] == "kling-2.6-t2v")
    rule.update(billing_unit="second", base_credits=10.0, base_cost_usd=0.05, multipliers={"duration": {"5": 5.0}})
    first = normalize_pricing_snapshot(snapshot)
    import copy
    second = copy.deepcopy(first)
    second["version"] = "snapshot-B"
    next(rule for rule in second["rules"] if rule["model_key"] == "kling-2.6-t2v")["base_credits"] = 20.0
    from app.graph.registry import registry
    registry.definitions_by_type()
    calls = []
    def changing(force_refresh=False):
        calls.append(True)
        return first if len(calls) == 1 else second
    monkeypatch.setattr(adapter, "pricing_snapshot", changing)
    return adapter, calls, first, second


def test_duration_fallback_uses_captured_snapshot(changing_snapshot):
    adapter, calls, first, second = changing_snapshot
    estimate = adapter.estimate_request_cost({"model_key": "kling-2.6-t2v", "prompt": "A mug.", "options": {"duration": 5}})
    assert estimate["pricing_version"] == "snapshot-A"
    assert estimate["estimated_credits"] == pytest.approx(50.0)
    assert len(calls) == 1


def test_graph_nodes_use_response_snapshot(client, changing_snapshot):
    adapter, calls, first, second = changing_snapshot
    response = client.post("/media/graph/estimate", json={
        "schema_version": 1, "name": "Refresh during graph estimate",
        "nodes": [{"id": name, "type": "model.kie.kling_2_6_t2v", "position": {"x": 0, "y": 0},
                   "fields": {"prompt": "A mug.", "duration": 5}} for name in ("one", "two")], "edges": [],
    })
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["pricing_summary"]["pricing_version"] == "snapshot-A"
    for node in result["nodes"].values():
        assert node["pricing_summary"]["pricing_version"] == "snapshot-A"
        assert node["pricing_summary"]["total"]["estimated_credits"] == pytest.approx(50.0)
    assert len(calls) == 1



def test_api_duration_retry_uses_preflight_snapshot(client, changing_snapshot):
    adapter, calls, first, second = changing_snapshot
    for snapshot, credits in ((first, 10.0), (second, 20.0)):
        rule = next(rule for rule in snapshot["rules"] if rule["model_key"] == "kling-3.0-motion")
        rule.update(base_credits=credits, base_cost_usd=credits * 0.005, multipliers={"duration": {"6": 6.0}})
    response = client.post("/media/pricing/estimate", json={
        "model_key": "kling-3.0-motion", "task_mode": "motion_control", "prompt": "Match the driving video.",
        "images": [{"url": "https://tempfile.redpandaai.co/source.png", "source": "remote"}],
        "videos": [{"url": "https://tempfile.redpandaai.co/driving.mp4", "source": "remote", "duration_seconds": 5.1}],
        "options": {"character_orientation": "video", "mode": "720p"}, "output_count": 3,
    })
    assert response.status_code == 200, response.text
    summary = response.json()["pricing_summary"]
    assert summary["pricing_version"] == "snapshot-A"
    assert summary["total"]["estimated_credits"] == pytest.approx(180.0)
    assert len(calls) == 1
