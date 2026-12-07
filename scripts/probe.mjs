#!/usr/bin/env node
/** Unified probe/replay/stress/redact runner: node scripts/probe.mjs --kind <...> */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { abs, fileUrl, flag, hasFlag } from './lib/kit.mjs'
import { emitArtifact, requireStamp, walkSessionFiles } from './lib/record-kit.mjs'
import { sessionRoot } from './lib/session-root.mjs'

const kind = flag('kind')
const isPlainObj = (s) => { try { const v = JSON.parse(s); return v !== null && typeof v === 'object' && !Array.isArray(v) } catch { return false } }
const stampSlug = () => requireStamp('probe').replaceAll(':', '-')

const HANDLERS = {
  async 'hostile-neighbours'() {
    const stamp = requireStamp('probe'), { createRemedy } = await import(fileUrl('packages/plugin/dist/index.js'))
    const fused = '{"path":"a.ts"}{"path":"b.ts"}', tools = [{ name: 'write', parameters: { required: ['path', 'content'] } }, { name: 'remedy_unattributed', parameters: {} }]
    const bs = { type: 'block-start', index: 0, blockType: 'text' }, bt = { type: 'block-start', index: 0, blockType: 'tool-call' }, fin = { type: 'finish', reason: { kind: 'stop' } }
    const cases = [
      ['null chunk', [bs, null, fin]], ['non-string args', [bt, { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c1', name: 'read', arguments: { path: 'x' } } }, fin]],
      ['block-end without block', [{ type: 'block-end', index: 0 }, fin]], ['finish without reason', [bs, { type: 'finish' }]],
      ['unknown chunk', [{ type: 'neighbour/heartbeat', n: 1 }, fin]],
      ['neighbour owns remedy_unattributed', [bt, { type: 'tool-call-delta', index: 0, id: 'c1', name: 'write', argumentsDelta: fused }, { type: 'finish', reason: { kind: 'error', failure: { code: 'MALFORMED_RESPONSE', message: `x\n\nReceived arguments:\n${fused}` } } }], tools],
      ['nameless block-end owned fallback', [bt, { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c1', name: '', arguments: '{}' } }, fin], tools],
    ]
    const scenarios = []
    for (const [name, seq, t] of cases) {
      const l = new Map(), { plugin, monitor } = createRemedy()
      plugin.apply({ on(e, fn) { l.set(e, fn); return () => {} }, logger: { info() {}, warn() {} } }, { log: false })
      const b = monitor.counters(), chunks = []; let thrown = null
      try { for await (const c of l.get('llm/stream')({ tools: t ?? [] }, async function* () { for (const x of seq) yield x })) chunks.push(c) } catch (e) { thrown = e }
      const a = monitor.counters()
      scenarios.push({ name, thrown: thrown ? `${thrown.name}: ${thrown.message}`.slice(0, 160) : null, chunks_out: chunks.length, repaired: a.repaired - b.repaired, errors: a.errors - b.errors, refused: a.refused - b.refused })
    }
    emitArtifact('probe', flag('out', `data/results/hostile-neighbours-${stamp.replaceAll(':', '-')}.json`), { schema_version: 1, produced_by: 'scripts/probe.mjs', generated_at: stamp, scenarios })
  },

  async 'withdrawn-reachability'() {
    const stamp = requireStamp('probe', false), root = sessionRoot(); if (!existsSync(root)) process.exit(3)
    const [{ decompressSessionLog }, { splitTopLevelJsonObjects }] = await Promise.all([import(fileUrl('packages/plugin/dist/index.js')), import(fileUrl('packages/core/dist/index.js'))])
    const isFusion = (t) => typeof t === 'string' && t.trim() !== '' && (() => { const s = splitTopLevelJsonObjects(t); return s.ok && s.slices.length >= 2 && s.slices.every(isPlainObj) })()
    const c = { files_read: 0, unreadable: 0, attempt_streams: 0, fused_chunks: 0, fused_block_end: 0 }
    for (const f of walkSessionFiles(root)) {
      let text; try { text = decompressSessionLog(readFileSync(f.path)); c.files_read += 1 } catch { c.unreadable += 1; continue }
      for (const l of text.split(/\r?\n/)) {
        if (!l.includes('assistant/attempt')) continue; let ev; try { ev = JSON.parse(l) } catch { continue }
        if (ev?.type !== 'assistant/attempt') continue; c.attempt_streams += 1
        for (const it of ev?.data?.stream ?? []) {
          if (it?.type === 'tool-call-chunks' && isFusion(it.args)) c.fused_chunks += 1
          if (it?.type === 'block-end' && isFusion(it?.block?.arguments)) c.fused_block_end += 1
        }
      }
    }
    emitArtifact('probe', `data/results/withdrawn-reachability-${stampSlug()}.json`, { schema_version: 1, produced_by: 'scripts/probe.mjs', generated_at: stamp, counted: c }, { sidecarName: true })
  },

  async 'replay-malformed'() {
    const stamp = requireStamp('probe', false), root = sessionRoot(); if (!existsSync(root)) process.exit(3)
    const [{ decompressSessionLog }, { repairToolCallArguments }] = await Promise.all([import(fileUrl('packages/plugin/dist/index.js')), import(fileUrl('packages/core/dist/index.js'))])
    let filesRead = 0, unreadable = 0, malformed = 0, repaired = 0, rejected = 0, unparsable = 0
    for (const f of walkSessionFiles(root)) {
      let text; try { text = decompressSessionLog(readFileSync(f.path)); filesRead += 1 } catch { unreadable += 1; continue }
      for (const l of text.split(/\r?\n/)) {
        if (!l.includes('MALFORMED_RESPONSE')) continue; let ev; try { ev = JSON.parse(l) } catch { continue }
        const msg = ev?.type === 'turn/end' && ev?.data?.reason?.error?.code === 'MALFORMED_RESPONSE' ? String(ev.data.reason.error.message ?? '') : null
        const m = msg ? /Received arguments:\r?\n/.exec(msg) : null; if (!m) continue; malformed += 1
        const res = repairToolCallArguments({ id: `r-${malformed}`, name: /Tool call "([^"]+)"/.exec(msg)?.[1] ?? 'unknown', arguments: msg.slice(m.index + m[0].length) }, { truncated: false, maxCalls: 8, existingIds: new Set() })
        if (res.status === 'repaired') { repaired += 1; if (res.calls.length === 0 || res.calls.some((x) => !isPlainObj(x.arguments))) unparsable += 1 } else rejected += 1
      }
    }
    emitArtifact('probe', `data/results/malformed-replay-${stampSlug()}.json`, { schema_version: 1, produced_by: 'scripts/probe.mjs', generated_at: stamp, totals: { files_read: filesRead, unreadable, malformed, repaired, rejected, unparsable } }, { sidecarName: true })
    if (unparsable > 0) process.exitCode = 1
  },

  async 'stress-repair'() {
    const stamp = requireStamp('probe', false), cases = Number.parseInt(flag('cases', '200000'), 10), seed = Number.parseInt(flag('seed', '1592594996'), 10)
    const { repairToolCallArguments } = await import(fileUrl('packages/core/dist/index.js'))
    let s = seed >>> 0
    const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    const pick = (a) => a[Math.min(Math.floor(rnd() * a.length), a.length - 1)]
    const obj = (n) => `{${Array.from({ length: n }, () => `"${pick(['file_path', 'command', 'code', 'n'])}":${pick(['42', 'true', '{"a":1}', '"a } { b"', '"x"'])}`).join(',')}}`
    const SHAPES = [() => obj(2), () => `${obj(2)} ${obj(2)}`, () => `${obj(1)}${obj(1)}${obj(1)}`, () => '{}{}', () => `${obj(2)}{"code":`, () => '{"code": const x = 1}', () => `{"text":"}{"}{"text":"}{\\"}`]
    let accepted = 0, rejected = 0, unchanged = 0, unparsable = 0
    for (let i = 0; i < cases; i += 1) {
      const res = repairToolCallArguments({ id: `s-${i}`, name: pick(['read', 'ops_bash', 'run_code']), arguments: pick(SHAPES)() }, { truncated: false, maxCalls: 8, existingIds: new Set() })
      if (res.status === 'rejected') rejected += 1
      else if (res.status === 'unchanged') unchanged += 1
      else { accepted += 1; if (res.calls.length === 0 || res.calls.some((c) => !isPlainObj(c.arguments))) unparsable += 1 }
    }
    emitArtifact('probe', `data/results/stress-repair-${stampSlug()}.json`, { schema_version: 1, produced_by: 'scripts/probe.mjs', generated_at: stamp, input: { cases, seed }, totals: { accepted, unchanged, rejected, unparsable }, ok: unparsable === 0 }, { sidecarName: true })
    if (unparsable > 0) process.exitCode = 1
  },

  async 'redact-artifacts'() {
    const write = hasFlag('write'), { redactValue } = await import(fileUrl('packages/core/dist/index.js')); let changed = 0
    for (const name of readdirSync(abs('data/results')).filter((n) => n.endsWith('.json')).sort()) {
      const rel = `data/results/${name}`, text = readFileSync(abs(rel), 'utf8'), next = `${JSON.stringify(redactValue(JSON.parse(text)).value, null, 2)}\n`
      if (next === text) continue; changed += 1
      if (write) emitArtifact('probe', rel, next, { overwrite: true, sidecarName: true })
    }
    process.stdout.write(`${changed} artifact(s) ${write ? 'rewritten' : 'would change'}\n`)
    process.exitCode = changed === 0 || write ? 0 : 1
  },
}

if (!kind || !(kind in HANDLERS)) { process.stderr.write(`usage: probe.mjs --kind <${Object.keys(HANDLERS).join('|')}>\n`); process.exit(2) }
await HANDLERS[kind]()
