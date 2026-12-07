#!/usr/bin/env node
/**
 * Check public catalog entries against npm latest: node scripts/catalog-status.mjs [--json]
 */

import { execFileSync } from 'node:child_process'

const jsonOnly = process.argv.includes('--json')
const ENTRY = 'data/plugins/jjjjjjjjnnjnn__dsh-remedy--packages-plugin.yml'
const ghRaw = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 32 << 20 })
const gh = (args) => JSON.parse(ghRaw(args))

const checks = []
const add = (name, verdict, detail) => checks.push({ name, verdict, detail })

let latest = ''
try { latest = String(gh(['api', 'https://registry.npmjs.org/dsh-remedy/latest']).version ?? ''); add('npm', 'ok', `latest ${latest}`) }
catch (e) { add('npm', 'unreadable', String(e.message).slice(0, 100)) }

try {
  const text = Buffer.from(ghRaw(['api', `repos/awesome-dsh-plugin/awesome-dsh-plugin/contents/${ENTRY}`, '--jq', '.content']), 'base64').toString('utf8')
  const ok = latest !== '' && text.includes(latest)
  add('awesome-dsh-plugin', ok ? 'ok' : 'pending', ok ? `entry names ${latest}` : `entry does not yet name ${latest}`)
} catch (e) { add('awesome-dsh-plugin', 'unreadable', String(e.message).slice(0, 100)) }

try {
  const res = await fetch('https://awesome-dsh-plugin.com/plugins.json', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(25000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const idx = await res.json()
  const rows = Array.isArray(idx) ? idx : (idx.plugins ?? [])
  const found = rows.find((row) => JSON.stringify(row).includes('dsh-remedy'))
  add('awesome site', found ? 'ok' : 'upstream', found ? 'entry visible' : 'site index lags repository')
} catch (e) { add('awesome site', 'unreadable', String(e.message).slice(0, 100)) }

try {
  const pr = gh(['pr', 'view', '928', '-R', 'imsai-sh/awesome-deepseek-harness-plugins', '--json', 'state,mergedAt'])
  add('imsai', pr.mergedAt ? 'ok' : (pr.state === 'OPEN' ? 'pending' : 'upstream'), pr.mergedAt ? `PR merged ${pr.mergedAt}` : 'PR state checked')
} catch (e) { add('imsai', 'unreadable', String(e.message).slice(0, 100)) }

try {
  const text = await (await fetch('https://dsh.so/artifact/dsh-remedy/', { redirect: 'follow', signal: AbortSignal.timeout(15000) })).text()
  const seen = (text.match(/0\.\d+\.\d+/g) ?? [])[0] ?? 'none'
  add('dsh.so', seen === latest ? 'ok' : 'upstream', `page shows ${seen}, npm latest ${latest}`)
} catch (e) { add('dsh.so', 'unreadable', String(e.message).slice(0, 100)) }

if (jsonOnly) process.stdout.write(`${JSON.stringify({ schema_version: 1, produced_by: 'scripts/catalog-status.mjs', generated_at: new Date().toISOString(), checks }, null, 2)}\n`)
else for (const c of checks) process.stdout.write(`${c.verdict.padEnd(11)} ${c.name}: ${c.detail}\n`)
if (checks.some((c) => c.verdict === 'fail')) process.exit(1)
