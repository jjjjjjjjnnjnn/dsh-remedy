/** Shared Node-builtin-only helpers for gates and scripts. */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const repoRoot = () => resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const abs = (rel) => join(repoRoot(), rel)
export const readText = (rel) => readFileSync(abs(rel), 'utf8')
export const readJson = (rel) => JSON.parse(readText(rel))
export const exists = (rel) => existsSync(abs(rel))
export const isDirectory = (rel) => { try { return statSync(abs(rel)).isDirectory() } catch { return false } }
export const listDir = (rel) => { try { return readdirSync(abs(rel), { withFileTypes: true }).map((e) => ({ name: e.name, isFile: e.isFile(), isDirectory: e.isDirectory() })) } catch { return [] } }
export const sha256 = (c) => createHash('sha256').update(c).digest('hex')
export const relFromRoot = (p) => relative(repoRoot(), p).replaceAll('\\', '/')
export const fileUrl = (rel) => pathToFileURL(abs(rel)).href
export const flag = (name, fb = undefined, argv = process.argv.slice(2)) => { const i = argv.indexOf(`--${name}`); return i === -1 ? fb : (argv[i + 1] ?? fb) }
export const hasFlag = (name, argv = process.argv.slice(2)) => argv.includes(`--${name}`)

export function listFilesRecursive(rel) {
  const out = []
  const walk = (cur) => {
    for (const e of listDir(cur)) {
      const next = cur === '' ? e.name : `${cur}/${e.name}`
      if (e.isDirectory) { if (e.name !== 'node_modules' && e.name !== 'dist' && e.name !== '.git') walk(next) }
      else if (e.isFile) out.push(next)
    }
  }
  walk(rel); return out
}

export function isoStamp(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null
}

export function writeArtifact(rel, payload, { overwrite = false, sidecarName = false } = {}) {
  const target = abs(rel)
  if (!overwrite && existsSync(target)) throw new Error(`refusing to overwrite existing evidence: ${rel}`)
  mkdirSync(dirname(target), { recursive: true })
  const text = typeof payload === 'string' ? payload : `${JSON.stringify(payload, null, 2)}\n`, digest = sha256(text)
  writeFileSync(target, text, 'utf8')
  writeFileSync(`${target}.sha256`, sidecarName ? `${digest}  ${basename(target)}\n` : `${digest}\n`, 'utf8')
  return digest
}

export class Checks {
  constructor(gate) { this.gate = gate; this.items = [] }
  add(id, ok, detail = '') { this.items.push({ id, ok: Boolean(ok), detail }); return ok }
  require(id, ok, detail = '') { this.add(id, ok, detail); return ok }
  get failed() { return this.items.filter((i) => !i.ok) }
}

export async function runGate(name, buildChecks) {
  const argv = process.argv.slice(2), json = argv.includes('--json'), mutate = argv.includes('--mutate'), strict = argv.includes('--strict')
  const checks = new Checks(name); let fatal = null
  try { await buildChecks({ checks, mutate, strict }) }
  catch (e) { fatal = e instanceof Error ? e.message : String(e); checks.add('gate-executed', false, fatal) }
  const ok = checks.failed.length === 0
  if (json) process.stdout.write(`${JSON.stringify({ gate: name, ok, mutate, checks: checks.items, fatal }, null, 2)}\n`)
  else {
    for (const i of checks.items) process.stdout.write(`${i.ok ? 'PASS' : 'FAIL'}  ${name}/${i.id}${i.detail ? ` — ${i.detail}` : ''}\n`)
    process.stdout.write(`${ok ? 'OK' : 'FAILED'}  ${name}${mutate ? ' (mutate)' : ''}\n`)
    if (!ok) process.stdout.write(`FAILING: ${checks.failed.map((i) => i.id).join(', ')}\n`)
  }
  process.exitCode = ok ? 0 : 1
}
