import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileUrl, flag, isoStamp, sha256, writeArtifact } from './kit.mjs'

export function requireStamp(label, allowNow = true) {
  const stamp = isoStamp(flag('stamp', allowNow ? new Date().toISOString() : ''))
  if (stamp === null) { process.stderr.write(`${label}: --stamp must be ISO-8601\n`); process.exit(2) }
  return stamp
}

export function emitArtifact(label, relPath, payload, opts) {
  try {
    const digest = writeArtifact(relPath, payload, opts)
    process.stdout.write(`RECORDED ${relPath}\nsha256 ${digest.slice(0, 12)}…\n`)
    return digest
  } catch (e) {
    process.stderr.write(`${label}: ${e instanceof Error ? e.message : String(e)}\n`)
    process.exit(2)
  }
}

export function readJsonLines(file) {
  return !file || !existsSync(file) ? [] : readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim() !== '').map((l) => JSON.parse(l))
}

export function walkSessionFiles(rootDir) {
  const files = []
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.jsonl') || e.name.endsWith('.zstd')) {
        try { files.push({ path: p, name: e.name, mtime: statSync(p).mtimeMs }) } catch {}
      }
    }
  }
  if (existsSync(rootDir)) walk(rootDir)
  return files.sort((a, b) => a.mtime - b.mtime)
}

export async function readTurnRun(dir) {
  const { decompressSessionLog } = await import(fileUrl('packages/plugin/dist/session-log.js'))
  const result = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'))
  const events = []
  for (const s of result.sessions ?? []) {
    for (const l of decompressSessionLog(readFileSync(s.file)).split(/\r?\n/)) if (l.trim() !== '') events.push(JSON.parse(l))
  }
  const journal = readJsonLines(result.journal?.file ?? '')
  const neighbour = readJsonLines(result.neighbour?.file ?? '')
  return {
    dir, profile: String(result.profile ?? ''), version: result.version ?? null, exitCode: result.exit_code ?? null,
    turnEnd: events.find((e) => e.type === 'turn/end')?.data?.reason ?? null,
    calls: events.filter((e) => e.type === 'tool/call').map((e) => ({ name: String(e.data?.name ?? ''), id: String(e.data?.callId ?? '') })),
    results: events.filter((e) => e.type === 'tool/result').map((e) => ({ id: String(e.data?.message?.toolCallId ?? ''), code: String(e.data?.error?.code ?? 'ok'), isError: e.data?.message?.isError === true })),
    journal, counters: [...journal].reverse().find((e) => e.counters !== undefined)?.counters ?? null, neighbour,
  }
}

export const sawMainStream = (run) => run.neighbour.some((e) => e.event === 'stream' && Array.isArray(e.tools) && e.tools.length > 0)
export const outcomeOf = (run) => ({
  exit: run.exitCode, end: String(run.turnEnd?.kind ?? 'none'),
  code: String(run.turnEnd?.error?.code ?? ''), message: String(run.turnEnd?.error?.message ?? '').slice(0, 160),
  calls: run.calls.map((c) => c.name), results: run.results.map((r) => `${r.id}:${r.code}:${r.isError}`),
})
export const sameOutcome = (a, b) => JSON.stringify(outcomeOf(a)) === JSON.stringify(outcomeOf(b))
export { sha256 }
