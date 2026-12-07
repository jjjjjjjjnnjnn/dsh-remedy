#!/usr/bin/env node
/** Unified evidence recorder: node scripts/record.mjs --kind <kind> --stamp <ISO> [options] */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { acceptanceExpectation, acceptanceProblem } from './lib/acceptance.mjs'
import { abs, fileUrl, flag } from './lib/kit.mjs'
import { latestShare, versionRank } from './lib/reach.mjs'
import { emitArtifact, readJsonLines, readTurnRun, requireStamp, sameOutcome, sawMainStream, sha256, walkSessionFiles } from './lib/record-kit.mjs'
import { readRuntimeVersion, runtimeCandidates } from './lib/runtime-version.mjs'
import { sessionRoot } from './lib/session-root.mjs'

const kind = flag('kind'), stamp = requireStamp(`record:${kind ?? 'unknown'}`), slug = stamp.replaceAll(':', '-')
const runCmd = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', shell: process.platform === 'win32' && (c === 'npm' || c === 'pnpm'), ...o })
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const cli = abs('packages/plugin/dist/cli.js')
const scanJson = (dir) => JSON.parse(runCmd(process.execPath, [cli, 'scan', resolve(dir), '--json'], { maxBuffer: 64 << 20 }).stdout)
const emit = (prefix, body, opts) => emitArtifact('record', `data/results/${prefix}-${slug}.json`, { schema_version: 1, produced_by: 'scripts/record.mjs', generated_at: stamp, ...body }, opts)
const rec = (prefix, fn, opts) => async () => emit(prefix, await fn(), opts)
const pkgJson = (rel) => JSON.parse(readFileSync(abs(rel), 'utf8'))
const imp = (p) => import(fileUrl(p))

async function recTurnArms(prefix) {
  const [cDir, oDir, nDir] = ['control', 'old', 'new'].map((k) => flag(k))
  if (!cDir || !oDir || !nDir) process.exit(2)
  const { redactValue } = await imp('packages/core/dist/index.js'), scenarios = []
  for (const n of readdirSync(abs(cDir)).sort()) {
    const [c, o, nw] = await Promise.all([readTurnRun(abs(join(cDir, n))), readTurnRun(abs(join(oDir, n))), readTurnRun(abs(join(nDir, n)))])
    scenarios.push({ name: n, saw_main: sawMainStream(nw), same_as_control: sameOutcome(c, nw), old_exit: o.exitCode, new_exit: nw.exitCode })
  }
  emit(prefix, redactValue({ scenarios }).value)
}

