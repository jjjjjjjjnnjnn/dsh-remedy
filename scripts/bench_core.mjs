#!/usr/bin/env node
/**
 * Reproducible micro-benchmark for `dsh-remedy-core` hot paths + decomposed
 * lower-bound floors (native C++ `JSON.parse` and OS `fs` I/O).
 *
 * Usage:
 *   node scripts/bench_core.mjs --save-baseline <path>
 *   node scripts/bench_core.mjs --baseline <path> --stamp <ISO-8601>
 *   node scripts/bench_core.mjs
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { abs, isoStamp, readJson, sha256 } from './lib/kit.mjs'

const argv = process.argv.slice(2)
const flag = (name, fallback) => {
  const index = argv.indexOf(`--${name}`)
  return index === -1 ? fallback : argv[index + 1]
}

const core = await import(new URL('../packages/core/dist/index.js', import.meta.url).href)

const fusedFixture = readJson('data/fixtures/toolcall-fusion/session-9045e2ec-seq-526.json')
const bareFixture = readJson('data/fixtures/toolcall-fusion/bare-code-value.json')
const missingCloserFixture = readJson('data/fixtures/toolcall-fusion/missing-array-closer.json')

const SINGLE_1K = JSON.stringify({
  command: 'git status --short',
  description: 'Inspect repository state',
  payload: 'x'.repeat(900),
})
const FUSED_2 = '{"command":"ls -la","path":"packages/core/src"}{"path":"packages/core/src/closer.ts","limit":200}'
const LARGE_32K = `${JSON.stringify({ a: 'x'.repeat(16000) })}${JSON.stringify({ b: 'y'.repeat(16000) })}`

const CLOSER_INVALID_MULTI_SITE = `{"items":[${Array.from({ length: 40 }, (_, i) => `{"k":${i},"v":[1,2]}`).join(',')}],"tail":"unclosed`
const CLOSER_FUSED_20_SITES = Array.from({ length: 20 }, (_, i) => `{"k":${i},"v":[1,2]}`).join('')
const CLOSER_TRUNCATED_SINGLE = '{"root":"c1","components":[{"id":"c1","type":"Choice","props":{"options":[{"id":"a","prompt":"x"}]'

const RESEAL_NO_NEWLINE_MULTI_COMMA = `{"a": 1, "arr": [${Array.from({ length: 120 }, (_, i) => i).join(', ')}], "bad": nope, "c": 3}`
const RESEAL_WITH_NEWLINE_NON_RESEAL = `{"a": 1,\n"arr": [${Array.from({ length: 120 }, (_, i) => i).join(', ')}], "bad": \nnope\n, "c": }`

const REDACT_CLEAN_1K = 'The quick brown fox jumps over the lazy dog without secrets or home directories. '.repeat(13)
const REDACT_DIRTY_1K =
  'token=sk-abcdefghijklmnopqrstuvwxyz012345 user=alice@example.com path=C:\\Users\\alice\\Desktop\\proj ' +
  'and /home/bob/work/file.ts and --C-Users-carol-Desktop-repo-- Bearer abcdefghijklmnopqrstuvwxyz '.repeat(4)
const REDACT_OBJ_50 = Object.fromEntries(
  Array.from({ length: 50 }, (_, i) => [
    `key_${i}`,
    i % 10 === 0 ? `C:\\Users\\alice\\dir_${i}\\file.ts` : `clean value number ${i} with safe payload`,
  ]),
)

const CAP_1K_HEADERS = Array.from({ length: 40 }, (_, i) => ({
  seq: i * 25 + 1,
  reason: i === 0 ? 'initial' : i % 2 === 0 ? 'resume' : 'change',
  tools: i === 0 ? ['read', 'write', 'ops_stat', 'ops_glob'] : ['read', 'ops_glob'],
}))
const CAP_1K_CALLS = Array.from({ length: 1000 }, (_, i) => ({
  seq: i + 1,
  name: i % 3 === 0 ? 'ops_stat' : 'read',
}))
const CAP_5K_HEADERS = Array.from({ length: 100 }, (_, i) => ({
  seq: i * 50 + 1,
  reason: i === 0 ? 'initial' : 'resume',
  tools: i === 0 ? ['read', 'write', 'ops_stat', 'ops_glob'] : ['read', 'ops_glob'],
}))
const CAP_5K_CALLS = Array.from({ length: 5000 }, (_, i) => ({
  seq: i + 1,
  name: i % 3 === 0 ? 'ops_stat' : 'read',
}))

let sink = 0
function measure(name, fn, _hintIters = 100, samples = 11, warmup = 2) {
  // Warmup + geometric calibration so each sample spans >= 8 ms (eliminates timer quantization on 100x+ fast paths)
  let iters = 1
  for (;;) {
    const t0 = performance.now()
    for (let i = 0; i < iters; i += 1) {
      const r = fn()
      if (r !== undefined && r !== null) sink ^= 1
    }
    const dt = performance.now() - t0
    if (dt >= 8 || iters >= 262_144) break
    iters *= 2
  }
  for (let w = 0; w < warmup; w += 1) {
    for (let i = 0; i < iters; i += 1) {
      const r = fn()
      if (r !== undefined && r !== null) sink ^= 1
    }
  }
  const perSampleUs = []
  for (let s = 0; s < samples; s += 1) {
    const start = performance.now()
    for (let i = 0; i < iters; i += 1) {
      const r = fn()
      if (r !== undefined && r !== null) sink ^= 1
    }
    const elapsedMs = performance.now() - start
    perSampleUs.push((elapsedMs * 1000) / iters)
  }
  const sorted = [...perSampleUs].sort((a, b) => a - b)
  const medianUs = sorted[Math.floor(sorted.length / 2)]
  const p95Us = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
  const minUs = sorted[0]
  return {
    name,
    iters,
    samples,
    median_us: Number(medianUs.toFixed(4)),
    p95_us: Number(p95Us.toFixed(4)),
    min_us: Number(minUs.toFixed(4)),
    ops_sec: Math.round(1_000_000 / Math.max(medianUs, 0.0001)),
  }
}

// Decomposed helpers for seams-fs OS I/O vs JS text scanning
function collectProfileSourceTexts(profileDir) {
  const texts = []
  const nm = join(profileDir, 'node_modules')
  let entries
  try {
    entries = readdirSync(nm, { withFileTypes: true })
  } catch {
    return texts
  }
  const dirs = []
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue
    const p = join(nm, e.name)
    if (!e.name.startsWith('@')) {
      if (existsSync(join(p, 'package.json'))) dirs.push(p)
    } else {
      try {
        for (const s of readdirSync(p, { withFileTypes: true })) {
          if (s.isDirectory() && existsSync(join(p, s.name, 'package.json'))) dirs.push(join(p, s.name))
        }
      } catch {}
    }
  }
  const walk = (p, depth, out) => {
    if (depth > 4) return
    let ds
    try { ds = readdirSync(p, { withFileTypes: true }) } catch { return }
    for (const e of ds) {
      const f = join(p, e.name)
      if (e.isDirectory()) walk(f, depth + 1, out)
      else if (/\.(js|mjs|cjs)$/.test(e.name)) out.push(f)
    }
  }
  for (const dir of dirs) {
    try { readFileSync(join(dir, 'package.json'), 'utf8') } catch { continue }
    const out = []
    walk(join(dir, 'dist'), 0, out)
    if (out.length === 0) walk(join(dir, 'lib'), 0, out)
    for (const f of out) {
      try {
        if (statSync(f).size <= 4e6) texts.push(readFileSync(f, 'utf8'))
      } catch {}
    }
  }
  return texts
}

function runAll() {
  const results = []
  // 1. closer
  results.push(measure('closer/invalid-multi-site', () => core.closeMissingDelimiter(CLOSER_INVALID_MULTI_SITE), 5000))
  results.push(measure('closer/fused-20-sites', () => core.closeMissingDelimiter(CLOSER_FUSED_20_SITES), 2000))
  results.push(measure('closer/truncated-single', () => core.closeMissingDelimiter(CLOSER_TRUNCATED_SINGLE), 5000))
  results.push(measure('closer/valid-missing-closer', () => core.closeMissingDelimiter(missingCloserFixture.arguments), 2000))

  // 2. reseal
  results.push(measure('reseal/non-reseal-multi-comma', () => core.resealToolCallArguments(RESEAL_NO_NEWLINE_MULTI_COMMA), 10000))
  results.push(measure('reseal/newline-non-reseal-multi-comma', () => core.resealToolCallArguments(RESEAL_WITH_NEWLINE_NON_RESEAL), 1000))
  results.push(measure('reseal/bare-value-fixture', () => core.resealToolCallArguments(bareFixture.arguments), 2000))

  // 3. toolcall-repair + C++ JSON.parse floor
  const validCall = { id: 'c1', name: 'write', arguments: SINGLE_1K }
  const fusedCall = { id: fusedFixture.call_id, name: fusedFixture.tool, arguments: fusedFixture.arguments }
  const closerCall = { id: missingCloserFixture.call_id, name: missingCloserFixture.tool, arguments: missingCloserFixture.arguments }
  const brokenMultiCall = { id: 'c_bad', name: 'write', arguments: CLOSER_INVALID_MULTI_SITE }
  results.push(measure('toolcall-repair/unchanged-single-1k', () => core.repairToolCallArguments(validCall), 10000))
  results.push(measure('toolcall-repair/fused-real-fixture', () => core.repairToolCallArguments(fusedCall), 5000))
  results.push(measure('toolcall-repair/malformed-missing-closer', () => core.repairToolCallArguments(closerCall), 2000))
  results.push(measure('toolcall-repair/malformed-unrepairable', () => core.repairToolCallArguments(brokenMultiCall), 5000))
  results.push(measure('floor/native-json-parse-1k', () => JSON.parse(SINGLE_1K), 10000))

  // 4. json-split
  results.push(measure('json-split/single-1k', () => core.splitTopLevelJsonObjects(SINGLE_1K), 10000))
  results.push(measure('json-split/fused-2', () => core.splitTopLevelJsonObjects(FUSED_2), 20000))
  results.push(measure('json-split/large-32k', () => core.splitTopLevelJsonObjects(LARGE_32K), 500))
  results.push(measure('json-split/isFused-single-1k', () => core.isFusedJsonObjectText(SINGLE_1K), 10000))

  // 5. redact
  results.push(measure('redact/clean-1k', () => core.redact(REDACT_CLEAN_1K), 10000))
  results.push(measure('redact/dirty-1k', () => core.redact(REDACT_DIRTY_1K), 2000))
  results.push(measure('redact/redactValue-50-keys', () => core.redactValue(REDACT_OBJ_50), 1000))

  // 6. capabilityDrift
  results.push(measure('capabilityDrift/1k-calls', () => core.lostTools(CAP_1K_HEADERS, CAP_1K_CALLS), 20, 9, 1))
  results.push(measure('capabilityDrift/5k-calls', () => core.lostTools(CAP_5K_HEADERS, CAP_5K_CALLS), 3, 7, 1))

  // 7. registry lookup
  results.push(measure('registry/findPatch-batch', () => {
    const a = core.findPatch('P-0001')
    const b = core.findPatch('P-0030')
    const c = core.findPatch('P-0055')
    const d = core.findPatch('P-9999')
    return a && b && c && d === undefined
  }, 50000))

  // 8. seams-fs + decomposed OS fs I/O vs JS scan
  const fixtureProfile = abs('tests/fixtures/seams-profile/conflict')
  results.push(measure('seams-fs/fixture-profile', () => core.scanProfile(fixtureProfile), 100, 9, 2))
  const desktopProfile = join(homedir(), '.dsh', 'profiles', 'desktop')
  if (existsSync(desktopProfile)) {
    const preloadedTexts = collectProfileSourceTexts(desktopProfile)
    results.push(measure('seams-fs/real-desktop-profile', () => core.scanProfile(desktopProfile), 1, 5, 1))
    results.push(measure('floor/seams-desktop-os-fs-io', () => collectProfileSourceTexts(desktopProfile), 1, 5, 1))
    results.push(measure('seams-fs/desktop-js-scan-only', () => {
      let count = 0
      for (const text of preloadedTexts) {
        count += core.reservedUsesIn(text, ['remedy_unattributed']).length
        count += core.registrationsIn(text).length
      }
      return count
    }, 3, 7, 1))
  }

  return results
}

const current = runAll()
const saveBaseline = flag('save-baseline', '')
if (saveBaseline) {
  const payload = {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    host: { node: process.version, platform: process.platform, arch: process.arch },
    benchmarks: current,
    sink,
  }
  writeFileSync(saveBaseline, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  process.stdout.write(`SAVED_BASELINE ${saveBaseline} (${current.length} benchmarks)\n`)
  process.exit(0)
}

const baselinePath = flag('baseline', '')
let baselineMap = new Map()
if (baselinePath && existsSync(baselinePath)) {
  const baseJson = JSON.parse(readFileSync(baselinePath, 'utf8'))
  for (const row of baseJson.benchmarks ?? []) baselineMap.set(row.name, row)
}

const rows = current.map((row) => {
  const prev = baselineMap.get(row.name)
  const speedup = prev ? Number((prev.median_us / row.median_us).toFixed(2)) : null
  return {
    ...row,
    ...(prev ? { baseline_median_us: prev.median_us, baseline_p95_us: prev.p95_us, baseline_ops_sec: prev.ops_sec, speedup_x: speedup } : {}),
  }
})

for (const r of rows) {
  const sp = r.speedup_x !== undefined ? ` | before ${r.baseline_median_us}us -> after ${r.median_us}us | ${r.speedup_x}x` : ` | ${r.median_us}us (p95 ${r.p95_us}us, ${r.ops_sec} ops/s)`
  process.stdout.write(`${r.name.padEnd(40)}${sp}\n`)
}

const stampArg = flag('stamp', '')
if (stampArg) {
  const stamp = isoStamp(stampArg)
  if (stamp === null) {
    process.stderr.write('bench_core: --stamp must be ISO-8601\n')
    process.exit(2)
  }
  const byName = new Map(rows.map((r) => [r.name, r]))
  const jsonParseFloor = byName.get('floor/native-json-parse-1k')
  const toolUnchanged = byName.get('toolcall-repair/unchanged-single-1k')
  const isFused = byName.get('json-split/isFused-single-1k')
  const desktopTotal = byName.get('seams-fs/real-desktop-profile')
  const desktopIoFloor = byName.get('floor/seams-desktop-os-fs-io')
  const desktopJsScan = byName.get('seams-fs/desktop-js-scan-only')

  const payload = {
    schema_version: 1,
    produced_by: 'scripts/bench_core.mjs',
    generated_at: stamp,
    host: { node: process.version, platform: process.platform, arch: process.arch },
    benchmarks: rows,
    decomposed_floors: {
      native_json_parse_1k_us: jsonParseFloor?.median_us ?? null,
      unchanged_single_1k_vs_json_parse_ratio:
        jsonParseFloor && toolUnchanged ? Number((toolUnchanged.median_us / jsonParseFloor.median_us).toFixed(2)) : null,
      is_fused_single_1k_vs_json_parse_ratio:
        jsonParseFloor && isFused ? Number((isFused.median_us / jsonParseFloor.median_us).toFixed(2)) : null,
      seams_desktop_total_us: desktopTotal?.median_us ?? null,
      seams_desktop_os_fs_io_floor_us: desktopIoFloor?.median_us ?? null,
      seams_desktop_js_scan_only_us: desktopJsScan?.median_us ?? null,
      seams_desktop_js_scan_speedup_x: desktopJsScan?.speedup_x ?? null,
    },
    limits: [
      'single-machine micro-benchmark; absolute microseconds vary with CPU/OS cache state, speedup ratios and decomposed floors isolate JS CPU gains from C++ JSON.parse and OS fs I/O bounds',
    ],
  }
  const out = flag('out', `data/results/bench-core-${stamp.replaceAll(':', '-')}.json`)
  const text = `${JSON.stringify(payload, null, 2)}\n`
  mkdirSync(abs('data/results'), { recursive: true })
  writeFileSync(abs(out), text, 'utf8')
  writeFileSync(abs(`${out}.sha256`), `${sha256(text)}\n`, 'utf8')
  process.stdout.write(`RECORDED ${out}\nsha256 ${sha256(text)}\n`)
}
