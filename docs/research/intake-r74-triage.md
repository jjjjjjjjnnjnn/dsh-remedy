# R74 intake triage — 2026-11-19 (Summary)

> Source: `data/results/intake-2026-11-19T07-00-00.000Z.json` (S-DSH / S-SELF / S-NPM / S-CENSUS answered; 125 files / 407 attempts / 0 unreadable).
> 65 new candidates bucketed by title across 9 buckets; 3 touching adjacent seams read in full. **Zero candidates landed on `llm/stream`, `agent/request-error`, `cli`, or `profile`; no new patch opened.**

## Bucket Distribution (65 total)

- **session (16)**: writer handles, cold resume, memory bounds (#13336 read in full -> empty user message after Continue causes strict gateways 400; out-of-seam writer defect -> `L-0053`).
- **preStepSubagent (12)**: third-party `agent/pre-step` & subagent routing (#13153 read in full -> unguarded `message.source.kind` in `dsh-repeat-tool-reminder`; out-of-seam -> `L-0052`).
- **other (12)**: provider/gateway/PTC reports; title-only.
- **known (7)**: already tracked (`#12741` -> P-0052, `#12348` -> P-0050, `#13611` -> P-0034, `#10115`, `#11189`, `#9503`, `#10406`).
- **streamClosed (5)**: `STREAM_CLOSED` / transport; absent in local corpus.
- **uiDesktop (5)**: UI rendering, LiveShare, Windows env; out-of-seam.
- **adapterMalformed (3)**: adapter-side (`#13637` read in full -> `content_filter` mapped to `PI_AI_ERROR`; dup of `L-0046` / P-0034 -> `L-0054`).
- **plugins (3)**: third-party plugin announcements.
- **performance (2)**: host git snapshot & lookup latency.
