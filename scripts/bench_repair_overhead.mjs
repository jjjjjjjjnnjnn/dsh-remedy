#!/usr/bin/env node
/**
 * Reproducible micro-benchmark for `dsh-remedy` plugin/CLI hot paths +
 * decomposed lower-bound floors (V8 `async function*` microtasks and native
 * C++ `zstdDecompressSync`).
 *
 *   node scripts/bench_repair_overhead.mjs --save-baseline <path>
 *   node scripts/bench_repair_overhead.mjs --baseline <path> --stamp <ISO>
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { abs, isoStamp, sha256 } from './lib/kit.mjs'

const argv = process.argv.slice(2)
const flag = (name, fallback) => {
  const index = argv.indexOf(`--${name}`)
  return index === -1 ? fallback : argv[index + 1]
}

const saveBaseline = flag('save-baseline', '')
const baselinePath = flag('baseline', '')
const stamp = isoStamp(flag('stamp', new Date().toISOString()))
if (stamp === null) {
  process.stderr.write('bench_repair_overhead: --stamp must be ISO-8601\n')
  process.exit(2)
}

const { createRemedy, decompressSessionLog, repairStream, RemedyMonitor } = await import(
  new URL('../packages/plugin/dist/index.js', import.meta.url).href
)
const { scanSessionText, scanSessions } = await import(
  new URL('../packages/plugin/dist/session-scan.js', import.meta.url).href
)
const { readProfileConfig, explainRows } = await import(
  new URL('../packages/plugin/dist/explain-command.js', import.meta.url).href
)

const { plugin, monitor } = createRemedy()

const listeners = new Map()
plugin.apply(
  {
    on(event, listener) {
      listeners.set(event, listener)
      return () => {}
    },
    logger: { info() {}, warn() {} },
  },
  { log: false },
)
const wrap = listeners.get('llm/stream')
if (typeof wrap !== 'function') {
  process.stderr.write('bench_repair_overhead: the built plugin did not register an llm/stream listener\n')
  process.exit(3)
}

async function* textTurn(count) {
  yield { type: 'block-start', index: 0, blockType: 'text' }
  for (let index = 0; index < count; index += 1) {
    yield { type: 'text-delta', index: 0, text: 'lorem ipsum dolor sit amet ' }
  }
  yield { type: 'block-end', index: 0, block: { type: 'text', text: 'x' } }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

const ARGS = JSON.stringify({ path: 'src/very/long/path/name.ts', content: 'x'.repeat(2000) })
const PIECE = 20

async function* toolTurn(calls) {
  for (let call = 0; call < calls; call += 1) {
    yield { type: 'block-start', index: call, blockType: 'tool-call' }
    for (let offset = 0; offset < ARGS.length; offset += PIECE) {
      yield {
        type: 'tool-call-delta',
        index: call,
        id: `call_${call}`,
        ...(call === 0 ? { name: 'write' } : {}),
        argumentsDelta: ARGS.slice(offset, offset + PIECE),
      }
    }
    yield {
      type: 'block-end',
      index: call,
      block: { type: 'tool-call', id: `call_${call}`, name: 'write', arguments: ARGS },
    }
  }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

async function* fusedTurn() {
  yield { type: 'block-start', index: 0, blockType: 'tool-call' }
  yield {
    type: 'tool-call-delta',
    index: 0,
    id: 'call_fused',
    name: 'write',
    argumentsDelta: '{"path":"a.ts"}{"path":"b.ts"}',
  }
  yield {
    type: 'finish',
    reason: {
      kind: 'error',
      failure: {
        code: 'MALFORMED_RESPONSE',
        message:
          'Tool call "write": Unexpected non-whitespace character after JSON at position 14\n\nReceived arguments:\n{"path":"a.ts"}{"path":"b.ts"}',
      },
    },
  }
}

async function* foreignTurn(count) {
  yield { type: 'foreign-neighbor-chunk', weird: true }
  for (let i = 0; i < count; i += 1) {
    yield { type: 'text-delta', index: 0, text: 'pass-through delta ' }
  }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

async function* barePassThrough(source) {
  for await (const chunk of source) {
    yield chunk
  }
}

const tools = [{ name: 'write', parameters: { required: ['path'], properties: { path: { type: 'string' } } } }]

async function consume(iterable) {
  let chunks = 0
  for await (const _ of iterable) chunks += 1
  return chunks
}

const median = (values) => {
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.floor(sorted.length / 2)]
}

const scenarios = []
const failures = []

async function bench(name, makeSource, runs) {
  // Warm up once outside timed samples to avoid cold JIT skew.
  await consume(makeSource())
  await consume(wrap({ tools }, () => makeSource()))

  const control = []
  const wrapped = []
  let chunks = 0
  for (let run = 0; run < runs; run += 1) {
    const start = performance.now()
    chunks = await consume(makeSource())
    control.push(performance.now() - start)

    const startWrapped = performance.now()
    chunks = await consume(wrap({ tools }, () => makeSource()))
    wrapped.push(performance.now() - startWrapped)
  }
  const base = median(control)
  const withPlugin = median(wrapped)
  const delta = withPlugin - base
  const nsPerChunk = (delta * 1e6) / chunks

  if (chunks === 0) failures.push(`${name}: consumed no chunks`)
  if (nsPerChunk < 0) failures.push(`${name}: the wrapped run was faster than the control (${nsPerChunk.toFixed(0)} ns/chunk)`)
  if (nsPerChunk > 100_000) failures.push(`${name}: ${nsPerChunk.toFixed(0)} ns/chunk is above the 100 µs sanity ceiling`)

  scenarios.push({
    name,
    chunks,
    runs,
    control_ms_median: Number(base.toFixed(2)),
    wrapped_ms_median: Number(withPlugin.toFixed(2)),
    delta_ms: Number(delta.toFixed(2)),
    ns_per_chunk: Number(nsPerChunk.toFixed(0)),
  })
}

await bench('text: 4000 deltas', () => textTurn(4000), 7)
await bench('tools: 50 calls, 4 KB arguments each', () => toolTurn(50), 3)
await bench('fusion: one proven repair', () => fusedTurn(), 9)

const counters = monitor.counters()
if (counters.repaired < 1) failures.push(`the fusion scenario repaired ${counters.repaired} call(s), not at least one`)

// Detailed micro-benchmarks (sync + async) with warmup & calibration
let sink = 0
function summarize(name, iters, samples, perSampleUs) {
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

function measureSync(name, fn, samples = 9, warmup = 2) {
  let iters = 1
  for (;;) {
    const t0 = performance.now()
    for (let i = 0; i < iters; i += 1) {
      const r = fn()
      if (r !== undefined && r !== null) sink ^= 1
    }
    if (performance.now() - t0 >= 8 || iters >= 65_536) break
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
    perSampleUs.push(((performance.now() - start) * 1000) / iters)
  }
  return summarize(name, iters, samples, perSampleUs)
}

async function measureAsync(name, fn, samples = 7, warmup = 2) {
  let iters = 1
  for (;;) {
    const t0 = performance.now()
    for (let i = 0; i < iters; i += 1) {
      const r = await fn()
      if (r !== undefined && r !== null) sink ^= 1
    }
    if (performance.now() - t0 >= 8 || iters >= 2048) break
    iters *= 2
  }
  for (let w = 0; w < warmup; w += 1) {
    for (let i = 0; i < iters; i += 1) {
      const r = await fn()
      if (r !== undefined && r !== null) sink ^= 1
    }
  }
  const perSampleUs = []
  for (let s = 0; s < samples; s += 1) {
    const start = performance.now()
    for (let i = 0; i < iters; i += 1) {
      const r = await fn()
      if (r !== undefined && r !== null) sink ^= 1
    }
    perSampleUs.push(((performance.now() - start) * 1000) / iters)
  }
  return summarize(name, iters, samples, perSampleUs)
}

function buildSessionText(lineCount) {
  const fused = '{"command":"ls -la"}{"path":"a.ts"}'
  const out = [
    JSON.stringify({ type: 'session', seq: 0, time: 1_760_000_000_000, createdAt: 1_760_000_000_000 }),
    JSON.stringify({
      type: 'request/header',
      seq: 1,
      time: 1_760_000_000_010,
      data: { reason: 'initial', header: { tools: [{ name: 'ops_bash' }, { name: 'read' }] } },
    }),
  ]
  for (let i = 2; i < lineCount; i += 1) {
    const mod = i % 10
    if (mod === 0) {
      out.push(
        JSON.stringify({
          type: 'assistant/attempt',
          seq: i,
          time: 1_760_000_000_000 + i * 100,
          data: {
            turn: Math.floor(i / 10),
            step: 1,
            stream: [{ type: 'tool-call-chunks', index: 0, id: `call_${i}`, name: 'ops_bash', args: [fused] }],
          },
        }),
      )
    } else if (mod === 3) {
      out.push(
        JSON.stringify({
          type: 'assistant/message',
          seq: i,
          time: 1_760_000_000_000 + i * 100,
          data: { turn: Math.floor(i / 10), step: 1, message: { content: [{ type: 'text', text: 'done' }] } },
        }),
      )
    } else if (mod === 5) {
      out.push(
        JSON.stringify({
          type: 'turn/end',
          seq: i,
          time: 1_760_000_000_000 + i * 100,
          data: { turn: Math.floor(i / 10), reason: { kind: 'completed' } },
        }),
      )
    } else if (mod === 9) {
      out.push(
        JSON.stringify({
          type: 'turn/end',
          seq: i,
          time: 1_760_000_000_000 + i * 100,
          data: {
            turn: Math.floor(i / 10),
            reason: {
              kind: 'error',
              error: {
                code: 'MALFORMED_RESPONSE',
                message: `Tool call "ops_bash": Unexpected non-whitespace\n\nReceived arguments:\n${fused}`,
              },
            },
          },
        }),
      )
    } else {
      out.push(
        JSON.stringify({
          type: 'step/end',
          seq: i,
          time: 1_760_000_000_000 + i * 100,
          data: { turn: Math.floor(i / 10), step: mod, payload: 'padding-'.repeat(8) },
        }),
      )
    }
  }
  return out.join('\n')
}

const SESSION_301 = buildSessionText(301)
const SESSION_DENSE = buildSessionText(4500)
const SESSION_BATCH_20 = Array.from({ length: 20 }, (_, i) => ({
  label: `session-${i}.jsonl`,
  text: buildSessionText(150),
}))

const PLAIN_100KB = buildSessionText(500)
const SINGLE_FRAME_ZSTD = zstdCompressSync(Buffer.from(PLAIN_100KB, 'utf8'))
const MULTI_FRAME_PARTS = Array.from({ length: 10 }, (_, i) =>
  zstdCompressSync(Buffer.from(`{"type":"step/end","seq":${i},"data":{"msg":"frame-${i}-payload-${'x'.repeat(200)}"}}\n`, 'utf8')),
)
const MULTI_FRAME_ZSTD_10 = Buffer.concat(MULTI_FRAME_PARTS)

const workDir = mkdtempSync(join(tmpdir(), 'bench-remedy-'))
const profileYamlPath = join(workDir, 'cordis.patch.yml')
writeFileSync(
  profileYamlPath,
  [
    '# synthetic profile',
    '- id: agent-default-model',
    '  config:',
    '    provider: deepseek',
    '    model: deepseek-reasoner',
    '    reasoningEffort: high',
    '- id: remedy-stream',
    '  name: dsh-remedy',
    '  config:',
    '    repair: true',
    '    retryOnMalformed: 2',
    '    maxCalls: 8',
    '    log: false',
  ].join('\n'),
  'utf8',
)

const BENCH_ERROR_CODES = {
  MALFORMED_RESPONSE: 18,
  UNSUPPORTED_REASONING_EFFORT: 7,
  MISSING_CREDENTIAL: 4,
  INVALID_REQUEST: 2,
  SERVER: 9,
  TRANSPORT: 3,
}
const BENCH_CENSUS = { completed: 120, max_tokens: 5, aborted: 2, error: 43 }

let current = []
try {
  // 1. session-scan + C++ JSON.parse floor
  current.push(measureSync('session-scan/301-lines', () => scanSessionText(SESSION_301, 'bench-301.jsonl'), 9, 2))
  current.push(measureSync('session-scan/dense-multi-mb', () => scanSessionText(SESSION_DENSE, 'bench-dense.jsonl'), 7, 1))
  current.push(
    measureSync(
      'floor/native-json-parse-session-dense',
      () => {
        let count = 0
        let pos = 0
        const len = SESSION_DENSE.length
        while (pos <= len) {
          let end = SESSION_DENSE.indexOf('\n', pos)
          if (end === -1) end = len
          const line = SESSION_DENSE.slice(pos, end)
          if (line.length > 0 && JSON.parse(line) !== null) count += 1
          if (end === len) break
          pos = end + 1
        }
        return count
      },
      7,
      1,
    ),
  )
  current.push(measureSync('session-scan/scanSessions-20-files', () => scanSessions(SESSION_BATCH_20, 'batch'), 7, 1))

  // 2. session-log + C++ zstdDecompressSync floor
  current.push(measureSync('session-log/single-frame-zstd', () => decompressSessionLog(SINGLE_FRAME_ZSTD), 9, 2))
  current.push(measureSync('floor/native-zstd-decompress-single', () => zstdDecompressSync(SINGLE_FRAME_ZSTD).toString('utf8'), 9, 2))
  current.push(measureSync('session-log/multi-frame-zstd-10', () => decompressSessionLog(MULTI_FRAME_ZSTD_10), 9, 2))
  current.push(
    measureSync(
      'floor/native-zstd-decompress-multi-10',
      () => Buffer.concat(MULTI_FRAME_PARTS.map((p) => zstdDecompressSync(p))).toString('utf8'),
      9,
      2,
    ),
  )
  current.push(measureSync('session-log/plain-jsonl-100kb', () => decompressSessionLog(Buffer.from(PLAIN_100KB, 'utf8')), 9, 2))

  // 3. repair-stream + V8 async function* floor
  const streamMon = new RemedyMonitor()
  current.push(await measureAsync('repair-stream/100-text-deltas', () => consume(repairStream(textTurn(100), streamMon)), 9, 2))
  current.push(await measureAsync('floor/bare-async-gen-100', () => consume(barePassThrough(textTurn(100))), 9, 2))
  current.push(await measureAsync('repair-stream/4000-text-deltas', () => consume(repairStream(textTurn(4000), streamMon)), 7, 1))
  current.push(await measureAsync('floor/bare-async-gen-4000', () => consume(barePassThrough(textTurn(4000))), 7, 1))
  current.push(await measureAsync('repair-stream/fused-tool-call', () => consume(repairStream(fusedTurn(), streamMon, { tools })), 9, 2))
  current.push(await measureAsync('repair-stream/foreign-fail-open-100', () => consume(repairStream(foreignTurn(100), streamMon)), 9, 2))
  current.push(await measureAsync('repair-stream/50-tool-calls-4kb', () => consume(repairStream(toolTurn(50), streamMon, { tools })), 5, 1))
  current.push(await measureAsync('floor/bare-async-gen-50-tool-calls', () => consume(barePassThrough(toolTurn(50))), 5, 1))

  // 4. explain helpers
  current.push(measureSync('explain/readProfileConfig', () => readProfileConfig(profileYamlPath), 9, 2))
  const cfg = readProfileConfig(profileYamlPath)
  current.push(measureSync('explain/explainRows', () => explainRows(BENCH_CENSUS, BENCH_ERROR_CODES, cfg), 9, 2))
} finally {
  rmSync(workDir, { recursive: true, force: true })
}

if (saveBaseline) {
  const baselinePayload = {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    host: { node: process.version, platform: process.platform, arch: process.arch },
    scenarios,
    benchmarks: current,
    sink,
  }
  mkdirSync(dirname(saveBaseline), { recursive: true })
  writeFileSync(saveBaseline, `${JSON.stringify(baselinePayload, null, 2)}\n`, 'utf8')
  process.stdout.write(`SAVED_BASELINE ${saveBaseline} (${current.length} benchmarks)\n`)
  process.exit(0)
}

if (failures.length > 0) {
  process.stderr.write(`bench_repair_overhead: the run is not what this record claims:\n  ${failures.join('\n  ')}\n`)
  process.exit(4)
}

const baselineMap = new Map()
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

const byName = new Map(rows.map((r) => [r.name, r]))
const scanDense = byName.get('session-scan/dense-multi-mb')
const scanDenseFloor = byName.get('floor/native-json-parse-session-dense')
const rs100 = byName.get('repair-stream/100-text-deltas')
const floor100 = byName.get('floor/bare-async-gen-100')
const rs4000 = byName.get('repair-stream/4000-text-deltas')
const floor4000 = byName.get('floor/bare-async-gen-4000')
const rs50 = byName.get('repair-stream/50-tool-calls-4kb')
const floor50 = byName.get('floor/bare-async-gen-50-tool-calls')
const zstdSingle = byName.get('session-log/single-frame-zstd')
const zstdSingleFloor = byName.get('floor/native-zstd-decompress-single')
const zstdMulti = byName.get('session-log/multi-frame-zstd-10')
const zstdMultiFloor = byName.get('floor/native-zstd-decompress-multi-10')

const decomposedFloors = {
  native_json_parse_session_dense_us: scanDenseFloor?.median_us ?? null,
  session_scan_dense_vs_json_parse_ratio:
    scanDense && scanDenseFloor ? Number((scanDense.median_us / scanDenseFloor.median_us).toFixed(3)) : null,
  bare_async_gen_100_us: floor100?.median_us ?? null,
  repair_stream_100_wrapper_delta_us: rs100 && floor100 ? Number((rs100.median_us - floor100.median_us).toFixed(4)) : null,
  repair_stream_100_ns_per_chunk_over_bare_gen: rs100 && floor100 ? Number((((rs100.median_us - floor100.median_us) * 1000) / 103).toFixed(1)) : null,
  bare_async_gen_4000_us: floor4000?.median_us ?? null,
  repair_stream_4000_wrapper_delta_us: rs4000 && floor4000 ? Number((rs4000.median_us - floor4000.median_us).toFixed(4)) : null,
  repair_stream_4000_ns_per_chunk_over_bare_gen: rs4000 && floor4000 ? Number((((rs4000.median_us - floor4000.median_us) * 1000) / 4003).toFixed(1)) : null,
  bare_async_gen_50_tool_calls_us: floor50?.median_us ?? null,
  repair_stream_50_tool_calls_wrapper_delta_us: rs50 && floor50 ? Number((rs50.median_us - floor50.median_us).toFixed(4)) : null,
  native_zstd_single_floor_us: zstdSingleFloor?.median_us ?? null,
  session_log_single_vs_zstd_floor_ratio:
    zstdSingle && zstdSingleFloor ? Number((zstdSingle.median_us / zstdSingleFloor.median_us).toFixed(3)) : null,
  native_zstd_multi_10_floor_us: zstdMultiFloor?.median_us ?? null,
  session_log_multi_10_vs_zstd_floor_ratio:
    zstdMulti && zstdMultiFloor ? Number((zstdMulti.median_us / zstdMultiFloor.median_us).toFixed(3)) : null,
}

const payload = {
  schema_version: 1,
  produced_by: 'scripts/bench_repair_overhead.mjs',
  generated_at: stamp,
  question: 'What does the llm/stream repair wrapper cost per chunk, against iterating the same stream without it?',
  host: { node: process.version, platform: process.platform, arch: process.arch },
  method:
    'createRemedy() from the built plugin, mounted on a minimal context; the control consumes the same async generator without the listener; median of the runs listed per scenario, plus calibrated microbenchmarks and decomposed V8/C++ floors',
  scenarios,
  benchmarks: rows,
  decomposed_floors: decomposedFloors,
  repair: { repaired: counters.repaired, reason: 'the third scenario is a proven fusion, so a wrapper that never ran would show zero here' },
  limits: [
    'one machine and one node build; absolute milliseconds move with the host, the ratio is the claim',
    'synthetic chunks: real turns spend most of their time waiting on the provider, so this measures the tax, not the turn',
    'the wrapper is synchronous by contract; a thenable stream re-enters through .then and is not exercised here',
  ],
}

for (const scenario of scenarios) {
  process.stdout.write(`${scenario.name}: +${scenario.delta_ms} ms over ${scenario.chunks} chunks (${scenario.ns_per_chunk} ns/chunk)\n`)
}
for (const r of rows) {
  const sp = r.speedup_x !== undefined ? ` | before ${r.baseline_median_us}us -> after ${r.median_us}us | ${r.speedup_x}x` : ` | ${r.median_us}us (p95 ${r.p95_us}us, ${r.ops_sec} ops/s)`
  process.stdout.write(`${r.name.padEnd(40)}${sp}\n`)
}

if (argv.includes('--dry-run')) process.exit(0)

const text = `${JSON.stringify(payload, null, 2)}\n`
const out = flag('out', `data/results/bench-repair-${stamp.replaceAll(':', '-')}.json`)
const outPath = isAbsolute(out) ? out : abs(out)
if (existsSync(outPath)) {
  process.stderr.write(`bench_repair_overhead: refusing to overwrite ${out}\n`)
  process.exit(2)
}
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, text, 'utf8')
writeFileSync(`${outPath}.sha256`, `${sha256(text)}\n`, 'utf8')
process.stdout.write(`RECORDED ${out}\nsha256 ${sha256(text)}\n`)
