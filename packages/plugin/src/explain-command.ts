/** `dsh-remedy explain` (P-0016/P-0025/P-0042/P-0051/P-0052). */

import { existsSync, readFileSync } from 'node:fs'
import process from 'node:process'
import { findPatch, PATCHES } from 'dsh-remedy-core'
import { EXIT_FINDING, EXIT_OK, EXIT_UNAVAILABLE, flagString, type Args } from './cli-args.js'
import { decompressSessionLog } from './session-log.js'
import { collectSessions, redactReport, scanSessions, type ScanTurnCensus } from './session-scan.js'

const COVERERS = new Map<string, readonly string[]>()
for (const patch of PATCHES) {
  for (const fc of patch.failureClasses ?? []) {
    let list = COVERERS.get(fc) as string[] | undefined
    if (list === undefined) {
      list = []
      COVERERS.set(fc, list)
    }
    list.push(patch.id)
  }
}

interface ProfileSelection {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

const BY_DESIGN: Readonly<Record<string, string>> = {
  'max-tokens': 'upstream by design: a cut tail is missing bytes, not a quote',
  SERVER: 'upstream already retries it (195 of 213 groups self-healed)',
  TRANSPORT: 'upstream already retries it, and a second layer would compete for the seam',
  TIMEOUT: 'upstream by design; the adapter owns the timeout',
  IMAGE_OFFLOAD_REQUIRED: 'an in-design control signal, not a failure',
  INVALID_CREDENTIAL: 'a documented change; retrying hides the message to read',
}

const KV_RE = /^\s{2,}([a-zA-Z][a-zA-Z0-9]*):\s*(.*)$/
const REMEDY_ROW_RE = /remedy|dsh-remedy/
const DIGITS_RE = /^\d+$/

function parseProfileYaml(text: string): { config: Record<string, unknown> | null; selection: ProfileSelection | null } {
  let config: Record<string, unknown> | null = null
  let modelKV: Record<string, string> | null = null
  let inItem = false
  let itemId = ''
  let itemIsRemedy = false
  let itemKV: Record<string, unknown> = {}
  const len = text.length
  let pos = 0

  const commit = () => {
    if (!inItem) return
    if (itemId === 'agent-default-model' && modelKV === null) {
      modelKV = itemKV as Record<string, string>
    }
    if (itemIsRemedy && config === null) config = itemKV
  }

  while (pos <= len) {
    let end = text.indexOf('\n', pos)
    if (end === -1) end = len
    const rawEnd = end > pos && text.charCodeAt(end - 1) === 0x0d ? end - 1 : end
    const line = text.slice(pos, rawEnd)

    if (line.startsWith('- ')) {
      commit()
      inItem = true
      itemId = line.startsWith('- id:') ? line.slice(5).trim() : ''
      itemIsRemedy = REMEDY_ROW_RE.test(line)
      itemKV = {}
    } else if (inItem) {
      if (!itemIsRemedy && REMEDY_ROW_RE.test(line)) itemIsRemedy = true
      const m = KV_RE.exec(line)
      if (m !== null) {
        const val = (m[2] ?? '').trim()
        itemKV[m[1]!] =
          val === '' || val === 'true' ? true : val === 'false' ? false : DIGITS_RE.test(val) ? Number(val) : val
      }
    }

    if (end === len) break
    pos = end + 1
  }
  commit()

  let selection: ProfileSelection | null = null
  if (modelKV !== null) {
    const provider = modelKV['provider']
    const model = modelKV['model']
    if (typeof provider === 'string' && provider !== '' && typeof model === 'string' && model !== '') {
      const effort = modelKV['reasoningEffort']
      selection = { provider, model, ...(typeof effort === 'string' && effort !== '' ? { reasoningEffort: effort } : {}) }
    }
  }
  return { config, selection }
}

export function readProfileConfig(path: string): Record<string, unknown> | null {
  if (!existsSync(path)) return null
  return parseProfileYaml(readFileSync(path, 'utf8')).config
}

function isPatchOn(patchId: string, config: Record<string, unknown> | null): boolean {
  if (config === null) return false
  const key = findPatch(patchId)?.switchKey
  if (key === undefined) return false
  const value = config[key]
  return key === 'retryOnMalformed' ? typeof value === 'number' && value > 0 : value !== false
}

interface Row {
  readonly failure: string
  readonly count: number
  readonly coveredBy: readonly string[]
  readonly enabled: readonly string[] | null
  readonly byDesign?: string
}

export function explainRows(census: ScanTurnCensus, errorCodes: Readonly<Record<string, number>>, config: Record<string, unknown> | null): Row[] {
  const rows: Row[] = []
  const push = (failure: string, count: number) => {
    const covering = COVERERS.get(failure) ?? []
    rows.push({
      failure,
      count,
      coveredBy: covering,
      enabled: config === null ? null : covering.filter((patch) => isPatchOn(patch, config)),
      ...(BY_DESIGN[failure] === undefined ? {} : { byDesign: BY_DESIGN[failure] }),
    })
  }

  if (census.max_tokens > 0) push('max-tokens', census.max_tokens)
  for (const [code, count] of Object.entries(errorCodes)) {
    if (count > 0) push(code, count)
  }
  if (census.aborted > 0) push('aborted', census.aborted)
  if (census.completed > 0) push('completed', census.completed)
  return rows.sort((a, b) => b.count - a.count || a.failure.localeCompare(b.failure))
}

export function cmdExplain(args: Args): number {
  const sessions = flagString(args, 'sessions')
  const profileFile = flagString(args, 'profile-file')

  if (sessions !== undefined && !existsSync(sessions)) {
    process.stderr.write(`explain: no session directory at ${sessions}\n`)
    return EXIT_UNAVAILABLE
  }

  let config: Record<string, unknown> | null = null
  let selection: ProfileSelection | null = null
  if (profileFile !== undefined) {
    if (!existsSync(profileFile)) {
      process.stderr.write(`explain: no remedy row found in ${profileFile}\n`)
      return EXIT_UNAVAILABLE
    }
    const parsed = parseProfileYaml(readFileSync(profileFile, 'utf8'))
    config = parsed.config
    selection = parsed.selection
    if (config === null) {
      process.stderr.write(`explain: no remedy row found in ${profileFile}\n`)
      return EXIT_UNAVAILABLE
    }
  }

  let census: ScanTurnCensus = { completed: 0, max_tokens: 0, aborted: 0, error: 0 }
  let errorCodes: Record<string, number> = {}
  let refusedEfforts: Record<string, number> = {}
  let droppedTools: number | null = null
  let onToolCall: number | null = null
  let files = 0
  if (sessions !== undefined) {
    const inputs = collectSessions(sessions)
    files = inputs.length
    const texts: Array<{ text: string; label: string }> = []
    for (const file of inputs) {
      try { texts.push({ text: decompressSessionLog(readFileSync(file)), label: file }) } catch {}
    }
    const report = redactReport(scanSessions(texts, sessions).report)
    census = report.turns
    errorCodes = { ...report.error_codes }
    refusedEfforts = { ...report.refused_efforts }
    droppedTools = report.dropped_tools
    onToolCall = report.completed_on_tool_call
  }

  const rows = explainRows(census, errorCodes, config)
  process.stdout.write('failure class            turns  covered by        enabled here\n')
  process.stdout.write('-----------------------  -----  -----------------  --------------\n')
  let uncovered = 0
  for (const row of rows) {
    const covering = row.coveredBy.length === 0 ? (row.byDesign === undefined ? '(none)' : 'by design') : row.coveredBy.join(',')
    const enabled =
      row.coveredBy.length === 0
        ? (row.byDesign === undefined ? '(none)' : 'no (by design)')
        : row.enabled === null
          ? 'unknown'
          : row.enabled.length === 0
            ? '(no)'
            : row.enabled.join(',')
    process.stdout.write(`${row.failure.padEnd(23)}  ${String(row.count).padStart(5)}  ${covering.padEnd(17)}  ${enabled}\n`)
    if (config !== null && row.coveredBy.length > 0 && row.enabled !== null && row.enabled.length === 0) uncovered += 1
  }

  if (config === null) process.stdout.write('\nenabled-here unknown: pass --profile-file <cordis.patch.yml>\n')
  if (sessions === undefined) process.stdout.write('\ncounts unknown: pass --sessions <directory>\n')
  else process.stdout.write(`\nmeasured: ${files} session file(s)\n`)
  for (const row of rows) {
    if (row.byDesign !== undefined) process.stdout.write(`by design: ${row.failure} — ${row.byDesign}\n`)
  }
  const findings: string[] = []
  if (droppedTools !== null && droppedTools > 0) {
    findings.push(`DROPPED — ${droppedTools} tool(s) this session had called are missing from a later resume/change header; a later call was answered UNKNOWN_TOOL (P-0050).`)
  }
  if (onToolCall !== null && onToolCall > 0) {
    findings.push(`TOOLCALL — ${onToolCall} completed turn(s) ended on a tool call; the UI counts only text (P-0052).`)
  }
  if (selection?.reasoningEffort !== undefined) {
    const count = refusedEfforts[`${selection.provider}/${selection.model} ${selection.reasoningEffort}`] ?? 0
    if (count > 0) {
      findings.push(`CONFLICT — ${selection.provider}/${selection.model} fixes reasoningEffort "${selection.reasoningEffort}"; the host refused it ${count} time(s). Change the profile; this plugin does not clamp it.`)
    }
  }
  for (const line of findings) process.stdout.write(`${line}\n`)
  return uncovered === 0 && findings.length === 0 ? EXIT_OK : EXIT_FINDING
}
