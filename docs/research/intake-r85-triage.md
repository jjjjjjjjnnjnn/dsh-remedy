# R85 intake triage — 2026-11-21 (Summary)

> **Source**: `data/results/intake-2026-11-21T16-15-00.000Z.json` (S-DSH: 89 unique, 27 in `leads.md`, **62 new**; S-SELF: 4 bot PRs; S-NPM: 6 281 / 6 099, `latest` 0.4.20; S-CENSUS: 125 files / 407 attempts / 0 unreadable; S-REDDIT: `null`).
> **Result**: 1 external report reproduced (`#13983` -> P-0001); 0 new patches opened.

## 8-Bucket Triage (62 candidates, disjoint)
- **A (`llm/stream` / identity, 8)**: `#13983` reproduced locally via `live-external-fusion-2026-11-21T16-25-00.000Z.json` (colliding `index: 0` parallel `bash` calls glued into `Received arguments:`; both halves parse cleanly -> `patched (P-0001)`); `#13945` (`patched P-0033+P-0027`); `#13822` (`patched P-0047`); 5 out-of-seam/dup.
- **B (session write / unfinished call, 5)**: `#13790`, `#13916` -> out-of-seam (adapter / session persistence).
- **C (resume / capability drift, 14)**: `#12348` (`rejected (dup)` of P-0050); rest out-of-seam.
- **D (`STREAM_CLOSED` / retry, 9)**, **E (performance/UI, 8)**, **F (subagent/plugins, 11)**: `#12057`, `#12102` -> out-of-seam.
- **G (tool policy / `agent.inject`, 5)**: `#10877`, `#14003` -> out-of-seam.
- **H (already judged / dup, 2)**: `#13787`, `#13803` -> `rejected (out-of-seam / dup)`.
