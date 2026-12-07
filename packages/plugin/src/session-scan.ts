/** Offline scanner (P-0004/P-0006/P-0044/P-0047/P-0050/P-0052). */

import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { capabilityDrift, isFusedJsonObjectText, noteAssistantMessage, redact, redactValue, splitTopLevelJsonObjects, turnAnswered, turnOnToolCall, wouldRepair } from 'dsh-remedy-core'
import type { LastAnswer, RedactionSummary } from 'dsh-remedy-core'

export interface ScanExample {
  readonly seq: number | null
  readonly tool: string
  readonly callId: string | null
  readonly fragments: number
  readonly repairable: boolean
  readonly excerpt: string
}

export interface ScanTurnCensus {
  readonly completed: number
  readonly max_tokens: number
  readonly aborted: number
  readonly error: number
}

export interface ScanWindow {
  readonly oldest: number | null
  readonly newest: number | null
}

export interface ScanOptions {
  readonly since?: number
}

export interface ScanRow {
  readonly source: string
  readonly files: number
  readonly attempts: number
  readonly fused_calls: number
  readonly fusion_failures: number
  readonly repairable_failures: number
  readonly unreadable_lines: number
  readonly before_since: number
  readonly turns: ScanTurnCensus
  readonly truncated_without_answer: number
  readonly completed_without_answer: number
  readonly completed_on_tool_call: number
  readonly dropped_tools: number
}

export interface ScanReport extends ScanRow {
  readonly schema_version: 1
  readonly produced_by: string
  readonly generated_at: string
  readonly window: ScanWindow
  readonly error_codes: Readonly<Record<string, number>>
  readonly refused_efforts: Readonly<Record<string, number>>
  readonly by_tool: Readonly<Record<string, number>>
  readonly examples: readonly ScanExample[]
  readonly redaction: RedactionSummary
}

export interface ScanBatch {
  readonly report: ScanReport
  readonly rows: readonly ScanRow[]
}

interface AttemptBuffer {
  tool: string
  callId: string
  delta: string
  summary: string | null
}

const MAX_EXAMPLES = 5
const EXCERPT_LENGTH = 240
const RECEIVED_MARKER_RE = /Received arguments:\r?\n/
const TOOL_CALL_RE = /Tool call "([^"]+)"/
const REFUSED_EFFORT_RE = /provider "([^"]+)" model "([^"]+)" does not support reasoning effort "([^"]+)"/
const SESSION_FILE_RE = /^session\.v4\.jsonl\.(zstd|jsonl)$/

export function collectSessions(directory: string, newestFirst = false): string[] {
  const files: string[] = []
  const walk = (dir: string): void => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (SESSION_FILE_RE.test(e.name)) files.push(p)
    }
  }
  walk(directory)
  if (!newestFirst || files.length <= 1) return files
  return files.map((p) => ({ p, m: statSync(p).mtimeMs })).sort((a, b) => b.m - a.m).map((x) => x.p)
}

function sortedCounts(o: Record<string, number>): Record<string, number> {
  const keys = Object.keys(o)
  if (keys.length <= 1) return o
  keys.sort((a, b) => a.localeCompare(b))
  const out: Record<string, number> = {}
  for (const k of keys) out[k] = o[k]!
  return out
}

const asRec = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const asStr = (v: unknown): string => (typeof v === 'string' ? v : '')
const asNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function fragmentsOf(text: string): number {
  const split = splitTopLevelJsonObjects(text)
  return split.ok && split.slices.length >= 2 ? split.slices.length : 1
}

function argsAfterMarker(msg: string): string | null {
  const m = RECEIVED_MARKER_RE.exec(msg)
  return m === null ? null : msg.slice(m.index + m[0].length)
}

interface RawScan {
  readonly row: ScanRow
  readonly oldest: number | null
  readonly newest: number | null
  readonly errorCodes: Record<string, number>
  readonly refusedEfforts: Record<string, number>
  readonly byTool: Record<string, number>
  readonly examples: ScanExample[]
  readonly redactions: number
  readonly redactionKinds: Set<string>
}

