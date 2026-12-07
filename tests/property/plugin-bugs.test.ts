import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { zstdCompressSync } from 'node:zlib'
import {
  createRemedy,
  decompressSessionLog,
  makeFailureListener,
  makeNamer,
  RemedyMonitor,
  repairStream,
  RETRY_CACHE_LIMIT,
} from 'dsh-remedy'
import { UNATTRIBUTED_NAME, type StreamChunk } from 'dsh-remedy/repair-stream'
import { scanSessions, scanSessionText } from 'dsh-remedy/session-scan'
import { PATCHES } from 'dsh-remedy-core'
import { isEntryPoint } from '../../packages/plugin/dist/cli.js'
import { parseArgs, USAGE } from '../../packages/plugin/dist/cli-args.js'
import { explainRows } from '../../packages/plugin/dist/explain-command.js'
import { array, bool, forall, int, json, makeRng, pickGen, string } from './harness.ts'

async function* fromChunks(chunks: readonly unknown[]): AsyncGenerator<unknown> {
  for (const chunk of chunks) yield chunk
}

async function collect(chunks: readonly unknown[], options: Parameters<typeof repairStream>[2] = {}) {
  const monitor = new RemedyMonitor()
  const out: StreamChunk[] = []
  let thrown: unknown = null
  try {
    for await (const chunk of repairStream(fromChunks(chunks), monitor, options)) out.push(chunk)
  } catch (err) {
    thrown = err
  }
  return { out, thrown, counters: monitor.counters(), events: monitor.events() }
}

const TOOL_GEN = pickGen(['read', 'write', 'ops_bash', 'ops_stat', 'edit'])
const CLI_PATH = fileURLToPath(new URL('../../packages/plugin/dist/cli.js', import.meta.url))

test('P-0001: repairStream splits arbitrary fused JSON objects on block-end and error-finish/throw', async () => {
  const rng = makeRng(0x10001)
  for (let i = 0; i < 60; i += 1) {
    const count = rng.int(2, 4)
    const objs = Array.from({ length: count }, (_, idx) => ({ k: idx, v: `val_${rng.nat(99)}` }))
    const fused = objs.map((o) => JSON.stringify(o)).join('')
    const tool = rng.pick(['read', 'write', 'ops_bash'])
    const id = `call_${i}`

    // Path A: block-end with fused arguments
    const resA = await collect([
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'block-end', index: 0, block: { type: 'tool-call', id, name: tool, arguments: fused } },
      { type: 'finish', reason: { kind: 'stop' } },
    ])
    assert.equal(resA.thrown, null)
    assert.equal(resA.counters.repaired, 1)
    assert.equal(resA.out.filter((c) => c.type === 'block-end').length, count)

    // Path B: error finish before block-end
    const resB = await collect([
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'tool-call-delta', index: 0, id, name: tool, argumentsDelta: fused.slice(0, 7) },
      { type: 'tool-call-delta', index: 0, id, name: tool, argumentsDelta: fused.slice(7) },
      { type: 'finish', reason: { kind: 'error', failure: { code: 'MALFORMED_RESPONSE', message: 'fused' } } },
    ])
    assert.equal(resB.thrown, null)
    assert.equal(resB.counters.repaired, 1)
    assert.equal(resB.out.at(-1)?.type, 'finish')
    const fin = resB.out.at(-1)
    if (fin?.type === 'finish') assert.equal(fin.reason.kind, 'stop')
  }
})

test('P-0002: replayState preserved, name-change refused, non-string delta ignored, maxCalls & block-start enforced', async () => {
  const rng = makeRng(0x10002)
  for (let i = 0; i < 40; i += 1) {
    const replayState = { step: i, token: `tok_${rng.nat(999)}` }
    const res = await collect([
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'tool-call-delta', index: 0, id: 'c0', name: 'edit', argumentsDelta: '{"a":1}' },
      { type: 'tool-call-delta', index: 0, id: 'c0', name: 'edit', argumentsDelta: undefined },
      { type: 'tool-call-delta', index: 0, id: 'c0', name: 'edit', argumentsDelta: '{"b":2}' },
      { type: 'finish', replayState, reason: { kind: 'error', failure: { code: 'MALFORMED_RESPONSE', message: 'fusion' } } },
    ])
    assert.equal(res.counters.repaired, 1)
    assert.equal(res.counters.errors, 1)
    const fin = res.out.at(-1)
    assert.equal(fin?.type, 'finish')
    if (fin?.type === 'finish') assert.deepEqual(fin.replayState, replayState)

    // BS-11: every block-end has a prior block-start for its index
    const started = new Set<number>()
    for (const c of res.out) {
      if (c.type === 'block-start') started.add(c.index)
      if (c.type === 'block-end') assert.ok(started.has(c.index))
    }

    // Name change aborts rescue
    const conflict = await collect([
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'tool-call-delta', index: 0, id: 'c1', name: 'read', argumentsDelta: '{"a":1}' },
      { type: 'tool-call-delta', index: 0, id: 'c1', name: 'write', argumentsDelta: '{"b":2}' },
      { type: 'finish', reason: { kind: 'error', failure: { code: 'MALFORMED_RESPONSE', message: 'fusion' } } },
    ])
    assert.equal(conflict.counters.repaired, 0)
    assert.equal(conflict.counters.refused, 1)
  }
})