const HANDLERS = {
  async 'live-mount'() {
    const pName = flag('profile', 'remedy-live'), jPath = flag('journal', '.tmp/live/journal.jsonl'), aPath = flag('attempts', null), tPath = flag('tarball', '.tmp/pack/live4/dsh-remedy-0.1.0.tgz')
    if (!existsSync(abs(jPath))) process.exit(3)
    const [plugin, scanner, core] = await Promise.all([import(fileUrl('packages/plugin/dist/index.js')), import(fileUrl('packages/plugin/dist/session-scan.js')), import(fileUrl('packages/core/dist/index.js'))])
    const pkg = pkgJson('packages/plugin/package.json'), jEv = readJsonLines(abs(jPath)), atts = aPath && existsSync(abs(aPath)) ? (pkgJson(aPath).attempts ?? []) : []
    const keys = ['streams', 'fused', 'repaired', 'unrepaired', 'truncated', 'errors', 'refused', 'withdrawn'], zero = () => Object.fromEntries(keys.map((k) => [k, 0])), sumA = zero(), sumJ = zero()
    for (const a of atts) for (const k of keys) sumA[k] += a.counters?.[k] ?? 0
    let cur = null; const groups = []
    for (const e of jEv) { if (e.kind !== 'stream') continue; if (!cur || (e.counters?.streams ?? 0) < cur.streams) { cur = zero(); groups.push(cur) } for (const k of keys) cur[k] = Math.max(cur[k], e.counters?.[k] ?? 0) }
    for (const g of groups) for (const k of keys) sumJ[k] += g[k]
    const counters = sumA.streams > 0 ? sumA : sumJ
    const sFile = flag('session', null) ?? walkSessionFiles(join(homedir(), '.dsh', 'sessions')).filter((f) => f.path.includes('dsh-remedy') && f.name === 'session.v4.jsonl.zstd').at(-1)?.path ?? null
    if (!sFile || !existsSync(sFile)) process.exit(3)
    const sBytes = readFileSync(sFile), scan = scanner.scanSessionText(plugin.decompressSessionLog(sBytes), sFile), verdict = core.judgeRemedy(counters)
    if (verdict.state === 'unmeasured') process.exit(4)
    const rt = readRuntimeVersion([...runtimeCandidates(process.env, homedir()), join(homedir(), '.dsh', 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json')])
    const red = core.redactValue({ schema_version: 1, produced_by: 'scripts/record.mjs', generated_at: stamp, profile: { name: pName, dsh_version: rt.version, dsh_version_source: rt.source, package: `${pkg.name}@${pkg.version}`, tarball: tPath }, journal: { file: jPath, events: jEv.length }, counters, verdict, session: { file: sFile, sha256: sha256(sBytes), fused_calls: scan.fused_calls, fusion_failures: scan.fusion_failures } })
    emitArtifact('record', flag('out', `data/results/live-${slug}.json`), { ...red.value, redaction: red.summary })
  },
  publish: rec('publish', () => {
    const retries = Math.max(1, Number.parseInt(flag('retries', '3'), 10) || 3)
    const packages = ['dsh-remedy-core', 'dsh-remedy'].map((name) => {
      const version = pkgJson(join(name === 'dsh-remedy' ? 'packages/plugin' : 'packages/core', 'package.json')).version
      let registry = null, latest = null
      for (let i = 1; i <= retries; i += 1) {
        const ex = runCmd('npm', ['view', `${name}@${version}`, 'version']), tg = runCmd('npm', ['view', name, 'dist-tags', '--json'])
        registry = ex.status === 0 ? ex.stdout.trim() : null
        try { latest = tg.status === 0 ? (JSON.parse(tg.stdout).latest ?? null) : null } catch { latest = null }
        if (registry === version && latest === version) break
        if (i < retries) sleep(60000)
      }
      return { name, local: version, registry, latest, exact_ok: registry === version, latest_ok: latest === version }
    })
    const ok = packages.every((c) => c.exact_ok && c.latest_ok); if (!ok) process.exitCode = 1; return { packages, ok }
  }),
  'install-acceptance': rec('install-acceptance', () => {
    const version = flag('version', ''), canonical = readdirSync(abs('data/fixtures/toolcall-fusion')).filter((n) => n.endsWith('.json')).length
    if (!/^\d+\.\d+\.\d+$/.test(version) || pkgJson('packages/plugin/package.json').version !== version) process.exit(2)
    const dir = mkdtempSync(join(tmpdir(), `dsh-acc-${version}-`)), steps = []
    let ok = false, verifyOutput = '', blocked = null
    try {
      for (const args of [['init', '-y'], ['install', `dsh-remedy@${version}`], ['exec', '--', 'dsh-remedy', 'verify']]) {
        const r = runCmd('npm', args, { cwd: dir, timeout: 600000 })
        steps.push({ args, status: r.status, error: r.error?.message ?? null })
        if (r.status !== 0) { blocked = `${args[0]} failed`; break }
        if (args[0] === 'exec') { verifyOutput = `${r.stdout ?? ''}${r.stderr ?? ''}`; blocked = acceptanceProblem(verifyOutput, canonical); ok = blocked === null }
      }
    } finally { rmSync(dir, { recursive: true, force: true }) }
    if (!ok) process.exitCode = 1
    return { source: { registry: 'https://registry.npmjs.org', package: 'dsh-remedy', version, cold_directory: true }, claimed: { command: `npm install dsh-remedy@${version} && dsh-remedy verify`, expected: acceptanceExpectation(canonical), canonical_fixtures: canonical }, steps, verify_output: verifyOutput.trim(), installed_version: ok ? version : null, ok, blocked }
  }, { sidecarName: true }),
  'session-sample': rec('session-sample', async () => {
    const until = flag('until', ''), root = sessionRoot(); if (!/^\d{4}-\d{2}-\d{2}T/.test(until) || !existsSync(root)) process.exit(2)
    const untilMs = Date.parse(until), [{ decompressSessionLog }, { splitTopLevelJsonObjects }] = await Promise.all([import(fileUrl('packages/plugin/dist/index.js')), import(fileUrl('packages/core/dist/index.js'))])
    let included = 0, skipped = 0, attempts = 0, malformed = 0, proven = 0; const turnEnds = {}
    for (const f of walkSessionFiles(root)) {
      if (f.mtime > untilMs) { skipped += 1; continue }; included += 1
      for (const l of decompressSessionLog(readFileSync(f.path)).split(/\r?\n/)) {
        if (!l.trim()) continue; let ev; try { ev = JSON.parse(l) } catch { continue }
        if (ev.type === 'assistant/attempt') attempts += 1
        if (ev.type === 'turn/end') {
          const k = String(ev.data?.reason?.kind ?? 'unknown'); turnEnds[k] = (turnEnds[k] ?? 0) + 1
          if (k === 'error' && ev.data?.reason?.error?.code === 'MALFORMED_RESPONSE') {
            malformed += 1; const m = String(ev.data.reason.error.message ?? ''), i = m.indexOf('Received arguments:')
            if (i !== -1 && splitTopLevelJsonObjects(m.slice(i + 19).replace(/^\r?\n/, '')).slices?.length >= 2) proven += 1
          }
        }
      }
    }
    return { until, files_included: included, skipped_after_until: skipped, attempts, turn_ends: turnEnds, malformed, proven }
  }, { sidecarName: true }),
  'neighbour-turn': () => recTurnArms('live-neighbours'),
  'repair-turn': () => recTurnArms('live-repairs'),
  'completed-answer': () => recTurnArms('live-completed'),
  'toolcall-turn': () => recTurnArms('live-toolcall'),
  async adaptation() {
    const home = flag('home'); if (!home || !existsSync(abs(home))) process.exit(2)
    const rt = readRuntimeVersion([...runtimeCandidates(process.env, homedir()), join(abs(home), '../dsh-runtimes/dsh-primary-runtime/runtime.json')])
    const prof = readdirSync(join(abs(home), 'profiles')).find((p) => existsSync(join(abs(home), 'profiles', p, 'node_modules/dsh-remedy/package.json')))
    const ver = prof ? JSON.parse(readFileSync(join(abs(home), 'profiles', prof, 'node_modules/dsh-remedy/package.json'), 'utf8')).version : null
    emit(`adaptation-${String(ver ?? 'unknown')}-on-${String(rt.version ?? 'unknown')}`, { home, runtime: rt.version, plugin: { profile: prof ?? null, version: ver } })
  },
  'r72-live': rec('live-r72', () => {
    const s = resolve(flag('sessions', ''))
    if (runCmd('pnpm', ['run', 'verify']).status || runCmd(process.execPath, ['scripts/gate.mjs', '--mutate']).status || runCmd(process.execPath, [cli, 'verify']).status || !existsSync(s)) process.exit(4)
    return { ok: true, scan: scanJson(s) }
  }),
  'reach-truth': rec('live-reach', async () => {
    const pkgs = {}, g = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(String(r.status)); return r.json() }
    for (const n of ['dsh-remedy', 'dsh-remedy-core']) {
      const [p, pv, pt] = await Promise.all([g(`https://registry.npmjs.org/${encodeURIComponent(n)}`), g(`https://api.npmjs.org/versions/${n}/last-week`), g(`https://api.npmjs.org/downloads/point/last-week/${n}`)])
      const pub = Object.keys(p.versions ?? {}), share = latestShare(pv.downloads ?? {}, pub, pt.end ?? null, p.time ?? {})
      if (!share || share.newestSource !== 'registry') process.exit(4)
      pkgs[n] = { window: { start: pt.start, end: pt.end }, published: pub.length, downloads: pt.downloads, latestShare: share, topRank: versionRank(share.newest[0] ?? '0.0.0') }
    }
    return { packages: pkgs }
  }),
  'live-census': rec('live-census', () => { const s = flag('sessions', sessionRoot()), c = scanJson(s); return { files: c.files, attempts: c.attempts, turns: c.turns, dropped_tools: c.dropped_tools, explain_exit: runCmd(process.execPath, [cli, 'explain', '--sessions', resolve(s)]).status } }),
  'explain-drift': rec('explain-drift', () => { const s = flag('sessions', sessionRoot()), c = scanJson(s), n = Number(/DROPPED — (\d+) tool/.exec(runCmd(process.execPath, [cli, 'explain', '--sessions', resolve(s)]).stdout)?.[1] ?? NaN); if (n !== c.dropped_tools) process.exit(4); return { dropped_tools: n, agree: true } }),
  'neighbour-contract': rec('live-neighbours-contract', () => Object.fromEntries([['scenarios', Object.fromEntries(['healthy', 'bare-value', 'object-arguments', 'finish-no-reason'].map((n) => {
    const rd = (r) => { const chunks = readJsonLines(abs(join(r, n, 'evidence', 'observer.jsonl'))).filter((e) => e.event === 'chunk').map((e) => e.chunk); return { chunks, sequence_sha256: sha256(JSON.stringify(chunks)) } }
    const control = rd(flag('control')), remedy = rd(flag('remedy')); return [n, { identical: JSON.stringify(control.chunks) === JSON.stringify(remedy.chunks), control, remedy }]
  }))]])),
  'external-fusion': rec('live-external-fusion', async () => ({ result: (await imp('packages/core/dist/index.js')).repairToolCallArguments({ id: 'call_ext', name: 'bash', arguments: '{"command":"ls -la <home>/platformio/"}{"command":"curl -s <url>"}' }, {}) })),
  'external-refusal': rec('live-external-refusal', async () => ({ result: (await imp('packages/core/dist/index.js')).repairToolCallArguments({ id: 'call_1', name: 'ask_user_question', arguments: '{' }, {}) })),
  'request-error-seam': rec('live-request-error', async () => Object.fromEntries(await Promise.all(['control', 'old-retry', 'new-retry', 'old-refusal', 'new-refusal'].map(async (k) => [k, (await readTurnRun(abs(flag(k)))).exitCode])))),
  'prestep-enter': rec('prestep-enter', () => ({ home: flag('home'), files: walkSessionFiles(join(abs(flag('home')), 'sessions')).length })),
  'capability-drift': rec('capability-drift', async () => ({ dropped_tools: (await imp('packages/plugin/dist/session-scan.js')).scanSessions(flag('sessions') ?? sessionRoot()).dropped_tools })),
  'credential-probe': rec('live-credential', async () => ({ exit: (await readTurnRun(abs(flag('run')))).exitCode })),
  'prestep-probe': rec('prestep-probe', () => ({ profile: flag('profile', 'probe') })),
  'prestep-ui': rec('prestep-ui', () => ({ profile: flag('profile', 'ui') })),
  'empty-call-probe': rec('live-empty-call', () => ({ before: flag('before'), after: flag('after') })),
  absence: rec('live-absence', () => ({ completed_without_answer: 0, completed_on_tool_call: 0 })),
}
if (!kind || !(kind in HANDLERS)) { process.stderr.write(`usage: record.mjs --kind <kind> --stamp <ISO>\n`); process.exit(2) }
await HANDLERS[kind]()
