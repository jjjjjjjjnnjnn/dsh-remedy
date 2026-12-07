/**
 * The patch registry: canonical list of defects (`docs/patches/` holds full prose).
 * Rules enforced by `scripts/gate_registry.mjs`.
 */

import type { PatchRecord, PatchSeverity } from './types.js'

const DOC = (s: string) => `docs/patches/${s}.md`
const RES = (s: string) => `data/results/${s}.json`
const FIX = (s: string) => `data/fixtures/toolcall-fusion/${s}.json`
const UNIT = (s: string) => `tests/unit/${s}.test.ts`
const GOV = (s: string) => `tests/governance/${s}.test.ts`
const E2E = (s: string) => `tests/e2e/${s}.test.ts`
const SCR = (s: string) => `scripts/${s}.mjs`
const CORE = (s: string) => `packages/core/src/${s}`
const PLUG = (s: string) => `packages/plugin/src/${s}`

const LIVE_NEIGHBOURS = RES('live-neighbours-2026-11-18T20-00-00.000Z')
const LIVE_REPAIRS = RES('live-repairs-2026-11-18T20-00-00.000Z')
const LIVE_CENSUS = RES('live-census-2026-11-18T22-00-00.000Z')
const LIVE_IDENTITY = RES('live-identity-2026-11-18T22-40-00.000Z')
const LIVE_R72 = RES('live-r72-2026-11-19T00-00-00.000Z')
const LIVE_REACH = RES('live-reach-2026-11-20T09-10-00.000Z')
const LIVE_LINUX = RES('live-linux-2026-11-15T10-00-00.000Z')
const LIVE_REQ_ERR = RES('live-request-error-2026-11-16T15-10-00.000Z')
const PLUG_README = 'packages/plugin/README.md'
const CORE_README = 'packages/core/README.md'
const FAIL_OPEN_LIMITS = [
  'fail-open stream reads quiet: foreign chunk moves no counter',
  'only fields read by wrapper are checked',
  'neighbour mutating chunks or returning its own stream is out of scope',
]

const r = (
  id: string,
  title: string,
  symptom: string,
  rootCause: string,
  surface: string,
  severity: PatchSeverity,
  evidence: readonly string[],
  guards: readonly string[],
  limits: readonly string[],
  failureClasses?: readonly string[],
  switchKey?: string,
): PatchRecord => ({
  id,
  title,
  symptom,
  rootCause,
  surface,
  status: 'verified',
  severity,
  evidence,
  guards,
  limits,
  ...(failureClasses === undefined ? {} : { failureClasses }),
  ...(switchKey === undefined ? {} : { switchKey }),
})

const d = (
  id: string,
  title: string,
  doc: string,
  surface: string,
  severity: PatchSeverity,
  evidence: readonly string[],
  guards: readonly string[],
): PatchRecord =>
  r(id, title, title, `mechanism: ${DOC(doc)}`, surface, severity, evidence, guards, [`limits: ${DOC(doc)}`])