test('P-0003: refusal observability, max-tokens withdrawal, and consumer-abort never read quiet', async () => {
  const rng = makeRng(0x10003)
  for (let i = 0; i < 40; i += 1) {
    // Plain broken JSON -> refused only, never fused/unrepaired
    const plainBad = await collect([
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c0', name: 'edit', arguments: `{"x":${rng.nat(50)}` } },
      { type: 'finish', reason: { kind: 'stop' } },
    ])
    assert.equal(plainBad.counters.fused, 0)
    assert.equal(plainBad.counters.unrepaired, 0)
    assert.equal(plainBad.counters.refused, 1)

    // Truncated stream withdraws proven repair without rejected event
    const trunc = await collect([
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c1', name: 'edit', arguments: '{"a":1}{"b":2}' } },
      { type: 'finish', reason: { kind: 'max-tokens' } },
    ])
    assert.equal(trunc.counters.truncated, 1)
    assert.equal(trunc.counters.repaired, 0)
    assert.equal(trunc.events.some((e) => e.kind === 'rejected'), false)

    // Consumer abort raises consumer-abort and is not quiet
    const mon = new RemedyMonitor()
    for await (const c of repairStream(
      fromChunks([
        { type: 'block-start', index: 0, blockType: 'tool-call' },
        { type: 'tool-call-delta', index: 0, id: 'c2', name: 'edit', argumentsDelta: '{"a":1}{"b":2}' },
        { type: 'finish', reason: { kind: 'stop' } },
      ]),
      mon,
    )) {
      if (c.type === 'block-start') break
    }
    assert.notEqual(mon.verdict().state, 'quiet')
    assert.ok(mon.events().some((e) => e.kind === 'rejected' && e.code === 'consumer-abort'))
  }
})

test('P-0004: decompressSessionLog & scanSessionText redact paths across platforms and isolate unreadable lines', () => {
  forall(
    array(pickGen(['alice', 'bob_9', 'carol']), 3, 1),
    (users) => {
      const lines = users.map((u, idx) =>
        JSON.stringify({
          type: 'turn/end',
          seq: idx + 1,
          data: {
            turn: idx + 1,
            reason: {
              kind: 'error',
              error: {
                code: 'MALFORMED_RESPONSE',
                message: `Tool call "read": Unexpected\n\nReceived arguments:\n{"path":"C:\\\\Users\\\\${u}\\\\f.ts"}{"path":"/home/${u}/g.ts"}`,
              },
            },
          },
        }),
      )
      lines.push('not-json-at-all')
      const joined = `${lines.join('\n')}\n`
      const compressed = Buffer.concat([
        zstdCompressSync(Buffer.from(lines.slice(0, 1).join('\n') + '\n', 'utf8')),
        zstdCompressSync(Buffer.from(lines.slice(1).join('\n') + '\n', 'utf8')),
      ])
      assert.equal(decompressSessionLog(compressed), joined)
      assert.equal(decompressSessionLog(Buffer.from(joined, 'utf8')), joined)

      const report = scanSessionText(joined, `C:\\Users\\${users[0]}\\session.jsonl`)
      assert.equal(report.unreadable_lines, 1)
      assert.equal(report.fusion_failures, users.length)
      const serialized = JSON.stringify(report)
      for (const u of users) assert.equal(serialized.includes(u), false, `leaked user ${u}`)
    },
    { seed: 0x10004, runs: 80 },
  )
})

