#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { abs, flag, hasFlag, isoStamp, readJson, repoRoot, writeArtifact } from './lib/kit.mjs'

const fast = hasFlag('fast'), mutate = hasFlag('mutate'), json = hasFlag('json'), record = hasFlag('record')
const rawStamp = flag('stamp', new Date().toISOString()), stamp = isoStamp(rawStamp)
if (stamp === null) { process.stderr.write(`invalid --stamp "${rawStamp}"\n`); process.exit(2) }
const gates = (readJson('audit/gate_ledger.json').gates ?? []).filter((g) => !(fast && g.requires_build))
const tail = (t, n = 8) => t.trimEnd().split(/\r?\n/).slice(-n).join('\n')
const results = []
for (const g of gates) {
  const args = [g.script]; if (mutate) args.push('--mutate'); if (json) args.push('--json')
  const t0 = Date.now(), run = spawnSync(process.execPath, args, { cwd: repoRoot(), encoding: 'utf8' }), ms = Date.now() - t0, code = run.status ?? 1, ok = mutate ? code !== 0 : code === 0
  results.push({ id: g.id, script: g.script, exitCode: code, durationMs: ms, ok, log: mutate ? undefined : tail(`${run.stdout ?? ''}${run.stderr ?? ''}`) })
  if (!json) {
    process.stdout.write(`${(mutate ? (code !== 0 ? 'CAUGHT' : 'MISSED') : code === 0 ? 'PASS' : 'FAIL').padEnd(7)} ${g.id.padEnd(18)} ${String(ms).padStart(5)}ms\n`)
    if (!ok) process.stdout.write(`${tail(`${run.stdout ?? ''}${run.stderr ?? ''}`, 12)}\n`)
  }
}
const failed = results.filter((r) => !r.ok)
if (json) process.stdout.write(`${JSON.stringify({ mode: mutate ? 'mutate' : 'normal', fast, ok: failed.length === 0, gates: results }, null, 2)}\n`)
else if (mutate) process.stdout.write(`\n${failed.length === 0 ? `NEGATIVE CONTROL PASSED · ${results.length - failed.length}/${gates.length} gates caught` : `NEGATIVE CONTROL FAILED · ${failed.length} missed`}\n`)
else process.stdout.write(`\n${failed.length === 0 ? 'ALL GREEN' : `${failed.length} GATE(S) FAILED`} · ${gates.length} gates\n`)
if (record) {
  const name = `gates-${mutate ? 'mutate-' : ''}${stamp.replaceAll(':', '-')}.json`
  if (existsSync(abs(`data/results/${name}`))) { process.stderr.write(`exists: data/results/${name}\n`); process.exit(2) }
  writeArtifact(`data/results/${name}`, { schema_version: 1, produced_by: 'scripts/gate.mjs', generated_at: stamp, mode: mutate ? 'mutate' : 'normal', fast, ok: failed.length === 0, gates: results.map((r) => ({ id: r.id, script: r.script, exitCode: r.exitCode, ok: r.ok })) })
  process.stdout.write(`RECORDED data/results/${name}\n`)
}
process.exitCode = failed.length === 0 ? 0 : 1
