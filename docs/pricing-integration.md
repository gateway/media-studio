# Pricing Integration

Media Studio treats `kie-api` as the pricing source of truth. The web app should not duplicate model-specific pricing math except as an instant preview fallback while waiting for the server response.

## Runtime Contract

- `GET /media/pricing` returns the normalized KIE pricing snapshot.
- `POST /media/pricing/estimate` returns the canonical request estimate shown above Generate and persisted in batch/job pricing summaries.
- `POST /media/pricing/refresh` remains the manual admin refresh action. Subsequent server request estimates, preflight decisions and Graph estimates use the same active snapshot shown by `GET /media/pricing`, through the SDK's existing `PricingRegistry` override.
- `MEDIA_PRICING_CACHE_HOURS` controls the stale window for cached/resource pricing snapshots.
- `MEDIA_PRICING_REFRESH_ON_STARTUP=1` lets the API refresh stale pricing once during startup. Explicit `--startup-mode live` enables this check; verification mode disables it. Ordinary launch commands retain the configured setting, including explicit opt-outs.
- Reusing a verified instance with `--startup-mode live`, or through an ordinary launcher when API health confirms live submission and a configured KIE key and the effective startup refresh setting permits it, reads the active pricing snapshot and calls the existing admin refresh endpoint only when `is_stale` is true. Authenticated pricing reuse is limited to loopback API addresses and refuses redirects. Ordinary reuse respects explicit refresh opt-outs; verification/offline reuse does not refresh. A fresh snapshot causes no provider fetch; a failed check or refresh warns without blocking launch. Pricing-page coverage and stale warnings remain unchanged.
- `MEDIA_STUDIO_KIE_API_REPO_PATH` points Media Studio at the local `kie-api` checkout to load the newest registry, specs, pricing resources, and refresh code.

If live KIE pricing refresh fails, the API falls back to the bundled or cached snapshot and includes `refresh_error` plus a note in the response. Estimates continue to use that active fallback. The existing cache expiry and startup refresh behavior are unchanged; estimating does not fetch pricing or start a new cache. A missing active rule stays unknown, rather than silently using a different bundled price. Startup should not fail just because pricing refresh failed.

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

Studio retains the current request validation and estimate after submission while its inputs stay unchanged. Input changes, including output count, invalidate older responses and use the existing debounced preflight, even while an earlier request is submitting. Reloading restores draft inputs and requests a fresh validation; estimates are not persisted. Unpriced or invalid inputs keep their existing unavailable and validation states.

Input requirements disable Generate and appear directly in the Studio estimate footer. The existing message explains whether to add media, wait, or resolve conflicting inputs; it wraps above the actions and is available without hovering. Resolving the requirement resumes request validation and estimation. `Usage-based pricing` and `Estimate unavailable` remain pricing fallbacks for requests without input requirements.

The full-width row above the actions shows estimated credits on the left and **Estimated Price** with the currency total on the right. Usage-based currency totals retain their approximate marker and explanatory tooltip. Missing currency estimates display **Unavailable**, including credits-only estimates; no currency conversion is invented. The action reads **Generate**, changing to **Generating...** during submission.

Server estimates are canonical. The frontend helper `estimateFromPricingSnapshot(...)` exists only for instant local preview and testable UI fallbacks.

For GPT Image 2, the current KIE site-pricing snapshot exposes observed, non-authoritative planning estimates:

- `1K`: 6 credits / $0.03 per output
- `2K`: 10 credits / $0.05 per output
- `4K`: 16 credits / $0.08 per output

These rows are `observed_site_pricing`, not verified actual billed-credit reconciliation. Actual-vs-estimated billing reconciliation is a later slice.

GPT Image 2.6 Flare and Sunburst bill by actual token usage. With the companion SDK pricing update described below, the Studio request estimator uses KIE's published square-image output token estimates for explicit quality tiers and adds the provider's planning allowances for prompt text and reference images. Auto aspect uses the square estimate. Explicit non-square aspects, Auto quality, GIF and SVG display usage-based pricing. These estimates are approximate and may also appear in Graph Studio's existing run confirmation when its request inputs are known. [KIE GPT Image 2.6 pricing](https://kie.ai/gpt-image-2-6)

Refreshing the pricing catalog does not re-fetch the GPT 2.6 calculator table or market-page token rates: the SDK refresh carries the bundled token rules and their observation dates forward.

For video models, Media Studio passes request options to `/media/pricing/estimate` and treats the server response as canonical. The current KIE snapshot includes Kling 3.0 720P/1080P/4K mode pricing and Seedance 2.0 480p/720p/1080p pricing variants, including the Seedance with-video-input distinction.

## SDK delivery for 1.1.0

The pricing change was delivered to `gateway/kie-api` default branch `main` on November 27, 2026 through [PR #6](https://github.com/gateway/kie-api/pull/6), merge commit `284136515bc98e9e0ed1ce45283e7580dac18654`. Its tree `6953dd56a7c9a193a9db15d17909dda823f83751` exactly matches the reviewed implementation. [Post-merge library CI](https://github.com/gateway/kie-api/actions/runs/45960016231) and the Studio candidate's actual public-default fresh setup and fast-forward update checks passed without paid generation. Delivery uses Git source; no version bump, tag or PyPI upload was needed. Package version `0.2.0` alone cannot identify these pricing files.

Fresh onboarding clones the SDK repository’s default branch when no supported checkout exists. Existing installations reuse their selected checkout; startup can offer a fast-forward of its tracked branch. Dirty tracked files, another selected branch, update opt-outs or fetch/pull failures can leave an older revision in place. An already running API also needs to load the updated library. Record the selected checkout and commit rather than assuming a remote merge updated the installation. Hosted setup, quality and Assistant CI likewise select the library's default branch when no explicit `ref` is supplied.

The library delivery and fresh/default update gates are complete. Studio's December 5 hosted checks passed for application commit `72ece403`, including tests, the production build, browser smoke and static analysis. See the [1.1.0 release verification](releases/v1.1.0.md#before-release) for dated evidence and remaining acceptance limits. The Studio release changes have since merged into main; the linked release notes record the later post-merge checks and remaining platform limits.

For an explicitly approved candidate test, select an already available, isolated SDK checkout using `MEDIA_STUDIO_KIE_API_REPO_PATH` (or `KIE_ROOT`, which takes precedence). Select its revision with Git before setup and record `git rev-parse HEAD`. The Unix shared setup helper and cross-platform launcher already support those paths; native Windows onboarding uses `MEDIA_STUDIO_KIE_API_REPO_PATH`. Do not switch or overwrite a dirty SDK checkout. Disable launcher SDK updates with `MEDIA_STUDIO_UPDATE_KIE_API=never` during a pinned verification. This setting does not prevent Unix onboarding from updating the library: use the shared setup helper with the already selected checkout instead of rerunning full onboarding for a pinned check. No new release-ref selector is required.

Estimates are warning-only planning values. For 2.6, explicit quality with square or Auto aspect and supported still formats can yield a numeric estimate. Auto quality, explicit non-square aspect, GIF and SVG use the usage-based fallback. Prompt/reference allowances are approximate, guidance masks and markup are excluded from the ordinary reference allowance count, and actual provider token usage determines the final charge. Local checks do not prove live billing reconciliation.

Square-image planning guidance remains in the existing tooltip. The full-width estimate row uses the credits and Estimated Price layout described above. Missing-input guidance uses the same area and keeps Generate disabled until the required inputs are present.

On desktop, additional model settings appear directly in the composer when space permits; the remaining settings stay in Advanced settings. Resizing preserves their values, and changing the layout waits until an active field or picker interaction finishes.
