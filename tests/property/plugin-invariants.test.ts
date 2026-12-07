import assert from 'node:assert/strict'
import { test } from 'node:test'
import { zstdCompressSync } from 'node:zlib'
import {
  decompressSessionLog,
  makeFailureListener,
  makeNamer,
  RemedyMonitor,
  repairStream,
  RETRY_CACHE_LIMIT,
} from 'dsh-remedy'
import { makeErrorNamer } from '../../packages/plugin/dist/failure-listener.js'
import type { StreamChunk } from 'dsh-remedy/repair-stream'
import { makeRng } from './harness.ts'

async function runTrace(
  chunks: readonly unknown[],
  opts: { throwAtEnd?: Error; earlyBreakAfter?: number } = {},
) {
  const monitor = new RemedyMonitor()
  const out: unknown[] = []
  let thrown: unknown = null
  async function* src(): AsyncGenerator<unknown> {
    for (const c of chunks) yield c
    if (opts.throwAtEnd !== undefined) throw opts.throwAtEnd
  }
  try {
    for await (const c of repairStream(src(), monitor)) {
      out.push(c)
      if (opts.earlyBreakAfter !== undefined && out.length >= opts.earlyBreakAfter) break
    }
  } catch (err) {
    thrown = err
  }
  return { out, thrown, counters: monitor.counters(), events: monitor.events() }
}

