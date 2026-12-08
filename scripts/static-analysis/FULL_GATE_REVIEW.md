# Dependency and duplication adoption

Dependency Cruiser 17.4.3 scans all JS/TS entry files under apps, scripts, ops,
tests and root configs, including type-only edges. Cycles, unexplained unresolved
imports and runtime production-to-test imports fail with no baseline waiver.
Next's `server-only` and `client-only` markers are recognized only in apps/web;
they are not globally exempt for operational scripts. External package internals
are not followed. Raw graph edges retain preCompilationOnly and dependency types.

jscpd 5.4.1 scans JS/TS, Python and CSS production/test corpora independently at
50 tokens, 5 lines, mild mode. The initial production baseline contains 286 pairs,
the same pairs measured by the earlier audit: both endpoint locations, matched
content and token/line metrics compare exactly equal. Test clones are informational
(555 pairs in the adoption scan).
Neither corpus's percentage is a pass/fail threshold. Corpus enumeration includes
new/untracked source files; dependencies, build output, declarations and runtime
data are excluded. Shell, PowerShell, templates and semantic duplication are not
measured. No embedding model or remote analysis is used.

Raw jscpd reports omit files below its token threshold from source totals. The
gate therefore runs each enumerated file individually with the same tool/options
and reconciles the aggregate source count with those results. These raw per-file
reports and excluded-file reasons are retained. This adds execution time but
prevents unexplained partial coverage from being accepted. The explicit 50 MB
file-size limit is also recorded in the command; larger source files require
review rather than silently becoming part of a verified corpus.

Clone identities canonicalize both file endpoints, the matched fragment and
normalized source context before/after each endpoint. Blank lines and CRLF line
endings do not affect identity. Full surrounding context is conservative: editing
a flagged file can require review of unchanged clones elsewhere in that file.
Renames, new files, replacement pairs, changed fragments and token growth cannot
inherit an exemption. Ambiguous identical identities fail closed. Ordinary lint
never rewrites a baseline. Refresh uses an explicit reason and is reviewed against
the raw pair endpoints, not aggregate totals.

The existing 286 pairs include repeated API handlers, graph executors, UI state
handling and styles already identified by the audit. Adoption retains their
behavior; this is debt acceptance, not a claim that every pair deserves an
abstraction. No application implementation is changed here. Refactoring remains
in the separately scoped tickets.

Guardian's cached checks allowed jscpd and flagged only Dependency Cruiser's
registry prepare script. Installation disabled lifecycle scripts. npm reports the
same 14 affected packages as ticket 03; this is not a security clearance.
The resolver dependency update changes enhanced-resolve 5.20.1 to 5.22.1 and
tapable 2.3.2 to 2.3.3; other pre-existing package versions remain unchanged.

## Ticket 09 process identification (2026-10-17)

The pure command matcher, Windows query text and JSON result parser now live in
`scripts/studio_process_identification.mjs`. Both executable scripts keep their
query execution, platform guards and process actions; the launcher's default root
stays local. The remaining shared execution scaffolding is intentional within
this ticket's boundary.

The explicit clone refresh preserves all 286 pairs: 281 fingerprints are identical,
four change only because launcher context changes, and the targeted pair shrinks.
The four context-only pairs retain byte-identical raw fragments, tokens and lines:

| Pair endpoints before → after | Tokens | Lines |
| --- | ---: | ---: |
| run_studio 57–71 → 64–78; web_app 52–66 unchanged | 91 | 15 |
| run_studio 292–304 → 253–265; web_app 105–117 unchanged | 69 | 13 |
| run_studio 488–497 / 500–509 → 449–458 / 461–470 | 75 | 10 |
| run_studio 630–649 / 671–690 → 591–610 / 632–651 | 195 | 20 |

The targeted run_studio 138–190 / stop_studio 95–147 pair becomes run_studio
141–159 / stop_studio 94–112: **236 → 95 tokens; 53 → 19 lines**. No additional
production pair or metric increase is accepted. Analyzer configuration, contract,
versions, exclusions and all other baselines remain unchanged.

Characterization used pure slices of each original script before rewiring (six
checks per script), then the same six checks against the shared helper:
`node --test scripts/studio_process_identification.test.mjs`. It covers root hints,
unrelated commands, Windows paths, exact query text, existing loose port parsing,
and malformed/valid JSON result behavior. Static-analysis CI runs this pure test.
Executable entrypoints are never imported; no process queries/actions or app data
are needed. Raw before/after analyzer reports and exact pair comparisons are
retained outside source; the final full gate remains authoritative.

## Ticket 10 recipe mapping (2026-10-17)

The first slice shares recipe record/draft fields within the existing server-only
`control-api.ts` owner. Record/draft key, label, status, source-kind coercion,
version and record-only metadata remain explicit. Snapshot assembly is unchanged.
ESLint measures both public mappers at CC **30 → 6**; the structured-field and
shared-field helpers measure **15** and **11**, with cognitive complexity zero.
The snapshot remains CC **94**, cognitive **31**. Only the two resolved mapper
complexity exemptions are removed: web findings **728 → 726**. No threshold,
analyzer contract, configuration, dependency or other web exemption changes.