export const PATCHES: readonly PatchRecord[] = [
  r(
    'P-0001',
    'Split fused tool-call arguments into separate calls',
    'tool call fails with Unexpected non-whitespace character after JSON on glued calls',
    'parseToolCallArguments throws MALFORMED_RESPONSE and agent loop re-throws it',
    'llm/stream',
    'critical',
    [
      FIX('session-9045e2ec-seq-526'),
      FIX('valid-two-calls'),
      RES('live-2026-11-09T17-00-00.000Z'),
      RES('live-desktop-2026-11-09T19-10-00.000Z'),
      RES('live-2026-11-12T06-00-00.000Z'),
      RES('patch-registry-2026-11-09T16-40-00.000Z'),
      RES('live-2026-11-12T12-20-00.000Z'),
      RES('malformed-replay-2026-11-12T11-30-00.000Z'),
      RES('stress-repair-2026-11-12T12-10-00.000Z'),
    ],
    [UNIT('json-split'), UNIT('toolcall-repair'), UNIT('repair-stream'), UNIT('plugin-mount'), UNIT('session-log'), SCR('gate_registry'), SCR('record')],
    ['refuses max-tokens cuts', 'does not fix upstream relay', 'first call keeps original id'],
    ['MALFORMED_RESPONSE'],
    'repair',
  ),
  r(
    'P-0002',
    'A rescue must be provable, attributable and atomic',
    'split call could run under empty/wrong name or commit before later block failed',
    'block-end repairs committed eagerly without stream atomicity or replayState',
    'llm/stream',
    'major',
    [DOC('P-0002-rescue-integrity'), FIX('session-9045e2ec-seq-526'), RES('live-2026-11-10T14-45-00.000Z')],
    [UNIT('repair-stream'), UNIT('toolcall-repair'), UNIT('json-split'), SCR('gate_registry')],
    ['synthesized block-start proven on finish only', 'conflicting names stay unrepairable'],
    ['MALFORMED_RESPONSE'],
    'repair',
  ),
  r(
    'P-0003',
    'A refusal must be observable, and a withdrawal must not read as a repair',
    'plain bad JSON read "repair incomplete" and withdrawn repairs looked unrepairable',
    'recordRejected incremented fused and unrepaired for every rejection',
    'llm/stream',
    'minor',
    [DOC('P-0003-refusal-observability'), RES('live-2026-11-10T16-30-00.000Z')],
    [UNIT('verdict'), UNIT('repair-stream'), GOV('ledgers'), SCR('gate_registry')],
    ['verdict states unchanged', 'old journal lines keep six-field shape'],
    ['MALFORMED_RESPONSE'],
    'repair',
  ),
  r(
    'P-0005',
    'A bare value after a member key must be resealed, or refused — never guessed',
    'tool call fails when model writes an unquoted multi-line blob after "code":',
    'bare multi-line blob is one object, refused as single-object by P-0001',
    'llm/stream',
    'major',
    [DOC('P-0005-bare-value-reseal'), FIX('bare-code-value'), RES('malformed-replay-2026-11-12T11-30-00.000Z'), LIVE_REPAIRS],
    [UNIT('reseal'), UNIT('toolcall-repair'), UNIT('repair-stream'), UNIT('verdict'), SCR('gate_registry')],
    ['reseals only on unique proven candidate', 'refuses truncated calls', 'keeps original call id'],
    ['MALFORMED_RESPONSE'],
    'repair',
  ),
  r(
    'P-0011',
    'A second seam with no test is a seam nobody has ever run',
    'agent/request-error overrode next(), leaked Map, and retried non-retryable codes',
    'assumed waterfall contract differed from cordis retry/next() semantics',
    'agent/request-error',
    'major',
    [DOC('P-0011-request-error-contract'), LIVE_REQ_ERR],
    [UNIT('request-error'), PLUG('failure-listener.ts')],
    ['only MALFORMED_RESPONSE retried', 'retry budget defaults to 0', '256-entry LRU bound'],
    ['MALFORMED_RESPONSE'],
    'retryOnMalformed',
  ),
  d('P-0012', 'One byte cap for two load paths is a cap that taxes the wrong half', 'P-0012-budget-by-load-path', 'scripts', 'minor', [SCR('lib/budgets'), DOC('P-0012-budget-by-load-path'), LIVE_R72], [SCR('gate_size'), GOV('budget-split')]),
  r(
    'P-0013',
    'The failure class this host hits most after fusion was named by nobody',
    'UNSUPPORTED_REASONING_EFFORT, INVALID_REQUEST, MISSING_CREDENTIAL, EMPTY_RESPONSE died silently',
    'preparation refusals reach agent/error before any stream exists',
    'agent/error',
    'major',
    [PLUG('failure-listener.ts'), DOC('P-0013-named-refusals'), LIVE_REQ_ERR],
    [UNIT('preflight'), UNIT('request-error'), UNIT('agent-error-naming'), CORE('preflight.ts')],
    ['naming never repairs or retries', 'preflight is pure', 'never silently downgrades'],
    ['UNSUPPORTED_REASONING_EFFORT', 'INVALID_REQUEST', 'MISSING_CREDENTIAL', 'EMPTY_RESPONSE'],
    'repair',
  ),
  r(
    'P-0004',
    'A scan must read the log it is pointed at, and a redaction must see every path shape',
    'scan read zstd as UTF-8 and redact matched only single-backslash Windows paths',
    'cmdScan skipped decompressSessionLog; redact missed escaped/slashed/POSIX shapes',
    'cli',
    'major',
    [DOC('P-0004-scan-fidelity'), LIVE_CENSUS],
    [E2E('cli'), UNIT('session-scan'), UNIT('redact'), SCR('gate_ssot'), SCR('probe')],
    ['filtered scan reports before_since', 'undecompressable file exits 3', 'no cross-journal dedup'],
  ),
  r(
    'P-0006',
    'A scan that counts only the repairable turns is not a fault map',
    'scan hid max-tokens and UNSUPPORTED_REASONING_EFFORT turn endings',
    'session-scan returned early on non-error or non-MALFORMED_RESPONSE turns',
    'cli',
    'minor',
    [DOC('P-0006-turn-census'), LIVE_CENSUS],
    [UNIT('session-scan'), E2E('cli'), SCR('gate_registry')],
    ['reported only; exit code turns on fusion findings', 'unknown reason.kind uncounted'],
  ),
  r(
    'P-0007',
    'A copy channel that reports "exited null" cannot be repaired',
    'long outward copy requests exceeded Windows 32767-char argv limit',
    'spawnSync argv exceeded OS limit; transport selects argv vs stdin by length',
    'scripts',
    'minor',
    [DOC('P-0007-copy-channel-transport'), 'docs/copy/manifest.json', LIVE_R72],
    ['tests/property/governance-bugs.test.ts', SCR('gate_copy'), SCR('lib/copy-policy')],
    ['no retry across transports', 'diagnoses failure without shortening fact pack'],
  ),
  r(
    'P-0008',
    'A byte budget that no script checks is a suggestion',
    'byte budget crossings went unnoticed until manual post-build checks',
    'caps existed only in prose docs rather than an automated gate script',
    'scripts',
    'minor',
    [DOC('P-0008-byte-budget-gate'), 'audit/gate_ledger.json', LIVE_R72],
    [SCR('gate_size'), GOV('ledgers'), SCR('gate')],
    ['measures emitted .js only', 'refuses crossings without splitting files'],
  ),
  r(
    'P-0010',
    'The npm page documented a CLI that had not existed since 0.3.3',
    'packages/plugin/README.md and CLI USAGE disagreed on scan flags',
    'no test compared CLI USAGE against packages/plugin/README.md',
    'cli',
    'minor',
    [DOC('P-0010-cli-usage-truth'), LIVE_R72],
    [UNIT('cli-usage'), PLUG_README, PLUG('cli-args.ts')],
    ['checks command usage parity only'],
  ),
  r(
    'P-0009',
    'A windowed scan called the one dated line every session starts with unreadable',
    'scan --since counted every session header line as unreadable',
    'session-scan checked numeric time and missed session header createdAt',
    'cli',
    'minor',
    [DOC('P-0009-session-header-window'), LIVE_R72],
    [UNIT('session-scan'), E2E('cli'), PLUG('session-scan.ts')],
    ['only session headers date by createdAt', 'in-window header adds no attempts/turns'],
  ),
  d('P-0014', 'The project describing itself is the part nothing checked', 'P-0014-description-truth', 'scripts', 'major', [DOC('P-0014-description-truth'), 'docs/copy/facts/public-repo-facts.md', LIVE_R72], [GOV('facts-truth'), GOV('handoff-truth'), UNIT('cli-usage'), SCR('copy_record')]),
  d('P-0015', 'The seam nobody mounted because nobody measured what refusing looks like', 'P-0015-pre-step-rejection', 'profile', 'major', [DOC('P-0015-pre-step-rejection'), LIVE_R72], [RES('prestep-probe-2026-11-13T07-45-00.000Z'), SCR('record'), SCR('gate_ssot')]),
  r(
    'P-0016',
    'The command that answers "what covers this" kept its own copy of the answer',
    'explain read local COVERAGE/SWITCHES tables instead of registry PATCHES',
    'explain predated failureClasses/switchKey fields on PatchRecord',
    'cli',
    'minor',
    [CORE('types.ts'), PLUG('explain-command.ts'), LIVE_R72],
    [GOV('coverage-single-source'), E2E('explain'), CORE('registry.ts')],
    ['switch keys are a closed vocabulary (repair, retryOnMalformed)'],
  ),
  d('P-0017', 'The two pages npm renders had no mechanism at all', 'P-0017-package-readme-prose', 'scripts', 'minor', [PLUG_README, CORE_README, DOC('P-0017-package-readme-prose'), LIVE_R72], [GOV('package-readme-prose'), UNIT('cli-usage')]),
  r(
    'P-0018',
    'A Windows exit code printed as a bare number sent an operator hunting the wrong cause',
    'publish wrapper printed raw Windows NTSTATUS 3221226505 with HTTP advice',
    'npmFailureAdvice handled only HTTP errors and ignored Windows exception codes',
    'scripts',
    'minor',
    [DOC('P-0018-windows-exit-code'), LIVE_R72],
    [UNIT('publish'), SCR('publish_packages')],
    ['names 0xC0000409 and 0xC0000005 only', 'does not auto-retry publish'],
  ),
  r(
    'P-0019',
    'The page strangers read first described a project that had stopped existing',
    'README pages described stale patch counts and unmeasured seams',
    'gate_copy checked digits against fact pack, not structural accuracy',
    'scripts',
    'major',
    [DOC('P-0019-outward-pages'), 'README.md', 'README.zh-CN.md', PLUG_README, CORE_README, LIVE_R72],
    [UNIT('cli-usage'), GOV('package-readme-prose'), GOV('facts-truth'), SCR('gate_copy')],
    ['pages only, not a runtime seam'],
  ),
  r(
    'P-0020',
    'A listing that pins git bytes while advertising a registry version installs neither',
    'market-index.json mixed a released version with an unreleased git commit SHA',
    'guard checked hex shape only, not release vs git-source consistency',
    'scripts',
    'major',
    [DOC('P-0020-market-source-truth'), LIVE_R72],
    [GOV('distribution-entry'), 'docs/market-index.json'],
    ['requires explicit unreleased marker for git pins', 'governs local index only'],
  ),
  r(
    'P-0021',
    'The published package advertised a subpath that never had a module',
    'package.json exported ./retry-listener pointing to a missing module',
    'test validated export string pattern without checking file existence',
    'scripts',
    'minor',
    [DOC('P-0021-dead-export'), LIVE_R72],
    [UNIT('package-files'), 'packages/plugin/package.json'],
    ['checks source tree rather than packed tarball'],
  ),
  r(
    'P-0022',
    'The drift test repaired the drift before it looked for it',
    'fixtures-sync.test.ts ran write mode before asserting sync',
    'test setup overwrote fixture drift before the check ran',
    'scripts',
    'minor',
    [DOC('P-0022-fixture-check-read-only'), LIVE_R72],
    [UNIT('fixtures-sync'), SCR('sync_fixtures')],
    ['prepack still runs write mode; negative control corrupts one fixture'],
  ),
  d('P-0023', 'The workflow first step was a sentence nobody read', 'P-0023-patch-doc-mechanism', 'scripts', 'minor', [DOC('P-0023-patch-doc-mechanism'), LIVE_R72], [SCR('gate_registry'), DOC('P-0016-coverage-single-source')]),
  r(
    'P-0024',
    'The two pages npm renders were outside the copy channel',
    'package READMEs were absent from docs/copy/manifest.json',
    'copy channel originally tracked root outward files only',
    'scripts',
    'minor',
    [DOC('P-0024-package-readme-copy-channel'), PLUG_README, CORE_README, LIVE_R72],
    [SCR('gate_copy'), GOV('package-readme-prose'), UNIT('cli-usage')],
    ['copy gate checks numbers, bytes, and provenance'],
  ),
  d('P-0025', 'An unread profile was reported as a finding', 'P-0025-explain-unknown-profile', 'cli', 'minor', [PLUG_README, LIVE_R72], [E2E('explain'), PLUG('explain-command.ts'), GOV('coverage-single-source')]),
  r(
    'P-0026',
    'The release procedure had two homes, and the older one was retired',
    'HANDOFF.md described retired pnpm-filter steps conflicting with PUBLISH.md',
    'handoff-truth did not guard release procedure section after evidence index',
    'scripts',
    'minor',
    ['docs/HANDOFF.md', 'docs/PUBLISH.md', SCR('publish_packages'), LIVE_R72],
    [GOV('release-procedure'), GOV('handoff-truth')],
    ['forbids retired commands by pattern'],
  ),
  r(
    'P-0027',
    'A fragment dispatched under a name nobody proved',
    'surplus split fragment ran under first tool name and failed with INVALID_ARGS',
    'stream assigned one tool name per index and reused it blindly across splits',
    'llm/stream',
    'major',
    [RES('adaptation-0.4.2-on-0.2.2-rc.3-2026-11-13T19-55-00.000Z'), LIVE_REPAIRS],
    [UNIT('attribution'), PLUG('repair-stream.ts')],
    ['proof needs schema violation', 'fallback name pays one UNKNOWN_TOOL round trip'],
  ),
  r(
    'P-0028',
    'A published sample carried this machine\'s home path',
    'shipped fixture and artifacts carried local workspace user path',
    'redaction ran on artifact writers but not tracked fixtures',
    'scripts',
    'minor',
    [FIX('session-9045e2ec-seq-526'), SCR('record'), LIVE_R72],
    [GOV('shipped-samples'), CORE('redact.ts')],
    ['fixture carries <home> placeholder rather than raw path'],
  ),
  r(
    'P-0029',
    'The pointers a successor acts on were prose nobody compared',
    'live handoff version pointers drifted behind shipped releases',
    'no test compared handoff version claims against package.json',
    'scripts',
    'minor',
    [DOC('P-0029-live-pointers'), LIVE_R72],
    [GOV('handoff-truth'), GOV('release-procedure'), SCR('gate_size')],
    ['compares against local package.json offline'],
  ),
  r(
    'P-0030',
    'The name check read required and nothing else, and its counter was a running total',
    'open schemas ignored type/enum/const violations and unattributed counts leaked across repairs',
    'fragmentFit checked required[] only; repair-stream kept counter outside per-decision loop',
    'llm/stream',
    'minor',
    [DOC('P-0030-attribution-proof'), CORE('attribute.ts'), LIVE_REPAIRS],
    [UNIT('attribute'), UNIT('attribution'), PLUG('repair-stream.ts')],
    ['open schema cannot prove foreign by extra keys alone', 'fits is not identity'],
  ),
  d('P-0031', 'The engine every mount loads had no budget, and a comment said it did', 'P-0031-core-budget', 'scripts', 'minor', [DOC('P-0031-core-budget'), LIVE_R72], [SCR('gate_size'), SCR('lib/budgets'), GOV('budget-split')]),
  d('P-0032', 'The ledger carried the narrative its patch docs already carried', 'P-0032-registry-ledger-dedup', 'scripts', 'minor', [DOC('P-0032-registry-ledger-dedup'), CORE('registry.ts'), SCR('lib/budgets'), RES('patch-registry-2026-11-14T15-56-00.000Z'), LIVE_R72], [SCR('gate_size'), GOV('ledgers')]),
  r(
    'P-0033',
    'A tool call with no identity was refused and then dispatched anyway',
    'block-end with empty id and name passed through and broke V4 session resume (#13211)',
    'block-end rejection passed original block through even when identity was missing',
    'llm/stream',
    'major',
    [DOC('P-0033-empty-identity'), PLUG('repair-stream.ts'), RES('live-empty-call-2026-11-14T16-02-00.000Z'), LIVE_IDENTITY],
    [UNIT('repair-stream'), SCR('gate_size')],
    ['missing-id refuses before split', 'non-object parseable args stay untouched'],
  ),
  r(
    'P-0034',
    'A failed stream that no refusal explained was booked as a quiet one',
    'MALFORMED_RESPONSE without prior refusal booked nothing in journal (#11337)',
    'isFusionFailure assumed every MALFORMED_RESPONSE had already been booked',
    'llm/stream',
    'major',
    [DOC('P-0034-unbooked-failure'), PLUG('repair-stream.ts'), LIVE_REPAIRS],
    [UNIT('repair-stream'), SCR('gate_size')],
    ['turn still fails; seam books the error cleanly'],
  ),
  r(
    'P-0035',
    'A patch-layer row promised a module nothing resolved',
    'cordis.patch.yml module rename broke startup only at tarball install time (#12318)',
    'namespace gate checked YAML shape without resolving module exports',
    'scripts',
    'minor',
    [DOC('P-0035-patch-row-resolution'), 'packages/plugin/cordis.patch.yml', LIVE_R72],
    [GOV('profile-patch-resolution'), SCR('gate_namespace')],
    ['verifies export resolution in suite, not host runtime'],
  ),
  r(
    'P-0036',
    'The host erased the id a delta-only stream had proved',
    'delta-only tool call assembled with id: "" and broke resume (#8653)',
    'host assembler overwrote proven delta id when block-end omitted it',
    'llm/stream',
    'major',
    [DOC('P-0036-delta-identity'), PLUG('repair-stream.ts'), LIVE_REPAIRS],
    [UNIT('repair-stream'), SCR('gate_size')],
    ['preserves delta-proven id; distinct non-empty ids pass through'],
  ),
  r(
    'P-0037',
    'One dropped closing delimiter killed the turn, and no proof was tried',
    'nested argument missing one ] failed as single-object (#12819)',
    'single-object path tried reseal only and never checked unique closer restoration',
    'llm/stream',
    'major',
    [DOC('P-0037-missing-closer'), FIX('missing-array-closer'), LIVE_LINUX],
    [UNIT('closer'), UNIT('toolcall-repair'), SCR('gate_size'), FIX('ambiguous-closer')],
    ['pi-ai route only', 'missing final delimiter and ambiguous sites stay refused'],
  ),
  d('P-0038', 'The redaction was written on one platform and shipped to three', 'P-0038-cross-platform-home-paths', 'scripts', 'major', [DOC('P-0038-cross-platform-home-paths'), LIVE_LINUX, LIVE_R72], [UNIT('redact-platform'), UNIT('redact'), CORE('redact.ts')]),
  d('P-0039', 'A recorder that only worked on Windows, and said "no sessions" when it failed', 'P-0039-portable-session-root', 'scripts', 'minor', [DOC('P-0039-portable-session-root'), SCR('lib/session-root'), LIVE_LINUX, LIVE_R72], [UNIT('session-root')]),
  r(
    'P-0040',
    'The acceptance recorder owned a fixture count the package owns',
    'install acceptance rejected OK 8 fixture(s) because it hardcoded 6',
    'acceptance recorder duplicated fixture count instead of reading data/fixtures',
    'scripts',
    'major',
    [DOC('P-0040-acceptance-fixture-count'), SCR('lib/acceptance'), RES('install-acceptance-2026-11-15T12-20-00.000Z'), LIVE_R72],
    [UNIT('acceptance')],
    ['checks count and PASS lines; sync_fixtures --check checks drift'],
  ),
  r(
    'P-0041',
    'The installed CLI was silent on Linux, and exited 0',
    'installed POSIX bin symlink exited 0 with no output',
    'isEntryPoint compared import.meta.url against unresolved symlink argv[1]',
    'cli',
    'critical',
    [DOC('P-0041-cli-bin-symlink'), PLUG('cli.ts'), LIVE_LINUX],
    [UNIT('cli-entry'), E2E('cli')],
    ['fixed forward in 0.4.12+'],
  ),
  r(
    'P-0042',
    'The profile and the refusal never met, and the seam cannot move the level',
    'explain ignored profile reasoningEffort conflicts against UNSUPPORTED_REASONING_EFFORT turns',
    'scan counted failure class without comparing against mounted profile effort selection',
    'cli',
    'major',
    [DOC('P-0042-profile-effort-conflict'), PLUG('explain-command.ts'), RES('prestep-enter-2026-11-15T17-55-00.000Z'), LIVE_R72],
    [UNIT('refused-effort')],
    ['reports conflict and exits 1; never clamps profile'],
  ),
  r(
    'P-0043',
    'The guard written for a fixture could not see it',
    'bare-code-value fixture leaked Windows user path despite shipped-samples guard',
    'regex missed JSON-escaped quadruple backslashes before Users',
    'scripts',
    'major',
    [DOC('P-0043-shipped-sample-guard-shape'), FIX('bare-code-value'), RES('live-linux-2026-11-15T15-00-00.000Z'), LIVE_R72],
    [GOV('shipped-samples')],
    ['fixed forward after 0.4.13'],
  ),
  r(
    'P-0044',
    'A truncated turn was counted, and nobody asked whether it answered',
    'scan counted max-tokens endings without reporting answered vs unanswered',
    'census read turn/end only and ignored prior assistant/message content blocks',
    'cli',
    'major',
    [DOC('P-0044-turn-answered'), CORE('answer.ts'), RES('scan-r55-2026-11-16T10-20-00.000Z'), LIVE_CENSUS],
    [UNIT('turn-answer'), E2E('cli')],
    ['counts max_tokens answerability without retrying'],
  ),
  r(
    'P-0045',
    'A refusal thrown before the stream starts never reaches the seam that names it',
    'prepareCall UNSUPPORTED_REASONING_EFFORT errors never reached agent/request-error',
    'dsh-agent-loop emits agent/error on prepareCall throws; listener was on wrong seam',
    'agent/error',
    'major',
    [DOC('P-0045-preparation-refusal-seam'), PLUG('failure-listener.ts'), LIVE_REQ_ERR],
    [UNIT('agent-error-naming'), UNIT('request-error')],
    ['agent/error names failure only; shares deduplication cache with request-error'],
  ),
  d('P-0046', 'The first screens were one patch short and one release behind', 'P-0046-public-page-completeness', 'scripts', 'minor', [DOC('P-0046-public-page-completeness'), LIVE_R72], [GOV('public-pages-complete')]),
  d('P-0047', 'A turn that finished without answering anyone was never counted', 'P-0047-completed-without-answer', 'cli', 'major', [DOC('P-0047-completed-without-answer'), PLUG('session-scan.ts'), LIVE_R72], [UNIT('completed-answer'), E2E('cli')]),
  r(
    'P-0048',
    'The platform boundary was prose, and prose is not a criterion',
    'CI ran Linux and Windows only while docs claimed macOS untested',
    'ci.yml lacked a macOS verify job',
    'scripts',
    'minor',
    [DOC('P-0048-macos-ci-criterion'), '.github/workflows/ci.yml', LIVE_R72],
    [DOC('P-0048-macos-ci-criterion'), '.github/workflows/ci.yml'],
    ['CI proves suite on darwin, not desktop app mount'],
  ),
  r(
    'P-0049',
    'The pack counted a project it no longer described',
    'public-repo-facts.md counts and seam lists drifted behind registry',
    'no governance test compared fact-pack counts/IDs with PATCHES',
    'scripts',
    'minor',
    [DOC('P-0049-fact-pack-census'), GOV('fact-pack-census'), LIVE_R72],
    [GOV('fact-pack-census'), GOV('facts-truth')],
    ['checks presence and counts, not adjacent prose'],
  ),
  r(
    'P-0050',
    'A resumed session can lose a tool it already called, and nothing counted it',
    'resume/change request/header dropped previously called tools causing UNKNOWN_TOOL (#12348)',
    'session-scan ignored request/header tool declarations',
    'cli',
    'major',
    [DOC('P-0050-capability-drift'), RES('capability-drift-2026-11-17T04-40-00.000Z'), LIVE_CENSUS],
    [UNIT('capability-drift'), UNIT('session-scan')],
    ['counts previously called tools dropped by resume/change only'],
  ),
  r(
    'P-0051',
    'explain had no word for the tool a resume dropped',
    'explain omitted dropped_tools reported by scan',
    'explain discarded dropped_tools when summarizing scan report',
    'cli',
    'minor',
    [DOC('P-0051-explain-drift'), RES('explain-drift-2026-11-17T10-05-00.000Z'), LIVE_CENSUS],
    [E2E('explain-drift')],
    ['finding only; cannot restore lost tools'],
  ),
  r(
    'P-0052',
    'A completed turn can end on the tool call the UI does not read',
    'completed turn ending on tool-call was miscounted as answered (#12741)',
    'answer census treated final tool-call block as answered without separate counter',
    'cli',
    'minor',
    [DOC('P-0052-completed-on-tool-call'), RES('live-toolcall-2026-11-17T13-30-00.000Z'), LIVE_R72],
    [UNIT('on-tool-call'), E2E('explain-toolcall')],
    ['counts completed turns ending on tool-call only'],
  ),
  r(
    'P-0053',
    "A chunk the wrapper cannot read became this plugin's exception",
    'null chunk, non-string arguments, missing block, or missing finish reason threw TypeError',
    'llm/stream loop read chunk fields without runtime shape guards',
    'llm/stream',
    'major',
    [DOC('P-0053-fail-open-foreign-chunks'), RES('hostile-neighbours-2026-11-18T11-30-00.000Z'), LIVE_NEIGHBOURS],
    [UNIT('neighbour-hostile')],
    [...FAIL_OPEN_LIMITS, 'null chunk and block-end without block stay unattributable'],
  ),
  r(
    'P-0054',
    'The fallback name was borrowed even when the profile already owned it',
    'profile declaring remedy_unattributed received repaired fragments under its own tool name',
    'dispatch sites emitted UNATTRIBUTED_NAME without checking options.tools',
    'llm/stream',
    'major',
    [DOC('P-0054-reserved-name-no-fallback'), RES('hostile-neighbours-2026-11-18T11-30-00.000Z'), LIVE_NEIGHBOURS],
    [UNIT('reserved-name')],
    ['abandons rescue when fallback name is already declared in options.tools'],
  ),
  r(
    'P-0055',
    'The reach metric called a window key "newest"',
    'latestShare derived newest two versions from download window keys instead of npm registry',
    'releases published after window end had no row and were silently dropped',
    'scripts',
    'minor',
    [DOC('P-0055-reach-newest-from-registry'), LIVE_REACH],
    [GOV('promotion'), SCR('record')],
    ['share with missing versions is a lower bound, marked comparable: false'],
  ),
]

