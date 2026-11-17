# Pricing Integration

Media Studio treats `kie-api` as the pricing source of truth. The web app should not duplicate model-specific pricing math except as an instant preview fallback while waiting for the server response.

## Runtime Contract

- `GET /media/pricing` returns the normalized KIE pricing snapshot.
- `POST /media/pricing/estimate` returns the canonical request estimate used by the Generate button and persisted batch/job pricing summaries.
- `POST /media/pricing/refresh` remains the manual admin refresh action.
- `MEDIA_PRICING_CACHE_HOURS` controls the stale window for cached/resource pricing snapshots.
- `MEDIA_PRICING_REFRESH_ON_STARTUP=1` lets the API refresh stale pricing once during startup.
- `MEDIA_STUDIO_KIE_API_REPO_PATH` points Media Studio at the local `kie-api` checkout to load the newest registry, specs, pricing resources, and refresh code.

If live KIE pricing refresh fails, the API falls back to the bundled or cached snapshot and includes `refresh_error` plus a note in the response. Startup should not fail just because pricing refresh failed.

## Coverage Metadata

Media Studio passes through additive KIE metadata:

- `priced_model_keys`: supported model keys with a pricing rule.
- `missing_model_keys`: supported model keys without a pricing rule.
- `unmapped_source_rows`: KIE pricing rows that looked relevant to supported models but were not safely mapped.
- `is_stale`: whether the current snapshot is outside the configured freshness window.

The `/pricing` admin page surfaces these as operator warnings. This is intentionally visible because a new model should not silently appear without pricing coverage.

## Pricing Page

The catalog overview shows status, available credits, refresh time, and model coverage. Each model row shows the billing unit and base credits/USD. Expand a row for one- and two-output examples alongside option adjustments, notes, and model/source details. Missing rates remain unavailable; a per-second base rate is never presented as a complete output price without a scenario.

Examples use the existing `estimateFromPricingSnapshot(...)` preview helper and the same bounded scenario selection: up to three option dimensions, two choices per dimension, and six combinations. They do not replace canonical request estimates. Both USD and credit totals are calculated before display rounding. Refresh pricing remains an explicit action, and recorded token usage remains separate below the catalog.

## Estimate Rules

Server estimates are canonical. The frontend helper `estimateFromPricingSnapshot(...)` exists only for instant local preview and testable UI fallbacks.

For GPT Image 2, the current KIE site-pricing snapshot exposes observed, non-authoritative planning estimates:

- `1K`: 6 credits / $0.03 per output
- `2K`: 10 credits / $0.05 per output
- `4K`: 16 credits / $0.08 per output

These rows are `observed_site_pricing`, not verified actual billed-credit reconciliation. Actual-vs-estimated billing reconciliation is a later slice.

GPT Image 2.6 Flare and Sunburst bill by actual token usage. The Studio request estimator uses KIE's published square-image output token estimates for explicit quality tiers and adds the provider's planning allowances for prompt text and reference images. Auto aspect uses the square estimate. Explicit non-square aspects, Auto quality, GIF and SVG display usage-based pricing. These estimates are approximate and may also appear in Graph Studio's existing run confirmation when its request inputs are known. [KIE GPT Image 2.6 pricing](https://kie.ai/gpt-image-2-6)

For video models, Media Studio passes request options to `/media/pricing/estimate` and treats the server response as canonical. The current KIE snapshot includes Kling 3.0 720P/1080P/4K mode pricing and Seedance 2.0 480p/720p/1080p pricing variants, including the Seedance with-video-input distinction.