function scanSessionRaw(text: string, source: string, options: ScanOptions): RawScan {
  let attempts = 0, fusedCalls = 0, fusionFailures = 0, repairableFailures = 0
  let unreadable = 0, beforeSince = 0, oldest: number | null = null, newest: number | null = null
  let completed = 0, maxTokens = 0, aborted = 0, errorTurns = 0
  let truncNoAns = 0, compNoAns = 0, compOnTool = 0, redactions = 0
  const byTool: Record<string, number> = {}
  const errorCodes: Record<string, number> = {}
  const refusedEfforts: Record<string, number> = {}
  const examples: ScanExample[] = []
  const redactionKinds = new Set<string>()
  const lastSteps = new Map<string, LastAnswer>()
  const drift = capabilityDrift()
  const buffers = new Map<number, AttemptBuffer>()

  const pushExample = (seq: number | null, tool: string, callId: string | null, fragments: number, repairable: boolean, rawExcerpt: string) => {
    const res = redact(rawExcerpt)
    redactions += res.summary.replacements
    for (const k of res.summary.kinds) redactionKinds.add(k)
    examples.push({ seq, tool, callId, fragments, repairable, excerpt: res.text })
  }

  const since = options.since
  const len = text.length
  let pos = 0

  while (pos <= len) {
    let end = text.indexOf('\n', pos)
    if (end === -1) end = len
    const rawEnd = end > pos && text.charCodeAt(end - 1) === 0x0d ? end - 1 : end
    let ws = pos
    pos = end === len ? len + 1 : end + 1
    while (ws < rawEnd && text.charCodeAt(ws) <= 0x20) ws += 1
    if (ws >= rawEnd) continue

    const ch = text.charCodeAt(ws)
    const line = ws === 0 && rawEnd === len ? text : text.slice(ws, rawEnd)
    if (ch > 0x7f && line.trim() === '') continue

    let ev: Record<string, unknown> | null = null
    if (ch === 0x7b) {
      try { ev = asRec(JSON.parse(line)) } catch { ev = null }
    }
    if (ev === null) { unreadable += 1; continue }

    const type = asStr(ev.type)
    const stamp = asNum(ev.time) ?? (type === 'session' ? asNum(ev.createdAt) : null)
    if (since !== undefined) {
      if (stamp === null) { unreadable += 1; continue }
      if (stamp < since) { beforeSince += 1; continue }
    }
    if (stamp !== null) {
      if (oldest === null || stamp < oldest) oldest = stamp
      if (newest === null || stamp > newest) newest = stamp
    }

    const data = asRec(ev.data)
    if (data === null) continue

    if (type === 'request/header') {
      const list = asRec(data.header)?.tools
      const names: string[] = []
      if (Array.isArray(list)) {
        for (const item of list) {
          const n = asStr(asRec(item)?.name)
          if (n !== '') names.push(n)
        }
      }
      drift.header(asNum(ev.seq) ?? 0, asStr(data.reason), names)
    } else if (type === 'tool/call') {
      const n = asStr(data.name)
      if (n !== '') drift.call(asNum(ev.seq) ?? 0, n)
    } else if (type === 'assistant/attempt') {
      attempts += 1
      const stream = data.stream
      if (!Array.isArray(stream) || stream.length === 0) continue
      if (buffers.size > 0) buffers.clear()
      for (const raw of stream) {
        const entry = asRec(raw)
        if (entry === null) continue
        if (entry.type === 'tool-call-chunks') {
          const index = asNum(entry.index)
          if (index === null) continue
          let args = ''
          if (Array.isArray(entry.args)) for (const a of entry.args) args += asStr(a)
          buffers.set(index, { tool: asStr(entry.name), callId: asStr(entry.id), delta: '', summary: args })
        } else if (entry.type === 'chunk') {
          const chunk = asRec(entry.chunk)
          if (chunk === null || chunk.type !== 'tool-call-delta') continue
          const index = asNum(chunk.index)
          if (index === null) continue
          let cur = buffers.get(index)
          if (cur === undefined) {
            cur = { tool: asStr(chunk.name), callId: asStr(chunk.id), delta: '', summary: null }
            buffers.set(index, cur)
          }
          cur.delta += asStr(chunk.argumentsDelta)
        }
      }
      if (buffers.size === 0) continue
      const seq = asNum(ev.seq)
      for (const [index, buf] of buffers) {
        const args = buf.summary ?? buf.delta
        if (!isFusedJsonObjectText(args)) continue
        fusedCalls += 1
        byTool[buf.tool] = (byTool[buf.tool] ?? 0) + 1
        if (examples.length < MAX_EXAMPLES) {
          pushExample(seq, buf.tool, buf.callId === '' ? null : buf.callId, fragmentsOf(args), true, `index=${index} ${args.slice(0, EXCERPT_LENGTH)}`)
        }
      }
    } else if (type === 'assistant/message') {
      noteAssistantMessage(lastSteps, data.turn, data.step, asRec(data.message)?.content)
    } else if (type === 'turn/end') {
      const reason = asRec(data.reason)
      if (reason === null) continue
      const kind = reason.kind
      if (kind === 'completed') {
        completed += 1
        if (!turnAnswered(lastSteps, data.turn)) compNoAns += 1
        if (turnOnToolCall(lastSteps, data.turn)) compOnTool += 1
      } else if (kind === 'max-tokens') {
        maxTokens += 1
        if (!turnAnswered(lastSteps, data.turn)) truncNoAns += 1
      } else if (kind === 'aborted') {
        aborted += 1
      } else if (kind === 'error') {
        errorTurns += 1
        const err = asRec(reason.error)
        if (err === null) continue
        const code = asStr(err.code)
        if (code !== '') errorCodes[code] = (errorCodes[code] ?? 0) + 1
        if (code === 'UNSUPPORTED_REASONING_EFFORT') {
          const m = REFUSED_EFFORT_RE.exec(asStr(err.message))
          if (m !== null) {
            const k = `${m[1]}/${m[2]} ${m[3]}`
            refusedEfforts[k] = (refusedEfforts[k] ?? 0) + 1
          }
        } else if (code === 'MALFORMED_RESPONSE') {
          fusionFailures += 1
          const msg = asStr(err.message)
          const args = argsAfterMarker(msg)
          if (args === null) continue
          const tool = TOOL_CALL_RE.exec(msg)?.[1] ?? 'unknown'
          const seq = asNum(ev.seq)
          const repairable = wouldRepair({ id: `scan-${seq ?? fusionFailures}`, name: tool, arguments: args })
          if (repairable) repairableFailures += 1
          if (examples.length < MAX_EXAMPLES) {
            pushExample(seq, tool, null, fragmentsOf(args), repairable, args.slice(0, EXCERPT_LENGTH))
          }
        }
      }
    }
  }

  return {
    row: {
      source: redact(source).text,
      files: 1,
      attempts,
      fused_calls: fusedCalls,
      fusion_failures: fusionFailures,
      repairable_failures: repairableFailures,
      unreadable_lines: unreadable,
      before_since: beforeSince,
      turns: { completed, max_tokens: maxTokens, aborted, error: errorTurns },
      truncated_without_answer: truncNoAns,
      completed_without_answer: compNoAns,
      completed_on_tool_call: compOnTool,
      dropped_tools: drift.losses().length,
    },
    oldest,
    newest,
    errorCodes,
    refusedEfforts,
    byTool,
    examples,
    redactions,
    redactionKinds,
  }
}

