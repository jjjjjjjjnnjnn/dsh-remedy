#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { abs, fileUrl, flag, isoStamp, repoRoot, writeArtifact } from './lib/kit.mjs'

const stamp = isoStamp(flag('stamp', new Date().toISOString()))
if (stamp === null) { process.stderr.write('invalid --stamp\n'); process.exit(2) }
const core = await import(fileUrl('packages/core/dist/index.js'))
const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot(), encoding: 'utf8' })
const status = spawnSync('git', ['status', '--porcelain'], { cwd: repoRoot(), encoding: 'utf8' })
const name = `patch-registry-${stamp.replaceAll(':', '-')}.json`
if (existsSync(abs(`data/results/${name}`))) { process.stderr.write(`exists: data/results/${name}\n`); process.exit(2) }
const digest = writeArtifact(`data/results/${name}`, {
  schema_version: 1,
  produced_by: 'scripts/record_patch_registry.mjs',
  generated_at: stamp,
  source: { git_head: head.status === 0 ? head.stdout.trim() : null, git_dirty: status.status === 0 ? status.stdout.trim() !== '' : null },
  patches: core.patchRegistrySnapshot().patches,
})
process.stdout.write(`RECORDED data/results/${name}\nsha256 ${digest}\n`)
