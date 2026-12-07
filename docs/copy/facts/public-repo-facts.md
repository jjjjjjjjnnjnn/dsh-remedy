# Public repo facts — dsh-remedy

> Sole SSOT for numbers and claims in outward copy (LF-only, zero BOM).

## Identity

- Name: dsh-remedy — a resident repair layer for DeepSeek Harness.
- Package names: `dsh-remedy` (plugin), `dsh-remedy-core` (engine).
- Version: 0.5.1 (plugin), 0.5.1 (core). The packed plugin pins `"dsh-remedy-core": "0.5.1"`, while the source workspace keeps `workspace:*`.
- npm: `0.5.1` is published and is `latest` for both packages (`data/results/publish-2026-12-07T21-00-13.427Z.json`). `0.5.0` is the previous release.
- 0.5.1 ships 523 tests (Windows, 7 gates, 7/7 negative controls, `OK 8 fixture(s)`; marketplace icon/locale support and recursive DSH bundle seam scan on top of 0.5.0; 0.5.1 npm cold install `data/results/install-acceptance-2026-12-07T21-00-17.326Z.json`; 0.5.0 npm cold install `data/results/install-acceptance-2026-12-07T20-12-37.000Z.json`; 0.4.20 npm cold install `data/results/install-acceptance-2026-11-19T09-35-00.000Z.json`).
- 0.5.1 tarballs: plugin 30784 bytes compressed / 43 files / 106039 bytes unpacked (shasum `db0adfc13651fcb53f9d70607b32185afbb00ff2`); core 25846 bytes compressed / 33 files / 88445 bytes unpacked (shasum `790ae422963afe11a7d9cec15531b22fbb98a9fd`). Dist budgets: residency 32061 of 35000, cli 40389 of 41500, total 72450 of 76000, core 71906 of 76000, `registry.js` 26848 of 30000.
- Repository: https://github.com/jjjjjjjjnnjnn/dsh-remedy (public, created 2026-11-09).
- Independent project; not affiliated with DeepSeek. Language of code and CLI: English.

## Compatibility

- Node: >= 22.19 | pnpm 12.15.0 | DeepSeek Harness: >= 0.2.0-rc.1 < 0.3.0-0 (verified on DSH 0.2.2-rc.5, previously 0.2.2-rc.3 and 0.2.2-rc.1).

## The patch set, by seam (the shape of the project)

- The project is a patch set, not one wrapper. 55 patches are registered, each with its own evidence, guards and limits, and each declaring the seam it touches. The registry is `packages/core/src/registry.ts`; `dsh-remedy status` prints it and `dsh-remedy explain` answers which of them cover a failure class this host actually hits.
- Twelve patches sit on the resident `llm/stream` seam: P-0001 (split a proven fusion), P-0002 (a rescue must be provable, attributable and atomic), P-0003 (a refusal must be observable), P-0005 (reseal a bare member value or refuse it), P-0027 (a fragment dispatched under a name nobody proved), P-0030 (the proof reads the schema the host sends, and each repair books its own counts), P-0033 (a call with no identity never reaches the session log with an empty id), P-0034 (a stream that failed is never booked as a quiet one), P-0036 (a delta-only call keeps the id the stream proved), P-0037 (one dropped closing delimiter is restored only when the proof is unique), P-0053 (a chunk the wrapper cannot read is passed through instead of becoming its own exception), and P-0054 (the fallback name is not dispatched when the profile already owns it).
- One patch sits on the second resident seam, `agent/request-error`: P-0011 (the contract for who owns the decision, plus a bounded retry budget).
- Two patches name a failure on `agent/error`, the seam a refusal reaches when it is thrown before a stream exists: P-0013 (name the deterministic refusals instead of retrying them) and P-0045 (the preparation-time refusal never reached the seam P-0013 was mounted on).
- Thirteen patches live in the CLI half: P-0004 (scan fidelity and redaction shapes), P-0006 (the turn census), P-0009 (a session header is dated by createdAt), P-0010 (the usage text must match the binary), P-0016 (coverage is declared by the patch, not restated by the command), P-0025 (an unread profile is not a finding), P-0041 (the installed bin runs on POSIX instead of exiting 0 silently), P-0042 (a refused effort the profile still fixes becomes one CONFLICT line), P-0044 (a truncated turn now also says whether it answered anyone), P-0047 (a completed turn that answered nobody is counted too), P-0050 (a resume that drops a tool this session already called is counted), P-0051 (the same drop is now a finding from `explain`), and P-0052 (a completed turn that ends on the tool call the UI does not read is counted, and `explain` names it).
- Twenty-six patches are build-side, on `scripts`: P-0007, P-0008, P-0012, P-0014, P-0017, P-0018, P-0019, P-0020, P-0021, P-0022, P-0023, P-0024, P-0026, P-0028, P-0029, P-0031, P-0032, P-0035, P-0038, P-0039, P-0040, P-0043, P-0046, P-0048, P-0049, and P-0055.
- One patch is a measurement rather than a mount: P-0015 records what a rejected `agent/pre-step` decision does, so that a later patch can use that seam on measured ground.
- In this tree, 55 patches are `verified`. The other 0 are `tested`: none remain.