test('P-0006 & P-0009: turn census counts all endings and --since dates session headers via createdAt', () => {
  const endings = ['completed', 'max-tokens', 'aborted', 'error'] as const
  forall(
    array(pickGen(endings), 12, 1),
    (kinds) => {
      const baseTime = 1_760_000_000_000
      const cutoff = baseTime + 500
      const lines: string[] = [
        JSON.stringify({ type: 'session', seq: 0, createdAt: baseTime }),
      ]
      let expCompleted = 0
      let expMaxTokens = 0
      let expAborted = 0
      let expError = 0
      kinds.forEach((k, idx) => {
        const t = baseTime + (idx + 1) * 200
        if (t >= cutoff) {
          if (k === 'completed') expCompleted += 1
          else if (k === 'max-tokens') expMaxTokens += 1
          else if (k === 'aborted') expAborted += 1
          else expError += 1
        }
        lines.push(
          JSON.stringify({
            type: 'turn/end',
            seq: idx + 1,
            time: t,
            data: {
              turn: idx + 1,
              reason: k === 'error' ? { kind: 'error', error: { code: 'SERVER', message: 'busy' } } : { kind: k },
            },
          }),
        )
      })
      const report = scanSessionText(lines.join('\n'), 'census.jsonl', { since: cutoff })
      assert.equal(report.unreadable_lines, 0, 'session header must use createdAt without counting unreadable')
      assert.ok(report.before_since >= 1)
      assert.deepEqual(report.turns, {
        completed: expCompleted,
        max_tokens: expMaxTokens,
        aborted: expAborted,
        error: expError,
      })
    },
    { seed: 0x10006, runs: 200 },
  )
})

test('P-0010: CLI USAGE parity and parseArgs flag/command dispatch', () => {
  const cliSrc = readFileSync(new URL('../../packages/plugin/src/cli.ts', import.meta.url), 'utf8')
  const dispatched = [...cliSrc.matchAll(/case '([a-z-]+)':/g)].map((m) => m[1]!)
  for (const cmd of dispatched) {
    assert.ok(USAGE.includes(`dsh-remedy ${cmd}`), `USAGE missing ${cmd}`)
  }
  forall(
    pickGen(dispatched),
    (cmd) => {
      const parsed = parseArgs([cmd, '--json', '--max-calls', '4'])
      assert.equal(parsed.command, cmd)
      assert.equal(parsed.flags.get('json'), true)
      assert.equal(parsed.flags.get('max-calls'), '4')
    },
    { seed: 0x10010, runs: 60 },
  )
})

test('P-0011, P-0013 & P-0045: request-error retries only MALFORMED_RESPONSE, both seams share 256-entry namer', async () => {
  const diagnosedCodes = ['UNSUPPORTED_REASONING_EFFORT', 'INVALID_REQUEST', 'MISSING_CREDENTIAL', 'EMPTY_RESPONSE'] as const
  const controlCodes = ['IMAGE_OFFLOAD_REQUIRED', 'INVALID_CREDENTIAL', 'MISSING_CREDENTIAL'] as const
  const rng = makeRng(0x10011)

  let diagCount = 0
  let retryCount = 0
  const namer = makeNamer(() => { diagCount += 1 })
  const listener = makeFailureListener({ retryMax: 2, onRetry: () => { retryCount += 1 }, namer })
  const errNamer = (turn: number, step: number, code: string) =>
    namer.name(code, `${turn}:${step}`, 'refused')

  let nextCalls = 0
  const next = async () => { nextCalls += 1; return { kind: 'pass' } }

  // Diagnosed codes shared across both seams -> named once per (turn, step, code), never retried
  for (let i = 0; i < 40; i += 1) {
    const code = rng.pick(diagnosedCodes)
    const turn = i
    const step = rng.nat(3)
    const before = diagCount
    await listener({ turn, step, failure: { code, message: 'bad' } }, next)
    assert.equal(diagCount, before + 1)
    errNamer(turn, step, code)
    assert.equal(diagCount, before + 1, 'agent/error must share namer dedup with request-error')
  }
  assert.equal(retryCount, 0)

  // Control codes and aborted never retry
  for (const code of controlCodes) {
    const res = await listener({ turn: 999, step: 1, failure: { code, message: 'ctrl' } }, next)
    assert.deepEqual(res, { kind: 'pass' })
  }
  const abortedRes = await listener({ turn: 998, step: 1, failure: { code: 'MALFORMED_RESPONSE' }, signal: { aborted: true } }, next)
  assert.deepEqual(abortedRes, { kind: 'pass' })
  assert.equal(retryCount, 0)

  // MALFORMED_RESPONSE retries up to retryMax=2 per key, cache stays <= 256
  for (let k = 0; k < 300; k += 1) {
    const r1 = await listener({ turn: k, step: 0, failure: { code: 'MALFORMED_RESPONSE' } }, next)
    assert.deepEqual(r1, { kind: 'retry' })
    assert.ok(listener.cacheSize() <= RETRY_CACHE_LIMIT)
    assert.ok(namer.size() <= RETRY_CACHE_LIMIT)
  }
  const r2 = await listener({ turn: 299, step: 0, failure: { code: 'MALFORMED_RESPONSE' } }, next)
  const r3 = await listener({ turn: 299, step: 0, failure: { code: 'MALFORMED_RESPONSE' } }, next)
  assert.deepEqual(r2, { kind: 'retry' })
  assert.deepEqual(r3, { kind: 'pass' })
  assert.ok(nextCalls > 0)
})

