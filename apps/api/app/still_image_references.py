"""Studio-only readiness rules for still-image video guidance."""
import re
from urllib.parse import parse_qs, urlparse


YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}
YOUTUBE_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


def _youtube_video_id(parsed) -> str:
    parts = parsed.path.removeprefix("/").removesuffix("/").split("/")
    if parsed.hostname == "youtu.be" and len(parts) == 1:
        return parts[0]
    if parts == ["watch"]:
        values = parse_qs(parsed.query, keep_blank_values=True).get("v", [])
        return values[0] if len(values) == 1 else ""
    if len(parts) == 2 and parts[0] in {"shorts", "embed", "live"}:
        return parts[1]
    return ""


def require_youtube_url(value: str) -> str:
    url = value.strip()
    parsed = urlparse(url)
    valid_host = parsed.hostname in YOUTUBE_HOSTS
    public_url = parsed.scheme in {"http", "https"} and parsed.username is None and parsed.password is None
    if not all((valid_host, public_url, YOUTUBE_ID.fullmatch(_youtube_video_id(parsed)))):
        raise ValueError("Use a public YouTube video link.")
    return url


def video_duration_from_asset(asset: dict):
    payload = asset.get("payload_json") or asset.get("payload") or {}
    if not isinstance(payload, dict):
        payload = {}
    for source in [asset, *(payload.get("outputs") or [])]:
        if not isinstance(source, dict):
            continue
        duration = source.get("duration_seconds")
        if duration is not None:
            return duration
    return None


def apply_still_reference_readiness(result: dict) -> dict:
    request = result.get("normalized_request") or {}
    if request.get("model_key") != "nano-banana-3":
        return result
    for video in request.get("videos") or []:
        issue = _video_readiness_issue(video)
        if issue:
            _append_readiness_issue(result, issue)
    return result


def _video_readiness_issue(video: dict):
    url = video.get("url") or ""
    if urlparse(url).hostname in YOUTUBE_HOSTS:
        try:
            require_youtube_url(url)
            return None
        except ValueError as exc:
            return "impossible_inputs", str(exc)
    if video.get("duration_seconds") is None:
        return "missing_inputs", "Choose a video with a verified duration of up to ten minutes."
    return None


def _append_readiness_issue(result: dict, issue: tuple[str, str]) -> None:
    collection, message = issue
    entry = {"field": "videos", "message": message}
    if collection == "impossible_inputs":
        entry["code"] = "invalid_video_reference"
        result["state"] = "invalid"
    elif result["state"] != "invalid":
        result["state"] = "needs_input"
    result[collection].append(entry)
