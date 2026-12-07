#!/usr/bin/env node
/** Gate: byte budgets by load path (P-0012 / P-0031). */
import { statSync } from 'node:fs'
import { abs, exists, listDir, readText, runGate } from './lib/kit.mjs'
import { CLI_CAP, CLI_FILES, CORE_CAP, CORE_FILE_CAPS, FILE_CAPS, RESIDENCY_CAP, RESIDENCY_FILES, TOTAL_CAP, UNCHECKED_LIMIT } from './lib/budgets.mjs'

const DIST = 'packages/plugin/dist', CORE_DIST = 'packages/core/dist'
const sizeOf = (dir, name) => { try { return statSync(abs(`${dir}/${name}`)).size } catch { return null } }
const subtotal = (sizes, names) => names.reduce((s, n) => s + (sizes.find((i) => i.name === n)?.bytes ?? 0), 0)

function handoffClaim() {
  if (!exists('docs/HANDOFF.md')) return null
  const row = readText('docs/HANDOFF.md').split(/\r?\n/).find((l) => l.includes('emit 总量')) ?? ''
  const flat = row.replace(/(\d)\s+(\d{3})/g, '$1$2')
  const m = flat.match(/emit 总量 \*\*(\d+) \/ (\d+)\*\*（常驻 (\d+) \/ (\d+)，CLI (\d+) \/ (\d+)）/)
  if (!m) return null
  const c = flat.match(/core 的 dist 是 \*\*(\d+) \/ (\d+)\*\*（registry\.js (\d+) \/ (\d+)）/)
  return { total: +m[1], totalCap: +m[2], residency: +m[3], residencyCap: +m[4], cli: +m[5], cliCap: +m[6], core: c ? { total: +c[1], totalCap: +c[2], registry: +c[3], registryCap: +c[4] } : null }
}

await runGate('size', async ({ checks, mutate, strict }) => {
  const names = listDir(DIST).filter((e) => e.isFile && e.name.endsWith('.js'))
  checks.require('dist-present', names.length > 0, `no ${DIST}/*.js`)
  const sizes = names.map((e) => ({ name: e.name, bytes: sizeOf(DIST, e.name) ?? 0 }))
  const total = sizes.reduce((s, i) => s + i.bytes, 0), residency = subtotal(sizes, RESIDENCY_FILES), cli = subtotal(sizes, CLI_FILES)
  const classified = [...RESIDENCY_FILES, ...CLI_FILES]
  const unclass = sizes.map((i) => i.name).filter((n) => !classified.includes(n))
  checks.add('every-module-is-classified', unclass.length === 0, unclass.join(', '))
  checks.add('residency', residency <= (mutate ? Math.max(0, residency - 1) : RESIDENCY_CAP), `${residency} of ${mutate ? residency - 1 : RESIDENCY_CAP} bytes`)
  checks.add('cli', cli <= (mutate ? Math.max(0, cli - 1) : CLI_CAP), `${cli} of ${mutate ? cli - 1 : CLI_CAP} bytes`)
  checks.add('total', total <= (mutate ? Math.max(0, total - 1) : TOTAL_CAP), `${total} of ${mutate ? total - 1 : TOTAL_CAP} bytes`)
  for (const [n, cap] of FILE_CAPS) {
    const f = sizes.find((i) => i.name === n)
    checks.add(`file:${n}`, f !== undefined && f.bytes <= cap, f ? `${f.bytes} of ${cap} bytes` : 'missing')
  }
  const coreNames = listDir(CORE_DIST).filter((e) => e.isFile && e.name.endsWith('.js'))
  const coreTotal = coreNames.reduce((s, e) => s + (sizeOf(CORE_DIST, e.name) ?? 0), 0)
  checks.require('core-dist-present', coreNames.length > 0, `no ${CORE_DIST}/*.js`)
  checks.add('core-total', coreTotal <= (mutate ? Math.max(0, coreTotal - 1) : CORE_CAP), `${coreTotal} of ${mutate ? coreTotal - 1 : CORE_CAP} bytes`)
  for (const [n, cap] of CORE_FILE_CAPS) {
    const b = sizeOf(CORE_DIST, n)
    checks.add(`core-file:${n}`, b !== null && b <= cap, b === null ? 'missing' : `${b} of ${cap} bytes`)
  }
  const claim = strict ? handoffClaim() : null
  if (claim !== null) {
    const rCap = CORE_FILE_CAPS.find(([n]) => n === 'registry.js')?.[1] ?? 0, rBytes = sizeOf(CORE_DIST, 'registry.js') ?? 0
    const exp = { total: mutate ? total + 1 : total, totalCap: TOTAL_CAP, residency: mutate ? residency + 1 : residency, residencyCap: RESIDENCY_CAP, cli: mutate ? cli + 1 : cli, cliCap: CLI_CAP }
    const drift = Object.entries(exp).filter(([k, v]) => claim[k] !== v).map(([k, v]) => `${k}:${claim[k]}!=${v}`)
    if (claim.core && (claim.core.total !== (mutate ? coreTotal + 1 : coreTotal) || claim.core.registry !== (mutate ? rBytes + 1 : rBytes) || claim.core.registryCap !== rCap)) drift.push('core drift')
    checks.add('handoff-bytes', drift.length === 0, drift.join('; '))
  }
  const caps = new Map(FILE_CAPS)
  const uncapped = sizes.filter((i) => i.bytes > UNCHECKED_LIMIT && !caps.has(i.name))
  checks.add('uncapped-large-files', uncapped.length === 0, uncapped.map((i) => `${i.name}:${i.bytes}`).join(', '))
})
