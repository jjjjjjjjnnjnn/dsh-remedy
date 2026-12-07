# Changelog

All notable changes to this project are documented here.
The format is based on Keep a Changelog, and this project adheres to Semantic Versioning.

## [0.5.1] - 2026-12-07

### Added
- Visual marketplace assets (`icon.svg`, `locale/en.json`, `locale/zh-CN.json`), `dsh.compatibility` (`0.2.2-rc.1`..`0.2.3-alpha.4`), and live playground homepage (`https://jjjjjjjjnnjnn.github.io/dsh-remedy/`) in `packages/plugin/package.json`.
- Recursive bundle-scoped `node_modules/` inspection in `packages/core/src/seams-fs.ts` (`scanProfile`) with `realpathSync` deduplication (`523` tests).

### Changed
- Measured dist footprint: core `71906` / `76000`, plugin `72450` / `76000` (`residency` `32061`, `cli` `40389`); `dsh-remedy@0.5.1` `30784 B` / `43` files / `106039 B` unpacked; `dsh-remedy-core@0.5.1` `25846 B` / `33` files / `88445 B` unpacked.

## [0.5.0] - 2026-12-07

### Added
- Property test suite covering 62 historical defects and 11 formal invariant families (`tests/property/`).
- Mechanized quality gate (`scripts/gate_quality.mjs`) and `tests/governance/mechanized-rules.test.ts`.
- Reproducible core microbenchmarks (`scripts/bench_core.mjs`) and decomposed V8/C++/OS floors.

### Changed
- Optimized hot paths in `closer.ts`, `reseal.ts`, `toolcall-repair.ts`, `json-split.ts`, `redact.ts`, `capability.ts`, `session-scan.ts`, `repair-stream.ts`, `session-log.ts`, and `seams-fs.ts` (100x+ speedups on non-trivial closer/reseal/capability/redact paths).
- Compacted source, scripts, audit, and docs by over 50% and tightened byte caps (`residency` 32061 / 35000, `cli` 40389 / 41500, `total` 72450 / 76000, `core` 71375 / 76000, `registry.js` 26848 / 30000).
- `dsh-remedy@0.5.0`: 30158 B compressed / 40 files / 104319 B unpacked; `dsh-remedy-core@0.5.0`: 25733 B compressed / 33 files / 87914 B unpacked.

### Fixed
- Resolved 4 formal-invariant counterexamples (`resealToolCallArguments` `Object.hasOwn`, `repairStream` `withdrawPending` for `resealed` entries, `decompressSessionLog` multi-frame start preservation, and offline `daily-reach --json` `releases` key) plus sandbox `os.tmpdir()` in `fixtures-sync.test.ts`.

### Notes
- 522 tests, 7 gates, 7/7 negative controls, `OK 8 fixture(s)` on Windows; cold-install acceptance passed from npm (`data/results/install-acceptance-2026-12-07T20-12-37.000Z.json`).

## [0.4.20] - 2026-11-19

### Added
- Build/host witness (`live-r72-2026-11-19T00-00-00.000Z.json`) and corpus-absence record (`live-absence-2026-11-19T00-00-00.000Z.json`) promoting all 54 patches to `verified`.
- Live desktop turn and DSH 0.2.2-rc.5 stability re-run, seam re-scan, hostile-neighbour re-verification, and negative-feedback triage.

### Changed
- Compacted engine registry (`registry.js` 61981 / 68000, core 97717 / 104000, plugin 81589 / 83000); no cap moved, no runtime behavior changed.

### Notes
- 447 tests, 6 gates, 6/6 negative controls, `OK 8 fixture(s)` on Windows and Linux; cold install passed.

## [0.4.19] - 2026-11-18

### Added
- **P-0053**: pass foreign/unreadable `llm/stream` chunks through (flush held tail once, switch stream to pass-through) instead of throwing `TypeError`; preserve downstream `finish{kind:'error'}` counting.
- **P-0054**: never borrow `remedy_unattributed` when `options.tools` already declares it (both `planRescue` and nameless `block-end` sites).

### Changed
- Added ADR 0002 codifying the ternary `llm/stream` contract (`pass-through`, `repaired`, or original failure).

### Notes
- 447 tests, 6 gates, 6/6 negative controls, `OK 8 fixture(s)` on Windows; probe pair `hostile-neighbours-2026-11-18T10-00-00.000Z.json` / `11-30-00.000Z.json`.

## [0.4.18] - 2026-11-17