test('I-04 counterexample regression: withdrawPending withdraws resealed (P-0005) and closed (P-0037) blocks on reject or truncate', async () => {
  const resealArg = '{"code": \nconst x = 1\nreturn x\n, "description": "test"}'
  const closedArg = '{"root":"c1","components":[{"id":"c1","items":[{"id":"a"}]}}'
  const rejectedArg = '{"broken":'

  // 1. resealed block 0 followed by rejected block 1 -> reseal MUST be withdrawn
  const resResealReject = await runTrace([
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c_r0', name: 'edit', arguments: resealArg } },
    { type: 'block-start', index: 1, blockType: 'tool-call' },
    { type: 'block-end', index: 1, block: { type: 'tool-call', id: 'c_r1', name: 'edit', arguments: rejectedArg } },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  assert.equal(resResealReject.counters.resealed, 0, 'resealed block must be withdrawn on later reject')
  assert.equal(resResealReject.counters.repaired, 0)
  assert.equal(resResealReject.counters.withdrawn, 1)
  const b0 = resResealReject.out.find((c): c is Extract<StreamChunk, { type: 'block-end' }> => (c as StreamChunk)?.type === 'block-end')
  assert.ok(b0 && b0.block.type === 'tool-call' && b0.block.arguments === resealArg)

  // 2. closed (P-0037) block 0 followed by rejected block 1 -> closer restore MUST be withdrawn
  const resClosedReject = await runTrace([
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c_c0', name: 'edit', arguments: closedArg } },
    { type: 'block-start', index: 1, blockType: 'tool-call' },
    { type: 'block-end', index: 1, block: { type: 'tool-call', id: 'c_c1', name: 'edit', arguments: rejectedArg } },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  assert.equal(resClosedReject.counters.closed, 0, 'closed block must be withdrawn on later reject')
  assert.equal(resClosedReject.counters.withdrawn, 1)

  // 3. resealed block 0 followed by max-tokens finish -> reseal MUST be withdrawn without rejection
  const resResealTrunc = await runTrace([
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c_t0', name: 'edit', arguments: resealArg } },
    { type: 'finish', reason: { kind: 'max-tokens' } },
  ])
  assert.equal(resResealTrunc.counters.resealed, 0, 'resealed block must be withdrawn on max-tokens')
  assert.equal(resResealTrunc.counters.truncated, 1)
  assert.equal(resResealTrunc.events.some((e) => e.kind === 'rejected'), false)
})

test('I-04 bounded state-machine model check: atomicity, no-post-finish emission, passOnly absorption, withdrawal', async () => {
  const RESEAL_ARGS = '{"code": \nconst x = 1\nreturn x\n, "description": "test"}'
  const CLOSED_ARGS = '{"root":"c1","components":[{"id":"c1","items":[{"id":"a"}]}}'
  const FUSED_ARGS = '{"a":1}{"b":2}'
  const VALID_ARGS = '{"a":1}'
  const BROKEN_ARGS = '{"broken":'

  // Action alphabet over bounded stream transitions
  type Action =
    | 'start-tool'
    | 'delta-fused'
    | 'end-valid'
    | 'end-fused'
    | 'end-reseal'
    | 'end-closed'
    | 'end-reject'
    | 'foreign'
    | 'finish-stop'
    | 'finish-trunc'
    | 'finish-err-fusion'
    | 'finish-aborted'

  const blockActions: readonly Action[] = [
    'end-valid',
    'end-fused',
    'end-reseal',
    'end-closed',
    'end-reject',
    'foreign',
  ]
  const finishActions: readonly Action[] = ['finish-stop', 'finish-trunc', 'finish-err-fusion', 'finish-aborted']

  // Exhaustive check over all pairs of (block0, block1, finish) = 6 * 6 * 4 = 144 state-machine paths,
  // plus randomized traces up to length 8.
  const buildSequence = (actions: readonly Action[]) => {
    const seq: unknown[] = []
    let nextIdx = 0
    for (const act of actions) {
      if (act === 'start-tool') {
        seq.push({ type: 'block-start', index: nextIdx, blockType: 'tool-call' })
      } else if (act === 'delta-fused') {
        seq.push({ type: 'block-start', index: nextIdx, blockType: 'tool-call' })
        seq.push({ type: 'tool-call-delta', index: nextIdx, id: `id_${nextIdx}`, name: 'edit', argumentsDelta: FUSED_ARGS })
        nextIdx += 1
      } else if (act === 'end-valid') {
        seq.push({ type: 'block-start', index: nextIdx, blockType: 'tool-call' })
        seq.push({ type: 'block-end', index: nextIdx, block: { type: 'tool-call', id: `id_${nextIdx}`, name: 'edit', arguments: VALID_ARGS } })
        nextIdx += 1
      } else if (act === 'end-fused') {
        seq.push({ type: 'block-start', index: nextIdx, blockType: 'tool-call' })
        seq.push({ type: 'block-end', index: nextIdx, block: { type: 'tool-call', id: `id_${nextIdx}`, name: 'edit', arguments: FUSED_ARGS } })
        nextIdx += 1
      } else if (act === 'end-reseal') {
        seq.push({ type: 'block-start', index: nextIdx, blockType: 'tool-call' })
        seq.push({ type: 'block-end', index: nextIdx, block: { type: 'tool-call', id: `id_${nextIdx}`, name: 'edit', arguments: RESEAL_ARGS } })
        nextIdx += 1
      } else if (act === 'end-closed') {
        seq.push({ type: 'block-start', index: nextIdx, blockType: 'tool-call' })
        seq.push({ type: 'block-end', index: nextIdx, block: { type: 'tool-call', id: `id_${nextIdx}`, name: 'edit', arguments: CLOSED_ARGS } })
        nextIdx += 1
      } else if (act === 'end-reject') {
        seq.push({ type: 'block-start', index: nextIdx, blockType: 'tool-call' })
        seq.push({ type: 'block-end', index: nextIdx, block: { type: 'tool-call', id: `id_${nextIdx}`, name: 'edit', arguments: BROKEN_ARGS } })
        nextIdx += 1
      } else if (act === 'foreign') {
        seq.push(null)
      } else if (act === 'finish-stop') {
        seq.push({ type: 'finish', reason: { kind: 'stop' } })
      } else if (act === 'finish-trunc') {
        seq.push({ type: 'finish', reason: { kind: 'max-tokens' } })
      } else if (act === 'finish-err-fusion') {
        seq.push({ type: 'finish', reason: { kind: 'error', failure: { code: 'MALFORMED_RESPONSE', message: 'fusion' } } })
      } else if (act === 'finish-aborted') {
        seq.push({ type: 'finish', reason: { kind: 'aborted' } })
      }
    }
    return seq
  }

  const checkTrace = async (actions: readonly Action[], opts: { throwAtEnd?: Error; earlyBreakAfter?: number } = {}) => {
    const seq = buildSequence(actions)
    const { out, counters, events } = await runTrace(seq, opts)

    // 1. Exactly 1 stream observation event per run
    assert.equal(counters.streams, 1)
    assert.equal(events.filter((e) => e.kind === 'stream').length, 1)

    // 2. No-post-finish emission (when no early break & no throw)
    if (opts.earlyBreakAfter === undefined && opts.throwAtEnd === undefined) {
      const finIdx = out.findIndex((c) => c !== null && typeof c === 'object' && (c as { type?: unknown }).type === 'finish')
      if (finIdx !== -1) {
        assert.equal(finIdx, out.length - 1, `emitted chunk after finish for ${actions.join(',')}`)
      }
    }

    // 3. passOnly absorption: after foreign null appears, all remaining input chunks pass through verbatim
    const firstForeignIn = seq.indexOf(null)
    if (firstForeignIn !== -1 && opts.earlyBreakAfter === undefined) {
      const firstForeignOut = out.indexOf(null)
      assert.notEqual(firstForeignOut, -1, 'foreign chunk must be emitted')
      const tailIn = seq.slice(firstForeignIn)
      const tailOut = out.slice(firstForeignOut)
      // Note: repairStream terminates on the first finish chunk in passOnly too? Wait: in passOnly, it yields and continues;
      // input here has at most one finish at the end.
      assert.deepEqual(tailOut, tailIn, `passOnly must pass tail verbatim for ${actions.join(',')}`)
    }

    // 4. All-or-nothing withdrawal (before any foreign chunk): if any non-post-foreign block rejected, or finish is trunc/aborted, or non-rescued throw
    const preForeign = firstForeignIn === -1 ? actions : actions.slice(0, actions.indexOf('foreign'))
    const hasRejectPreForeign = preForeign.includes('end-reject')
    const hasBlockEndPreForeign = preForeign.some((a) => a.startsWith('end-'))
    const isNonRescueThrow =
      opts.throwAtEnd !== undefined &&
      (hasBlockEndPreForeign || (opts.throwAtEnd as { code?: string }).code !== 'MALFORMED_RESPONSE')
    const hasCutPreForeign =
      firstForeignIn === -1 &&
      (actions.includes('finish-trunc') || actions.includes('finish-aborted') || isNonRescueThrow)
    if ((hasRejectPreForeign || hasCutPreForeign) && opts.earlyBreakAfter === undefined) {
      assert.equal(
        counters.repaired + (counters.resealed ?? 0) + (counters.closed ?? 0),
        0,
        `expected all pre-foreign repairs withdrawn on ${actions.join(',')}, got repaired=${counters.repaired} resealed=${counters.resealed ?? 0} closed=${counters.closed ?? 0}`,
      )
    }
  }

  for (const b0 of blockActions) {
    for (const b1 of blockActions) {
      for (const fin of finishActions) {
        await checkTrace([b0, b1, fin])
      }
    }
  }

  // Randomized multi-step traces including delta-fused, throw, and early-return
  const rng = makeRng(0x40404)
  const pool: readonly Action[] = [...blockActions, 'delta-fused']
  for (let i = 0; i < 120; i += 1) {
    const len = rng.int(1, 5)
    const actions: Action[] = Array.from({ length: len }, () => rng.pick(pool))
    const mode = rng.nat(4)
    if (mode === 0) {
      actions.push(rng.pick(finishActions))
      await checkTrace(actions)
    } else if (mode === 1) {
      await checkTrace(actions, { throwAtEnd: Object.assign(new Error('boom'), { code: 'MALFORMED_RESPONSE' }) })
    } else if (mode === 2) {
      await checkTrace(actions, { throwAtEnd: new Error('mid-stream transport drop') })
    } else if (mode === 3) {
      await checkTrace(actions, { earlyBreakAfter: 1 })
    } else {
      actions.push('finish-stop')
      await checkTrace(actions)
    }
  }
})

test('I-06 inductive model check: failure-listener and namer caches stay <= 256 and never retry diagnosed/control/aborted', async () => {
  const diagnosed = ['UNSUPPORTED_REASONING_EFFORT', 'INVALID_REQUEST', 'MISSING_CREDENTIAL', 'EMPTY_RESPONSE']
  const controls = ['IMAGE_OFFLOAD_REQUIRED', 'INVALID_CREDENTIAL', 'MISSING_CREDENTIAL']
  const other = ['MALFORMED_RESPONSE', 'SERVER', 'TRANSPORT', 'TIMEOUT']
  const allCodes = [...diagnosed, ...controls, ...other]

  const rng = makeRng(0x60606)
  const retryMax = 2
  let diagCalls = 0
  const namer = makeNamer(() => { diagCalls += 1 })
  const listener = makeFailureListener({
    retryMax,
    onRetry: () => {},
    namer,
  })
  const errNamer = makeErrorNamer(namer)
  const next = async () => ({ kind: 'pass' })

  for (let step = 0; step < 1200; step += 1) {
    const turn = rng.nat(350) // exceeds RETRY_CACHE_LIMIT=256 to exercise LRU eviction
    const stepNo = rng.nat(2)
    const code = rng.pick(allCodes)
    const aborted = rng.bool(0.15)
    const useErrSeam = rng.bool(0.2)

    if (useErrSeam) {
      errNamer({ turn, step: stepNo, error: { code, message: 'err' } })
    } else {
      const res = await listener({ turn, step: stepNo, failure: { code, message: 'fail' }, signal: { aborted } }, next)
      if (aborted || code !== 'MALFORMED_RESPONSE' || diagnosed.includes(code) || controls.includes(code)) {
        assert.deepEqual(res, { kind: 'pass' })
      }
    }

    assert.ok(namer.size() <= RETRY_CACHE_LIMIT, `namer exceeded ${RETRY_CACHE_LIMIT}: ${namer.size()}`)
    assert.ok(listener.cacheSize() <= RETRY_CACHE_LIMIT, `listener cache exceeded ${RETRY_CACHE_LIMIT}: ${listener.cacheSize()}`)
  }
  assert.ok(diagCalls > 0)
})

test('I-09 regression & property check: multi-frame zstd merges false magic boundaries and rejects invalid headers', () => {
  const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

  // Deterministic helper producing a genuine zstd frame whose compressed payload contains ZSTD_MAGIC at offset >= 4.
  const makeFrameWithEmbeddedMagic = (tag: string): { frame: Buffer; raw: string } => {
    const r = Buffer.alloc(64)
    for (let i = 0; i < 64; i += 1) r[i] = (i * 73 + tag.charCodeAt(0)) & 0xff
    const prefix = Buffer.from(`{"tag":"${tag}","b":"`)
    const suffix = Buffer.from('"}\n')
    const payload = Buffer.concat([prefix, r, ZSTD_MAGIC, r, suffix])
    const frame = zstdCompressSync(payload)
    assert.notEqual(frame.indexOf(ZSTD_MAGIC, 4), -1, 'synthetic frame must embed ZSTD_MAGIC inside compressed payload')
    return { frame, raw: payload.toString('utf8') }
  }

  // 1. Single frame with embedded false ZSTD_MAGIC (exact I-09 counterexample!)
  const single = makeFrameWithEmbeddedMagic('single')
  assert.equal(decompressSessionLog(single.frame), single.raw)

  // 2. Concatenated multi-frame log where EVERY frame embeds false ZSTD_MAGIC inside its payload
  const rng = makeRng(0x90909)
  for (let run = 0; run < 40; run += 1) {
    const frameCount = rng.int(2, 5)
    const frames: Buffer[] = []
    let expected = ''
    for (let f = 0; f < frameCount; f += 1) {
      if (rng.bool(0.6)) {
        const { frame, raw } = makeFrameWithEmbeddedMagic(`f${run}_${f}`)
        frames.push(frame)
        expected += raw
      } else {
        const raw = `${JSON.stringify({ type: 'step/end', seq: f, msg: `ok_${run}_${f}` })}\n`
        frames.push(zstdCompressSync(Buffer.from(raw, 'utf8')))
        expected += raw
      }
    }
    const merged = Buffer.concat(frames)
    assert.equal(decompressSessionLog(merged), expected)
  }

  // 3. Plain JSONL pass-through & invalid headers throw
  assert.equal(decompressSessionLog(Buffer.alloc(0)), '')
  const plain = '{"type":"session"}\n'
  assert.equal(decompressSessionLog(Buffer.from(plain, 'utf8')), plain)
  assert.throws(() => decompressSessionLog(Buffer.from([0x00, 0x28, 0xb5, 0x2f, 0xfd])), /not a zstd session log/)
  assert.throws(() => decompressSessionLog(Buffer.concat([ZSTD_MAGIC, Buffer.from([1, 2, 3, 4]), ZSTD_MAGIC, Buffer.from([5, 6])])))
})