test('P-0015 & B-04: createRemedy mounts exact seams without agent/pre-step and returns stream synchronously', async () => {
  const { plugin, monitor } = createRemedy()
  const mounted = new Map<string, (...args: unknown[]) => unknown>()
  plugin.apply(
    {
      on(ev, fn) {
        mounted.set(ev, fn as (...args: unknown[]) => unknown)
        return () => {}
      },
    },
    { log: false },
  )
  assert.deepEqual([...mounted.keys()].sort(), ['agent/error', 'agent/request-error', 'llm/stream'])
  assert.equal(mounted.has('agent/pre-step'), false)

  // B-04: sync return from next() -> sync AsyncIterable (not Promise)
  const wrap = mounted.get('llm/stream')!
  const syncStream = wrap({}, () => fromChunks([{ type: 'finish', reason: { kind: 'stop' } }])) as Record<PropertyKey, unknown>
  assert.equal(typeof syncStream['then'], 'undefined')
  assert.equal(typeof syncStream[Symbol.asyncIterator], 'function')
  for await (const _ of syncStream as unknown as AsyncIterable<unknown>) {}
  assert.equal(monitor.counters().streams, 1)

  // B-04: async thenable return from next() -> re-enters via .then()
  const asyncRes = wrap({}, () => Promise.resolve(fromChunks([{ type: 'finish', reason: { kind: 'stop' } }]))) as Promise<AsyncIterable<unknown>>
  assert.equal(typeof asyncRes.then, 'function')
  for await (const _ of await asyncRes) {}
  assert.equal(monitor.counters().streams, 2)
})

test('P-0016 & P-0025: explainRows reads PATCHES dynamically and separates null profile (unknown) from off ((no))', () => {
  const expectedCovered = new Set(PATCHES.flatMap((p) => p.failureClasses ?? []))
  const codeGen = pickGen([...expectedCovered, 'SERVER', 'TRANSPORT'])
  forall(
    {
      generate: (rng) => ({ code: codeGen.generate(rng), hasConfig: rng.bool() }),
      shrink: () => [],
    },
    ({ code, hasConfig }) => {
      const census = { completed: 1, max_tokens: 0, aborted: 0, error: 1 }
      const config = hasConfig ? { repair: false, retryOnMalformed: 0 } : null
      const rows = explainRows(census, { [code]: 3 }, config)
      const row = rows.find((r) => r.failure === code)
      assert.ok(row !== undefined)
      const expectedIds = PATCHES.filter((p) => (p.failureClasses ?? []).includes(code)).map((p) => p.id)
      assert.deepEqual(row.coveredBy, expectedIds)
      if (!hasConfig) assert.equal(row.enabled, null)
      else assert.deepEqual(row.enabled, [])
    },
    { seed: 0x10016, runs: 100 },
  )
})

test('P-0027 & P-0030: proven foreign surplus dispatches under UNATTRIBUTED_NAME and counts reset per decision', async () => {
  const tools = [
    { name: 'read', parameters: { required: ['path'], properties: { path: { type: 'string' } } } },
    { name: 'write', parameters: { required: ['path', 'content'], properties: { path: { type: 'string' }, content: { type: 'string' } } } },
  ]
  const res = await collect(
    [
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'tool-call-delta', index: 0, id: 'c_attr', name: 'read', argumentsDelta: '{"path":"a.ts"}{"command":"ls"}' },
      { type: 'finish', reason: { kind: 'error', failure: { code: 'MALFORMED_RESPONSE', message: 'fusion' } } },
    ],
    { tools },
  )
  assert.equal(res.counters.repaired, 1)
  const ends = res.out.filter((c): c is Extract<StreamChunk, { type: 'block-end' }> => c.type === 'block-end')
  assert.equal(ends.length, 2)
  if (ends[1]?.block.type === 'tool-call') {
    assert.equal(ends[1].block.name, UNATTRIBUTED_NAME)
  }
  const repEvent = res.events.find((e) => e.kind === 'repaired')
  if (repEvent?.kind === 'repaired') {
    assert.equal(repEvent.unattributed, 1)
    assert.equal(repEvent.unproven, undefined)
  }
})