Production clone pairs decrease **286 → 284**. These two recipe pairs are removed:

| Original control-api.ts endpoints | Tokens | Lines |
| --- | ---: | ---: |
| 386–395 / 431–440 | 120 | 10 |
| 401–423 / 445–467 | 123 | 23 |

Of the 284 retained pairs, 279 fingerprints are identical. Five change only
because `control-api.ts` context changes. Each raw fragment, endpoint source
slice, token count and line count is unchanged; exact endpoint movement is:

| Pair endpoints before → after | Tokens | Lines |
| --- | ---: | ---: |
| control-api-media 9–24; control-api 80–97 (both unchanged) | 101 | 16 |
| control-api 314–327 / 357–370 (unchanged) | 107 | 14 |
| control-api 479–485 / 627–633 → 460–466 / 608–614 | 52 | 7 |
| control-api 677–683 / 727–733 → 658–664 / 708–714 | 65 | 7 |
| control-api 1110–1115 / 1186–1191 → 1091–1096 / 1167–1172 | 50 | 6 |

No new clone fragment or metric growth is accepted. Python findings remain 543,
CSS findings 1,127, informational test clone pairs 555, and dependency violations
zero. Raw reports and exact identity comparisons are retained outside source.
An initial base scan overlapped editing during its slow coverage phase, producing
mixed-context fingerprints; those findings are discarded. Its raw jscpd report
was independently reconstructed against immutable `git show bdf8d5a` sources and
matched all 286 original baseline identities exactly. Final verification runs on
unchanged sources with the narrowly reviewed baseline updates.

Characterization runs the inspected `control-api-recipes.test.ts`,
`control-api-studio.test.ts` and `control-api-mappers.test.ts` through
`npm run test:web:focused`: 14 tests pass before and after extraction. Coverage
includes complete empty defaults, malformed scalar/structured fields, nullish
alias precedence and reference identity, exact ordered 14-request Studio and
19-request dashboard reads, and HTTP/network partial failures with successful
sections retained. Fetch is mocked; no services, app data, provider calls or local
pytest collection are used.

## Ticket 29: module-local control API mappers (2026-10-19)

Remove only export visibility from `mapModelRecord`,
`mapExternalLlmUsageRecord`, `mapExternalLlmUsageSummaryRecord`,
`mapReferenceMediaRecord`, `mapEnhancementConfigRecord` and
`mapQueueSettingsRecord` in `apps/web/lib/control-api.ts`. Repository-wide
symbol/import/re-export/test inspection finds only module-local callers for
these six helpers. Keep all bodies, callers, endpoint helpers, public record
types and test-consumed exports unchanged. Other export concentrations remain
backlog.

Knip 6.42.0 with the trial's configured default scan reports 134 → 128 unused
exports (control-api: 30 → 24), with exactly those six symbols removed and no
added findings. Six files, 83 types, one dependency, six unlisted references and
one duplicate-export group remain unchanged; both scans exit 1 for existing
findings. Production-mode findings are not used for removal decisions.

The initial full lint passes web, Python and CSS gates, then reports five clone
identity changes. Reconstructing the raw production clone report against
immutable `git show d35169c` source matches all 283 prior baseline pairs and
metrics. Every affected fragment is byte-identical before/after. Only the five
existing pairs containing control-api endpoints receive new context hashes and
IDs; the other 278 pairs, metrics, contract and baseline reason are unchanged.
No new clone debt is accepted.

The four existing control-api focused test files pass all 16 tests before and
after this visibility-only change; fetch is mocked. Web typechecking passes.
Final full lint verifies the reviewed identities. No application/runtime,
provider calls, local Python fixtures, data or settings are involved.

## Studio theming branch (2026-11-13)

The pre-reskin base 6ef94a0 reproduces the 262 tracked production clone
identities. On f4a3a71, the architecture gate reported 30 changed identities.
The raw report contained eight unmatched fragments in Studio CSS, Seedance
frame drag handling, attachment staging, thumbnail paths, launcher options and
the Graph image picker smoke. The refactor shares the corresponding behavior
and centralizes aspect-ratio parsing while preserving the gallery's accepted
separator. Moving fixture controls to the existing Studio test harness reduces
the screen coordinator from 2,749 to 2,452 lines against the 2,600-line cap.

All 240 candidate production pairs match the original file endpoints, raw
fragments, token counts, line counts and multiplicity. The 21 pairs still
reported by the architecture gate have byte-identical endpoint source lines
and changed surrounding context. The tracked baseline still contains the
original 262 records. Dependency Cruiser reports zero violations.

The focused web suite passed 131 tests. Offline Chromium returned the same
computed Studio option-grid and gallery icon styles across seven viewport
sizes, including the 767/768-pixel and 1,024-by-1,000-pixel layout boundaries.
Nine launcher tests passed against loopback HTTP stubs, and eleven startup
checks passed with mocked stores and workers.