### Added
- **P-0052**: count `completed_on_tool_call` in `scan` and print `TOOLCALL` finding (exit 1) in `explain` when a `completed` turn ends on a `tool-call` block (upstream #12741).

### Fixed
- Bound first-screen suite counts to version (`0.4.18: 420 tests`) and fixed patch-doc reproduction paths to resolve from repo commands instead of `.tmp/`.

## [0.4.17] - 2026-11-17

### Added
- **P-0047**: count `completed_without_answer` (reasoning-only `completed` turns, upstream #13169).
- **P-0048**: added `macos` CI verification job (`verify` + `--mutate`, CI criterion only).
- **P-0049**: verified fact-pack patch counts and changelog release coverage against `PATCHES`.
- **P-0050 / P-0051**: count `dropped_tools` on `resume`/`change` headers (upstream #12348) and report `DROPPED` findings (exit 1) in `explain`.

### Notes
- `dsh-remedy@0.4.17`: 38348 B compressed / 38 files / 125076 B unpacked. `dsh-remedy-core@0.4.17`: 41316 B compressed / 29 files / 133257 B unpacked.
- 51 patches (`9 verified`, `42 tested`); 405 tests, 6 gates on Windows; CLI 41560 / 42000, total 82462 / 83000, core 103663 / 104000, `registry.js` 64911 / 68000.

## [0.4.16] - 2026-11-16

### Added
- **P-0045**: listen on `agent/error` so preparation-time refusals (`UNSUPPORTED_REASONING_EFFORT`) are named once via shared `(turn, step, code)` key set; verified P-0011 retry seam with live journal.
- **P-0046**: governance checks ensuring `README.md` / `README.zh-CN.md` enumerate every registered patch and latest package sizes.

### Changed
- Moved P-0011, P-0013, P-0045 to `verified` (`9 verified`, `37 tested`); deduplicated `evidence`/`guards` in `registry.ts` (2 507 B saved); `dsh-remedy@0.4.16` 38654 B / 125107 B, `core` 40979 B / 133933 B.

## [0.4.15] - 2026-11-16

### Added
- **P-0044**: count `truncated_without_answer` in `scan` via `packages/core/src/answer.ts` (`tool-call` or non-whitespace `text` on final step).

### Changed
- Compacted `registry.ts` prose (R55: `registry.js` 63955 / 68000, core 99754 / 104000). `dsh-remedy@0.4.15` 38600 B / 124248 B, `core` 40675 B / 134256 B.

## [0.4.14] - 2026-11-16

### Fixed
- **P-0043**: extended `shipped-samples.test.ts` to match JSON-escaped home paths and bare usernames in `data/results/`, replacing leaked path in `bare-code-value.json` with `<home>` (`dsh-remedy@0.4.14` 38804 B / 124177 B, `core` 39878 B / 131758 B; 362 tests).

## [0.4.13] - 2026-11-15

### Added
- **P-0042**: `scan` tracks `refused_efforts` and `explain` prints `CONFLICT` (exit 1) when profile fixes a refused reasoning level; measured `agent/pre-step` `enter` (`prestep-enter-2026-11-15T17-55-00.000Z.json`).

### Changed
- Compacted CLI prose and updated runtime version reading from `runtime.json` (`dsh-remedy@0.4.13` 38762 B / 124050 B, `core` 39968 B / 131617 B; 361 tests).

## [0.4.12] - 2026-11-15

### Fixed
- **P-0041**: `isEntryPoint` now calls `realpath` on both sides so POSIX symlinked `bin` executes `main()`.
- **P-0040**: acceptance fixture count derived dynamically from `data/fixtures/toolcall-fusion/*.json` (`dsh-remedy@0.4.12` 39694 B / 126181 B, `core` 40118 B / 131670 B; 334 tests).

## [0.4.11] - 2026-11-15

### Added
- **P-0037**: restore one missing interior `]`/`}` delimiter (`closer.ts`) only when unique (`closed` counter).

### Fixed
- **P-0038**: redaction covers macOS/Linux `/Users/<name>`, `file:///Users/<name>`, and `--Users-…--` / `--home-…--` session keys.
- **P-0039**: portable `sessionRoot` (`DSH_SESSIONS` / `HOME` / `USERPROFILE`) across platforms (`dsh-remedy@0.4.11` 39631 B / 126185 B, `core` 40354 B / 131692 B).

## [0.4.10] - 2026-11-14

### Fixed
- **P-0036**: preserve proven call IDs per index across pure `tool-call-delta` streams; added numeric semver comparison and research comparison (`similar-projects-2026-11-14.md`). `dsh-remedy@0.4.10` 39183 B / 124916 B, `core` 40494 B / 130919 B.

## [0.4.9] - 2026-11-14

### Fixed & Added
- **P-0034**: count non-fusion `MALFORMED_RESPONSE` errors instead of marking stream `quiet` (upstream #11337).
- **P-0035**: validate `cordis.patch.yml` package `name:` entries against `exports` and built files (`dsh-remedy@0.4.9` 39335 B / 125349 B, `core` 40534 B / 130634 B).

## [0.4.8] - 2026-11-14

### Fixed & Changed
- **P-0033**: assign traceable `call_remedy_N` + `remedy_unattributed` to nameless/ID-less calls so V4 session logs stay resumable.
- **P-0032**: compacted `registry.ts` prose (`registry.js` 61509 -> 64937 / 68000); `dsh-remedy@0.4.8` 39378 B / 125434 B, `core` 39869 B / 128145 B.

## [0.4.7] - 2026-11-14

### Added
- **P-0031**: added `CORE_CAP` (104000) and `registry.js` cap (68000) to `scripts/lib/budgets.mjs` and `scripts/gate_size.mjs` (31 patches).

## [0.4.6] - 2026-11-14

### Added & Fixed
- **P-0029 / P-0030**: moved `fragmentFit()` attribution proof (`fits` / `foreign` / `unproven`) into `packages/core/src/attribute.ts`; added release-pointer and byte-budget drift guards (`dsh-remedy@0.4.6` 39877 B / 126519 B, `core` 39973 B / 127568 B).

## [0.4.5] - 2026-11-14

### Fixed & Added
- **P-0028**: replaced leaked home path in shipped `session-9045e2ec-seq-526.json` with `<home>` and added `tests/governance/shipped-samples.test.ts` (28 patches).

## [0.4.4] - 2026-11-13

### Fixed
- **P-0027**: route surplus fragments that fail the stream tool's `required` check to `remedy_unattributed` (`UNKNOWN_TOOL`) instead of calling the wrong tool (27 patches; total 82985 / 83000).

## [0.4.3] - 2026-11-13

### Changed
- Re-verified against DSH 0.2.2-rc.3 (`adaptation-0.4.2-on-0.2.2-rc.3-2026-11-13T19-55-00.000Z.json`) and recorded `BS-18` boundary on multi-tool fusion.

## [0.4.2] - 2026-11-13

### Fixed & Changed
- **P-0024 / P-0025 / P-0026**: added package READMEs to `manifest.json`, fixed `explain` unread-profile `unknown` state (exit 0), and unified release procedure into `docs/PUBLISH.md` (26 patches).

## [0.4.1] - 2026-11-13

### Fixed & Added
- **P-0021 / P-0022 / P-0023**: removed dead `./retry-listener` export, made `fixtures-sync.test.ts` check before writing, and required `docs/patches/P-NNNN-*.md` for every patch in `gate_registry` (23 patches).

## [0.4.0] - 2026-11-13

### Added & Fixed
- **P-0014..P-0020**: `explain` single-source coverage from `PATCHES`, `agent/pre-step` refusal measurement, Windows exit code advice, market-index provenance (`npm` vs `git`), and copy-channel fact-pack verification (20 patches).

## [0.3.8] - 2026-11-12

### Added & Changed
- **P-0011 / P-0012 / P-0013**: bounded `agent/request-error` retry contract (cache limit 256), split byte budgets by load path (`residency` / `cli` / `total`), named deterministic refusals (`preflight.ts`), and added `explain`.

## [0.3.7] - 2026-11-12

### Added
- **P-0010**: unified `cli-args.ts` `USAGE` string with `packages/plugin/README.md` (`cli-usage.test.ts`); verified 47-turn corpus replay and 300000-case stress test.

## [0.3.6] - 2026-11-11

### Added
- **P-0009**: windowed `scan --since` dates `session` header events by `createdAt` instead of marking them unreadable.

## [0.3.5] - 2026-11-11

### Added
- **P-0008**: added sixth gate `scripts/gate_size.mjs` enforcing per-file and total bundle byte caps (67908 / 68000 B).

## [0.3.4] - 2026-11-11

### Added
- **P-0006 / P-0007**: full turn census (`completed`, `max_tokens`, `aborted`, `error` codes) in `scan`, and stdin transport for large copy-channel requests.

## [0.3.3] - 2026-11-10

### Added
- **P-0004**: multi-frame zstd session scanning (`decompressSessionLog`), directory walks, `--since` filtering, and multi-shape Windows/encoded home-path redaction.

## [0.3.2] - 2026-11-10

### Added
- **P-0005**: unique bare-value member resealing (`reseal.ts`, optional `resealed` counter); split stream types and failure helpers.

## [0.3.1] - 2026-11-10

### Fixed
- Packed tarballs via `pnpm pack` and validated packed manifests in `scripts/publish_packages.mjs` to prevent `workspace:*` leaks (superseded 0.3.0).

## [0.3.0] - 2026-11-10

### Added & Fixed
- **P-0003**: added `refused` and `withdrawn` counters (`BS-12` closed); verified P-0002 and P-0003 on live host (`dsh-remedy` 22418 B / 74014 B).

## [0.2.0] - 2026-11-10

### Added & Fixed
- **P-0002**: atomic `pending` rescue at `finish`, tool-name consistency checks, `replayState` preservation, `maxCalls` stream cap, and sourcemap removal.

## [0.1.1] - 2026-11-10

### Fixed
- Bundled canonical `fixtures/` inside the published `dsh-remedy` tarball so `dsh-remedy verify` runs out of the box.