test('P-0033 & P-0036: empty id/name neutralized on block-end and delta-proven id preserved across empty continuations', async () => {
  const rng = makeRng(0x10033)
  for (let i = 0; i < 30; i += 1) {
    const tool = TOOL_GEN.generate(rng)
    const provenId = `call_p36_${i}_${rng.nat(999)}`
    const dRes = await collect([
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'tool-call-delta', index: 0, id: provenId, name: tool, argumentsDelta: '{"path":' },
      { type: 'tool-call-delta', index: 0, id: '', argumentsDelta: '"a.ts"}' },
      { type: 'finish', reason: { kind: 'stop' } },
    ])
    const deltas = dRes.out.filter((c): c is Extract<StreamChunk, { type: 'tool-call-delta' }> => c.type === 'tool-call-delta')
    assert.equal(deltas[1]!.id, provenId)

    const bRes = await collect([
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'block-end', index: 0, block: { type: 'tool-call', id: '', name: '', arguments: '{}' } },
      { type: 'finish', reason: { kind: 'stop' } },
    ])
    const bEnd = bRes.out.find((c): c is Extract<StreamChunk, { type: 'block-end' }> => c.type === 'block-end')
    assert.ok(bEnd !== undefined && bEnd.block.type === 'tool-call')
    if (bEnd?.block.type === 'tool-call') {
      assert.notEqual(bEnd.block.id, '')
      assert.equal(bEnd.block.name, UNATTRIBUTED_NAME)
    }
  }
})

