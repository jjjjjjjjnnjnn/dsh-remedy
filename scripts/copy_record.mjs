#!/usr/bin/env node
/** Record one outward file from prose: node scripts/copy_record.mjs --name <n> --out <p> --file <draft> [--force] */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { abs, flag, hasFlag, isoStamp, sha256 } from './lib/kit.mjs'
import { hasPlaceholder, unknownNumbers, WRITERS } from './lib/copy-policy.mjs'

const name = flag('name', null), outPath = flag('out', null), draftPath = flag('file', null)
const split = hasFlag('split'), force = hasFlag('force'), freeze = hasFlag('freeze')
const manifestPath = 'docs/copy/manifest.json'

if (freeze) {
  if (!name) { process.stderr.write('copy_record: --freeze needs --name\n'); process.exit(2) }
  if (!existsSync(abs(manifestPath))) { process.stderr.write('copy_record: missing manifest.json\n'); process.exit(3) }
  const manifest = JSON.parse(readFileSync(abs(manifestPath), 'utf8'))
  const entry = (manifest.entries ?? []).find((i) => i.name === name)
  if (!entry) { process.stderr.write(`copy_record: no entry ${name}\n`); process.exit(3) }
  if (typeof entry.frozen_at === 'string') { process.stdout.write(`ALREADY FROZEN ${name}\n`); process.exit(0) }
  if (!existsSync(abs(entry.target))) process.exit(3)
  const actual = sha256(readFileSync(abs(entry.target), 'utf8'))
  if (actual !== entry.output_sha256) { process.stderr.write(`copy_record: ${name} drifted; re-register before freezing\n`); process.exit(1) }
  entry.frozen_at = isoStamp(new Date().toISOString())
  manifest.updated_at = entry.frozen_at
  writeFileSync(abs(manifestPath), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  process.stdout.write(`FROZE ${name} at ${entry.frozen_at}\n`); process.exit(0)
}

if (!name || !draftPath) { process.stderr.write('copy_record: --name and --file required\n'); process.exit(2) }
if (!existsSync(abs(draftPath))) { process.stderr.write(`copy_record: no draft at ${draftPath}\n`); process.exit(3) }

const facts = readFileSync(abs('docs/copy/facts/public-repo-facts.md'), 'utf8'), factsHash = sha256(facts)
const draft = readFileSync(abs(draftPath), 'utf8')
if (draft.trim() === '') { process.stderr.write('copy_record: empty draft\n'); process.exit(1) }
const started = new Date().toISOString(), parts = []
if (split) {
  const matches = [...draft.matchAll(/^<<<FILE:\s*(.+?)\s*>>>$/gm)]
  if (matches.length === 0) { process.stderr.write('copy_record: --split without markers\n'); process.exit(1) }
  for (const [i, m] of matches.entries()) parts.push({ target: m[1], content: draft.slice(m.index + m[0].length, i + 1 < matches.length ? matches[i + 1].index : draft.length).trim() })
} else {
  if (!outPath) { process.stderr.write('copy_record: --out required without --split\n'); process.exit(2) }
  parts.push({ target: outPath, content: draft.trim() })
}

for (const part of parts) {
  if (part.target.endsWith('.md') && hasPlaceholder(part.content)) { process.stderr.write(`copy_record: placeholder in ${part.target}\n`); process.exit(1) }
  const extra = unknownNumbers(part.content, facts)
  if (extra.length > 0) { process.stderr.write(`copy_record: unknown numbers in ${part.target}: ${extra.join(', ')}\n`); process.exit(1) }
  if (existsSync(abs(part.target)) && !force) { process.stderr.write(`copy_record: refusing to overwrite ${part.target} (pass --force)\n`); process.exit(2) }
}

const manifest = existsSync(abs(manifestPath)) ? JSON.parse(readFileSync(abs(manifestPath), 'utf8')) : { schema_version: 1, model_default: WRITERS.inSession, entries: [] }
manifest.model_default = WRITERS.inSession
for (const part of parts) {
  const target = part.target.replaceAll('\\', '/'), content = `${part.content}\n`
  mkdirSync(abs(join(target, '..')), { recursive: true })
  writeFileSync(abs(target), content, 'utf8')
  const entry = { name: parts.length === 1 ? name : `${name}:${target}`, target, model: WRITERS.inSession, generated_at: started, facts_sha256: factsHash, draft_sha256: sha256(draft), output_sha256: sha256(content) }
  manifest.entries = manifest.entries.filter((i) => i.name !== entry.name)
  manifest.entries.push(entry)
  process.stdout.write(`WROTE ${target} (${content.length} bytes)\n`)
}
manifest.updated_at = isoStamp(new Date().toISOString())
writeFileSync(abs(manifestPath), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
process.stdout.write(`RECORDED ${manifestPath} · ${parts.length} file(s)\n`)
