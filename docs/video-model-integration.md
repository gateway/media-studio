# Seedance 2.6 and HappyWan integration

Implemented against the read-only KIE SDK v0.4.0 contracts on 22 December 2026. No dependency, schema, configuration, provider transport or saved workflow format changes.

Studio exposes Seedance 2.6 and one HappyWan family entry. HappyWan's resolution menu labels the billed tier: 480p/720p/1080p select Standard, and 4K automatically selects the real `happywan-prime` model key. Explicit Prime resolution choices permit 720p comparisons and retain restored manual Prime requests. HDR appears only at 4K. Downshifting to Standard or explicit lower-resolution Prime clears unsupported cinema aspect ratios and HDR. Selecting 4K changes MOV to MP4, and the menu filters invalid format/ratio choices. Valid ranged durations, including a five-second selection, survive every tier/resolution switch. New selections start at 720p; saved explicit resolutions remain intact. The UI picker values are decoded locally and never become provider options.

Both families reuse the existing frame/reference composer and ordered reference records. HappyWan accepts an end frame alone; Seedance requires a start frame. Both reject mixed frames and references. HappyWan prompt references use Image1, Video1 and Audio1. SDK validation continues to own detailed media limits and task-dependent restrictions.

Graph exposes distinct `model.kie.seedance_2_6`, `model.kie.happywan` and `model.kie.happywan_prime` identities, with SDK option sets, 720p defaults, frame/reference ports, reference roles, reference-to-video execution, and optional last-frame output. Prime HDR is visible only for 4K. Editing the Prime resolution down from 4K clears hidden HDR and UHD/DCI choices through the existing graph field update owner, including batched field updates. Selecting 4K changes MOV to MP4; the existing field renderer filters MOV at 4K and UHD/DCI below 4K. Existing workflow identities are preserved.

Graph family grouping and automatic Standard/Prime switching are deferred. The existing generic graph field callback (`components/graph-studio/types.ts`, `onFieldChange`) updates fields only. Model identity and SDK routing come from the fixed definition source in `app/graph/registry.py` and `app/graph/executors/kie_model.py`. Safely replacing an identity while preserving saved fields, connected edges, output/cache ownership and undo is beyond an existing option control; adding a synthetic provider tier option would violate the requested contract. Use the explicit Standard or Prime node for now. Standard does not offer unsupported 4K.

Studio estimates read the exact selected model's active snapshot rates. New model pricing includes output seconds plus rounded aggregate reference-video seconds, with SDK input/output rate distinctions, Prime HDR tiers and automatic-duration budgets. Missing duration metadata budgets 30 input seconds for Seedance or 45 for HappyWan, matching SDK policy. Missing rates return unknown. Graph estimates continue through the SDK request estimator, retaining connected video metadata and roles. No rate is invented or copied into configuration.

Five-second tier pricing was verified in Studio and Graph Studio, including the separate Standard and Prime Graph nodes. For five seconds without reference-video input, the active SDK snapshot gives these HappyWan estimates:

| Selection | Saved SDK key | Credits | USD |
| --- | --- | ---: | ---: |
| 720p Standard | `happywan` | 100 | $0.50 |
| 720p Prime | `happywan-prime` | 140 | $0.70 |
| 4K Prime, SDR | `happywan-prime` | 510 | $2.55 |

These are non-paid estimates, not generation proof. Reference-video charges are additional; automatic duration uses the SDK maximum-duration budget. Studio groups the family in its model picker, while Graph uses the verified separate model nodes described above.


The focused web suite covers these repository-relative paths:

- `apps/web/lib/studio-new-video-models.test.ts`
- `apps/web/lib/seedance-model.test.ts`
- `apps/web/lib/studio-pricing.test.ts`
- `apps/web/lib/studio-model-support.test.ts`
- `apps/web/components/studio/studio-seedance-inputs.test.tsx`
- `apps/web/hooks/studio/use-studio-composer-core.test.tsx`
- `apps/web/components/graph-studio/hooks/use-graph-node-field-layout.test.tsx`
- `apps/web/components/graph-studio/graph-node-field.test.tsx`

Run from the repository root:

```sh
MEDIA_STUDIO_TEST_CACHE="$(mktemp -d)" npm --workspace apps/web run test -- \
  lib/studio-new-video-models.test.ts \
  lib/seedance-model.test.ts \
  lib/studio-pricing.test.ts \
  lib/studio-model-support.test.ts \
  components/studio/studio-seedance-inputs.test.tsx \
  hooks/studio/use-studio-composer-core.test.tsx \
  components/graph-studio/hooks/use-graph-node-field-layout.test.tsx \
  components/graph-studio/graph-node-field.test.tsx
```

Run `scripts/test_video_model_contracts.py` directly with the established SDK Python interpreter; it mocks provider/storage imports and does not collect the database-creating pytest conftest. TypeScript uses `--incremental false` for a read-only check.

Verification covers focused web and database-free backend contracts, non-paid estimates in Studio and Graph Studio, and browser checks of separate Graph model nodes. Provider generation proof is separate. No database fixtures, paid runs, uploads or generation are required for the checks above.