test('P-0034: unbooked MALFORMED_RESPONSE counts error once; explained failure never double-books', async () => {
  // No tool refusal -> error booked once
  const unbooked = await collect([
    { type: 'block-start', index: 0, blockType: 'reasoning' },
    { type: 'block-end', index: 0, block: { type: 'reasoning', text: 'x' } },
    { type: 'finish', reason: { kind: 'error', failure: { code: 'MALFORMED_RESPONSE', message: 'unsupported stop reason refusal' } } },
  ])
  assert.equal(unbooked.counters.errors, 1)
  assert.equal(unbooked.counters.refused, 0)

  // Explained by block-end refusal -> errors stays 0
  const explained = await collect([
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c_bad', name: 'edit', arguments: '{"path":' } },
    { type: 'finish', reason: { kind: 'error', failure: { code: 'MALFORMED_RESPONSE', message: 'fusion' } } },
  ])
  assert.equal(explained.counters.refused, 1)
  assert.equal(explained.counters.errors, 0)
})

test('P-0041: isEntryPoint rejects undefined/empty/other files and accepts resolved CLI path', () => {
  const metaUrl = pathToFileURL(CLI_PATH).href
  assert.equal(isEntryPoint(metaUrl, CLI_PATH), true)
  assert.equal(isEntryPoint(metaUrl, undefined), false)
  assert.equal(isEntryPoint(metaUrl, ''), false)
  assert.equal(isEntryPoint(metaUrl, join(tmpdir(), 'nonexistent-remedy-entry.js')), false)
})

test('P-0042, P-0044, P-0047, P-0050, P-0051, P-0052: scan & explain detect effort conflicts, unanswered endings, drift & toolcall endings', () => {
  const work = mkdtempSync(join(tmpdir(), 'remedy-prop-explain-'))
  try {
    const profilePath = join(work, 'cordis.patch.yml')
    writeFileSync(
      profilePath,
      '- id: agent-default-model\n  config:\n    provider: deepseek\n    model: deepseek-v4\n    reasoningEffort: xhigh\n- id: remedy-stream\n  name: dsh-remedy\n  config:\n    repair: true\n',
      'utf8',
    )
    const sessionsDir = join(work, 'sessions', 's1')
    mkdirSync(sessionsDir, { recursive: true })
    const logLines = [
      JSON.stringify({ type: 'session', createdAt: 1000 }),
      JSON.stringify({ type: 'request/header', seq: 1, data: { reason: 'initial', header: { tools: [{ name: 'read' }, { name: 'ops_stat' }] } } }),
      JSON.stringify({ type: 'tool/call', seq: 2, data: { name: 'ops_stat' } }),
      JSON.stringify({ type: 'request/header', seq: 3, data: { reason: 'resume', header: { tools: [{ name: 'read' }] } } }),
      JSON.stringify({ type: 'assistant/message', seq: 4, data: { turn: 1, step: 1, message: { content: [{ type: 'thinking', thinking: 'hmm' }] } } }),
      JSON.stringify({ type: 'turn/end', seq: 5, data: { turn: 1, reason: { kind: 'max-tokens' } } }),
      JSON.stringify({ type: 'assistant/message', seq: 6, data: { turn: 2, step: 1, message: { content: [{ type: 'tool-call', id: 'c1', name: 'read', input: {} }] } } }),
      JSON.stringify({ type: 'turn/end', seq: 7, data: { turn: 2, reason: { kind: 'completed' } } }),
      JSON.stringify({ type: 'turn/end', seq: 8, data: { turn: 3, reason: { kind: 'error', error: { code: 'UNSUPPORTED_REASONING_EFFORT', message: 'provider "deepseek" model "deepseek-v4" does not support reasoning effort "xhigh"' } } } }),
    ].join('\n')
    writeFileSync(join(sessionsDir, 'session.v4.jsonl.jsonl'), logLines, 'utf8')

    const report = scanSessions([{ label: 's1', text: logLines }], work).report
    assert.equal(report.dropped_tools, 1)
    assert.equal(report.truncated_without_answer, 1)
    assert.equal(report.completed_on_tool_call, 1)
    assert.equal(report.completed_without_answer, 0)
    assert.equal(report.refused_efforts['deepseek/deepseek-v4 xhigh'], 1)

    const out = spawnSync(process.execPath, [CLI_PATH, 'explain', '--sessions', join(work, 'sessions'), '--profile-file', profilePath], { encoding: 'utf8' })
    assert.equal(out.status, 1)
    assert.match(out.stdout, /DROPPED/)
    assert.match(out.stdout, /TOOLCALL/)
    assert.match(out.stdout, /CONFLICT/)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('P-0053 & P-0054: foreign chunks fail open monotonically and owned remedy_unattributed never borrowed', async () => {
  const foreignShapes: readonly unknown[] = [
    null,
    'raw-string',
    42,
    { type: 'block-end', index: 0 },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c', name: 'read', arguments: { path: 'x' } } },
    { type: 'finish' },
    { type: 'finish', reason: null },
  ]
  const rng = makeRng(0x10053)
  for (let i = 0; i < 40; i += 1) {
    const alien = rng.pick(foreignShapes)
    const res = await collect([
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c0', name: 'edit', arguments: '{"a":1}{"b":2}' } },
      alien,
      { type: 'block-start', index: 1, blockType: 'tool-call' },
      { type: 'block-end', index: 1, block: { type: 'tool-call', id: 'c1', name: 'edit', arguments: '{"c":3}{"d":4}' } },
      { type: 'finish', reason: { kind: 'stop' } },
    ])
    assert.equal(res.thrown, null)
    assert.equal(res.counters.repaired, 1, 'held pre-foreign repair flushed, post-foreign untouched')
    assert.equal(res.counters.errors, 0)
  }

  // P-0054: options.tools declares remedy_unattributed -> planRescue aborted & missing-name stays untouched
  const ownedTools = [{ name: UNATTRIBUTED_NAME, parameters: { required: ['x'] } }]
  const r1 = await collect(
    [
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'tool-call-delta', index: 0, id: 'c_own', name: 'edit', argumentsDelta: '{"a":1}{"b":2}' },
      { type: 'finish', reason: { kind: 'error', failure: { code: 'MALFORMED_RESPONSE', message: 'fusion' } } },
    ],
    { tools: ownedTools },
  )
  assert.equal(r1.counters.repaired, 0)
  assert.equal(r1.counters.errors, 1)

  const r2 = await collect(
    [
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c_anon', name: '', arguments: '{}' } },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
    { tools: ownedTools },
  )
  const bEnd = r2.out.find((c): c is Extract<StreamChunk, { type: 'block-end' }> => c.type === 'block-end')
  assert.ok(bEnd !== undefined && bEnd.block.type === 'tool-call')
  if (bEnd?.block.type === 'tool-call') {
    assert.equal(bEnd.block.name, '', 'must not borrow remedy_unattributed when profile owns it')
  }
})
