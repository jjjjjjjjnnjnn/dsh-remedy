#!/usr/bin/env node
/** Gate: patch registry, docs, ledger, and newest snapshot match. */
import { fileUrl, exists, listDir, readJson, readText, runGate, sha256 } from './lib/kit.mjs'

await runGate('registry', async ({ checks, mutate }) => {
  const core = await import(fileUrl('packages/core/dist/index.js'))
  const patches = mutate ? [...core.PATCHES, { ...core.PATCHES[0] }] : core.PATCHES
  const problems = core.registryProblems(patches)
  checks.require('registry-problems', problems.length === 0, problems.map((i) => `${i.patch}: ${i.problem}`).join('; '))
  for (const p of patches) for (const path of [...p.evidence, ...p.guards]) checks.add(`exists:${p.id}:${path}`, exists(path), path)
  const docs = listDir('docs/patches').filter((e) => e.isFile && /^P-\d{4}-.+\.md$/.test(e.name)).map((e) => e.name)
  for (const p of patches) { const d = docs.find((n) => n.startsWith(`${p.id}-`)); checks.add(`doc:${p.id}`, d !== undefined, d ?? 'missing') }
  const lp = readJson('audit/patch_ledger.json').patches ?? []
  checks.add('ledger-ids', JSON.stringify(lp.map((i) => i.id).sort()) === JSON.stringify(core.PATCHES.map((i) => i.id).sort()), 'ids')
  for (const it of lp) { const p = core.PATCHES.find((c) => c.id === it.id); checks.add(`ledger-status:${it.id}`, p !== undefined && p.status === it.status, `${it.status}`) }
  const latest = listDir('data/results').filter((e) => e.isFile && /^patch-registry-.*\.json$/.test(e.name))
    .map((e) => ({ path: `data/results/${e.name}`, at: readJson(`data/results/${e.name}`).generated_at ?? '' }))
    .filter((e) => typeof e.at === 'string' && e.at !== '').sort((a, b) => a.at.localeCompare(b.at) || a.path.localeCompare(b.path)).at(-1)?.path
  checks.require('snapshot-present', latest !== undefined, 'no snapshot')
  if (latest !== undefined) {
    const text = readText(latest), payload = JSON.parse(text)
    checks.add('snapshot-matches', !mutate && JSON.stringify(core.patchRegistrySnapshot().patches) === JSON.stringify(payload.patches), 'snapshot')
    checks.add('snapshot-schema', payload.schema_version === 1, String(payload.schema_version))
    let sc = null; try { sc = readText(`${latest}.sha256`).trim().split(/\s+/)[0] } catch {}
    checks.add('snapshot-hash', sc !== null && sc === sha256(text), sc ? sc.slice(0, 12) : 'missing')
  }
})