## Install and use

- Install into a DSH profile: `dsh plugin --profile <name> add dsh-remedy`.
- Embed as a library: `pnpm add dsh-remedy dsh-remedy-core`.
- CLI commands: `status`, `repair`, `scan`, `explain`, `seams`, `verify`; exit codes: 0 ok, 1 finding, 2 usage, 3 unavailable.
- Config defaults: `repair` true, `retryOnMalformed` 0, `maxCalls` 8, `journalPath` unset, `log` true.

## Limits (public wording may use these)

- Attribution stops at the assembled text; `max-tokens` truncation is not repaired.
- Synthetic ids (`<id>#remedy-N`) are traceability aids; English `Received arguments:` fallback only fires on English host errors.
- `BS-11`: adapter-closed block bookkeeping remains unmeasured; `retryOnMalformed` defaults to 0.
- Verification applies to recorded artifacts, not cached desktop builds.

## Numbers allowed in copy

0.4.4 04 07 12 13 14 16 17 18 21 23 24 25 26 27 28 29 30 31 32 33 34 36 37 38 39 40 41 42 43 44 45 46 47 48 50 51 54 56 58 62 70 71 72 78 81 87 88 94 100 104 115 123 132 144 175 218 233 256 290 293 329 334 361 362 376 388 393 397 399 405 438 447 472 507 522 539 550 604 634 657 844 942 1125 1253 1687 2026 2972 3086 3676 3812 4427 8124 8503 8633 10000 11337 11726 12000 12318 12347 12348 12741 12819 13169 13211 13237 13797 14000 19569 20518 22418 23000 25509 25733 26551 26848 27925 28000 28204 30000 30158 31773 32061 32767 33091 33530 35000 35509 35898 36392 36666 36906 36928 38348 38394 38600 38654 38762 38804 39183 39335 39378 39631 39632 39694 39869 39877 39878 39968 39973 40118 40354 40389 40494 40504 40534 40675 40796 40902 40979 41223 41316 41362 41425 41494 41500 41510 41515 41551 41560 41595 41623 41926 41957 41962 42000 44000 61509 61981 63955 64911 64933 64937 64993 66303 67426 67710 67850 67883 67903 67908 67925 67991 67997 68000 70389 71375 72450 74014 76000 81589 82462 82717 82856 82864 82872 82877 82913 82919 82957 82985 83000 83461 87914 97717 98247 98824 99754 100190 100304 101313 101597 103544 103649 103663 103702 103724 103790 104000 104319 105353 117750 119744 119866 121801 123830 124050 124177 124248 124916 125076 125107 125349 125434 125711 126181 126185 126519 127568 128145 129511 130634 130919 131617 131670 131692 131758 132371 133257 133933 134256 300000 600000
