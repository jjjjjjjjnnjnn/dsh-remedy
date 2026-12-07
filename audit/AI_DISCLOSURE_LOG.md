# AI Disclosure Log — dsh-remedy

Every non-human-authored module is tracked here. `SessionID` uniquely identifies the agent session.

| SessionID | Model | Date | Files | What was generated | Human check |
|---|---|---|---|---|---|
| `opencode-2026-11-09-dsh-remedy` | DeepSeek V4.1 Flash (opencode) | 2026-11-09 | `packages/core/src/*.ts`, `packages/plugin/src/*.ts`, `scripts/*.mjs`, `tests/**/*.ts` | P-0001 splitter, repair engine, stream wrapper, CLI, gates, fixtures | Fixtures extracted verbatim from session log; tests and gates verified |
| `agy-gemini-3.8-flash-high-2026-11-09` | Gemini 3.8 high (agy) | 2026-11-09 | `README*.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CHANGELOG.md`, `docs/copy/repo-metadata.json` | Outward repository documentation and metadata | Fact-checked against `docs/copy/facts/public-repo-facts.md` via `gate_copy.mjs` |
| `deepseek-v4.1-flash-eco-2026-11-10-dsh-remedy` | DeepSeek V4.1 Flash Eco (DSH) | 2026-11-10 | `packages/core/src/{verdict,toolcall-repair,registry}.ts`, `packages/plugin/src/repair-stream.ts` | P-0002 rescue integrity and P-0003 refusal observability | Negative controls and live probe artifacts verified |
| `opencode-2026-11-19-dsh-remedy-r72-r83` | DeepSeek V4.1 Flash (opencode) | 2026-11-19 | `packages/core/src/*.ts`, `packages/plugin/src/{repair-stream,session-scan,seams-command}.ts`, `tests/**/*.ts` | P-0036..P-0055 runtime/CLI fixes, fail-open neighbour contract, seams/reach telemetry | `pnpm run verify`, `gate.mjs --mutate`, desktop/Linux verification artifacts |
| `teamwork-2026-12-07-dsh-remedy-m4` | Claude / Teamwork M4 Implementer | 2026-12-07 | `scripts/*`, `audit/*`, `data/results/*`, `docs/copy/*`, `packages/core/src/registry.ts`, `tests/property/*`, `tests/governance/*` | Scripts consolidation, data/results & audit/copy pruning, `gate_quality.mjs`, tightened budgets, property & decoupled governance tests | Build, typecheck, unit/e2e/property/governance tests, and 7/7 `gate.mjs --mutate` |
