# R87 intake triage — 2026-11-25 (Summary)

> **Source**: `data/results/intake-2026-11-25T16-20-00.000Z.json` (S-DSH: 89 unique, 36 in `leads.md`, **53 new**; S-SELF: 4 bot PRs; S-NPM: 6 474 / 6 205, `latest` 0.4.20; S-CENSUS: 125 files / 407 attempts / 0 unreadable; S-REDDIT: `null`).
> **Host**: Installed `0.2.2-rc.5`; upstream `0.2.3-alpha.1/.2` prerelease (not auto-upgraded).
> **Result**: 1 external report reproduced as **correct refusal** (`#14168`); 0 new patches opened.

## 7-Bucket Triage (53 candidates, disjoint)
- **A (`llm/stream` / empty answers, 4)**:
  - **`#14168`** (split `ask_user_question` across 3 `function_call` items `{` / `"questions":[…]` / `}`): lone `{` and `{`+middle both rejected (`not-an-object-sequence`) in `live-external-refusal-2026-11-25T16-35-00.000Z.json`; cross-item stitching is forbidden guessing (P-0037) -> `rejected (no defect)`.
  - `#7123` -> `patched (P-0047)`; `#14188` (subagent `tool-call` final step) -> `patched (P-0052)` for main loop, out-of-seam for subagent.
- **B (`STREAM_CLOSED` / retry, 8)**: out-of-seam (`#14039`).
- **C (resume / write lease, 16)**: out-of-seam (`#14269` preset binding, `#14237` UI deadlock, `#14015` write lease, `#14076` `--temp` dir).
- **D (performance/UI, 7)**, **E (subagent/teams, 11, `#14280`)**, **F (tool policy, 5, `#14114`)**, **G (plugins/market, 2)**: all out-of-seam.