function buildReport(raw: RawScan): ScanReport {
  return {
    schema_version: 1,
    produced_by: 'dsh-remedy scan',
    generated_at: new Date().toISOString(),
    ...raw.row,
    window: { oldest: raw.oldest, newest: raw.newest },
    error_codes: sortedCounts(raw.errorCodes),
    refused_efforts: sortedCounts(raw.refusedEfforts),
    by_tool: sortedCounts(raw.byTool),
    examples: raw.examples,
    redaction: { replacements: raw.redactions, kinds: [...raw.redactionKinds].sort() },
  }
}

export function scanSessionText(text: string, source: string, options: ScanOptions = {}): ScanReport {
  return buildReport(scanSessionRaw(text, source, options))
}

function addInto(dst: Record<string, number>, src: Record<string, number>): void {
  for (const [k, v] of Object.entries(src)) dst[k] = (dst[k] ?? 0) + v
}

const SUM_KEYS = [
  'attempts',
  'fused_calls',
  'fusion_failures',
  'repairable_failures',
  'unreadable_lines',
  'before_since',
  'truncated_without_answer',
  'completed_without_answer',
  'completed_on_tool_call',
  'dropped_tools',
] as const

export function scanSessions(
  files: readonly { readonly label: string; readonly text: string }[],
  source: string,
  options: ScanOptions = {},
): ScanBatch {
  const turns = { completed: 0, max_tokens: 0, aborted: 0, error: 0 }
  const row = {
    source: redact(source).text,
    files: files.length,
    attempts: 0,
    fused_calls: 0,
    fusion_failures: 0,
    repairable_failures: 0,
    unreadable_lines: 0,
    before_since: 0,
    turns,
    truncated_without_answer: 0,
    completed_without_answer: 0,
    completed_on_tool_call: 0,
    dropped_tools: 0,
  }
  const mut = row as unknown as Record<string, number>
  let oldest: number | null = null, newest: number | null = null, redactions = 0
  const errorCodes: Record<string, number> = {}
  const refusedEfforts: Record<string, number> = {}
  const byTool: Record<string, number> = {}
  const examples: ScanExample[] = []
  const redactionKinds = new Set<string>()
  const rows: ScanRow[] = []

  for (const file of files) {
    const one = scanSessionRaw(file.text, file.label, options)
    const r = one.row
    rows.push(r)
    for (const k of SUM_KEYS) mut[k]! += r[k]
    if (one.oldest !== null && (oldest === null || one.oldest < oldest)) oldest = one.oldest
    if (one.newest !== null && (newest === null || one.newest > newest)) newest = one.newest
    turns.completed += r.turns.completed
    turns.max_tokens += r.turns.max_tokens
    turns.aborted += r.turns.aborted
    turns.error += r.turns.error
    redactions += one.redactions
    for (const k of one.redactionKinds) redactionKinds.add(k)
    addInto(errorCodes, one.errorCodes)
    addInto(refusedEfforts, one.refusedEfforts)
    addInto(byTool, one.byTool)
    for (let j = 0; j < one.examples.length && examples.length < MAX_EXAMPLES; j += 1) examples.push(one.examples[j]!)
  }

  return {
    report: buildReport({ row, oldest, newest, errorCodes, refusedEfforts, byTool, examples, redactions, redactionKinds }),
    rows,
  }
}

export function redactReport(report: ScanReport): ScanReport {
  return redactValue(report).value as ScanReport
}
