#!/usr/bin/env node
/** Sync canonical tool-call fixtures into packages/plugin/fixtures (or --check). */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { abs, flag, hasFlag, sha256 } from './lib/kit.mjs'

const CHECK = hasFlag('check'), SRC = flag('source', 'data/fixtures/toolcall-fusion'), TGT = flag('target', 'packages/plugin/fixtures/toolcall-fusion'), SUM = flag('checksums', 'packages/plugin/fixtures/checksums.json')
const srcDir = abs(SRC), tgtDir = abs(TGT), sumPath = abs(SUM), hashFile = (p) => sha256(readFileSync(p))
const files = readdirSync(srcDir).filter((n) => n.endsWith('.json')).sort()
if (files.length === 0) { process.stderr.write('sync_fixtures: no canonical fixtures found\n'); process.exit(3) }

if (CHECK) {
  const drift = [], packed = existsSync(tgtDir) ? readdirSync(tgtDir).filter((n) => n.endsWith('.json')).sort() : []
  for (const n of files) {
    if (!packed.includes(n)) drift.push(`missing from ${TGT}: ${n}`)
    else if (!readFileSync(join(tgtDir, n)).equals(readFileSync(join(srcDir, n)))) drift.push(`bytes drifted: ${n}`)
  }
  for (const n of packed) if (!files.includes(n)) drift.push(`not canonical: ${n}`)
  if (!existsSync(sumPath)) drift.push(`missing: ${SUM}`)
  else {
    try {
      const m = JSON.parse(readFileSync(sumPath, 'utf8')), sums = m?.files ?? {}
      if (m.source !== SRC) drift.push(`checksums.json source mismatch`)
      for (const n of files) if (sums[n] !== hashFile(join(srcDir, n))) drift.push(`checksum drift: ${n}`)
      for (const n of Object.keys(sums)) if (!files.includes(n)) drift.push(`extra checksum: ${n}`)
    } catch (e) { drift.push(`unreadable ${SUM}: ${String(e)}`) }
  }
  if (drift.length) { for (const l of drift) process.stderr.write(`sync_fixtures --check: ${l}\n`); process.exit(1) }
  process.stdout.write(`sync_fixtures --check: ${files.length} fixture(s) in sync\n`); process.exit(0)
}

mkdirSync(tgtDir, { recursive: true })
const checksums = {}
for (const n of files) { cpSync(join(srcDir, n), join(tgtDir, n)); checksums[n] = hashFile(join(srcDir, n)) }
mkdirSync(abs('packages/plugin/fixtures'), { recursive: true })
writeFileSync(sumPath, `${JSON.stringify({ source: SRC, files: checksums }, null, 2)}\n`, 'utf8')
process.stdout.write(`sync_fixtures: ${files.length} fixture(s) -> ${TGT}\n`)