const BY_ID = new Map<string, PatchRecord>(PATCHES.map((patch) => [patch.id, patch]))

/** Look up one patch by id in O(1). */
export function findPatch(id: string): PatchRecord | undefined {
  return BY_ID.get(id)
}

export interface RegistryProblem {
  readonly patch: string
  readonly problem: string
}

const ID_PATTERN = /^P-\d{4}$/
const SURFACES = new Set(['llm/stream', 'agent/request-error', 'agent/error', 'cli', 'profile', 'scripts'])

/**
 * Structural invariants that do not need the filesystem. The gate adds the
 * existence and snapshot checks on top.
 */
export function registryProblems(patches: readonly PatchRecord[] = PATCHES): RegistryProblem[] {
  const problems: RegistryProblem[] = []
  const seen = new Set<string>()
  for (const patch of patches) {
    if (!ID_PATTERN.test(patch.id)) problems.push({ patch: patch.id, problem: 'id must match P-NNNN' })
    if (seen.has(patch.id)) problems.push({ patch: patch.id, problem: 'duplicate id' })
    seen.add(patch.id)
    if (!SURFACES.has(patch.surface)) problems.push({ patch: patch.id, problem: `unknown surface "${patch.surface}"` })
    if (patch.evidence.length === 0) problems.push({ patch: patch.id, problem: 'no evidence file' })
    if (patch.guards.length === 0) problems.push({ patch: patch.id, problem: 'no guard' })
    if (patch.status === 'verified' && !patch.evidence.some((path) => path.startsWith('data/results/live-'))) {
      problems.push({ patch: patch.id, problem: 'verified without a live data/results/live-* artifact' })
    }
    if (patch.status === 'retired' && patch.guards.length > 0) {
      problems.push({ patch: patch.id, problem: 'a retired patch must not claim live guards' })
    }
  }
  return problems
}

/** Deterministic snapshot written by `scripts/record_patch_registry.mjs`. */
export function patchRegistrySnapshot(): { schema_version: 1; patches: readonly PatchRecord[] } {
  return { schema_version: 1, patches: PATCHES }
}
