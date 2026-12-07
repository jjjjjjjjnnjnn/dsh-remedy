import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { PATCHES } from 'dsh-remedy-core'

const rootUrl = new URL('../../', import.meta.url)
const rootDir = fileURLToPath(rootUrl)
const abs = (rel: string) => resolve(rootDir, rel)
const read = (rel: string) => readFileSync(abs(rel), 'utf8')
const readBuf = (rel: string) => readFileSync(abs(rel))

const IMP = /(?:import\s+(?:[^'"]+from\s+)?|import\s*\(\s*)['"]([^'"]+)['"]/g
const WRITE_API = /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|rmSync|rm|unlinkSync|unlink|mkdirSync|mkdir|renameSync|rename)\s*\(/
const TWO_ARG_WRITE = /writeFileSync\([^,]+,\s*['"](?:utf8|utf-8)['"]\s*\)/
const TMP_OR_LOCAL = /\.tmp[\\/]|\blocal\//

function walkFiles(relDir: string): string[] {
  const base = abs(relDir)
  if (!existsSync(base)) return []
  const out: string[] = []
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) visit(full)
      else out.push(relative(rootDir, full).replaceAll('\\', '/'))
    }
  }
  visit(base)
  return out.sort()
}

export function relativeMarkdownLinks(markdown: string): string[] {
  const links: string[] = []
  for (const match of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
    const raw = (match[1] ?? '').replace(/#.*$/, '')
    if (raw === '' || /^(https?:|mailto:|#)/.test(raw)) continue
    links.push(raw)
  }
  return links
}

export function externalImportsIn(source: string): string[] {
  return [...source.matchAll(IMP)]
    .map((m) => m[1] ?? '')
    .filter((spec) => !spec.startsWith('node:') && !spec.startsWith('./') && !spec.startsWith('../'))
}

export function hasUtf8Bom(buf: Buffer): boolean {
  return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
}

export function registryFieldViolations(
  patches: readonly { id: string; symptom: string; rootCause: string; limits: readonly string[] }[],
): string[] {
  const bad: string[] = []
  for (const p of patches) {
    if (p.symptom.length > 280) bad.push(`${p.id}.symptom(${p.symptom.length})`)
    if (p.rootCause.length > 360) bad.push(`${p.id}.rootCause(${p.rootCause.length})`)
    for (const l of p.limits) {
      if (l.length > 220) bad.push(`${p.id}.limit(${l.length})`)
    }
  }
  return bad
}

test('relative markdown links in surviving root and core docs resolve on disk', () => {
  const docs = [
    'README.md',
    'README.zh-CN.md',
    'CONTRIBUTING.md',
    'SECURITY.md',
    'CODE_OF_CONDUCT.md',
    'docs/HANDOFF.md',
    'docs/compatibility.md',
    'docs/PUBLISH.md',
  ]
  if (existsSync(abs('AGENTS.md'))) docs.push('AGENTS.md')

  const broken: string[] = []
  for (const rel of docs) {
    const baseDir = dirname(abs(rel))
    for (const target of relativeMarkdownLinks(read(rel))) {
      const ok = existsSync(abs(target)) || existsSync(resolve(baseDir, target))
      if (!ok) broken.push(`${rel} -> ${target}`)
    }
  }
  assert.deepEqual(broken, [], `broken relative markdown links: ${broken.join('; ')}`)
  assert.deepEqual(relativeMarkdownLinks('[ext](https://example.com) [a](#sec) [ok](docs/HANDOFF.md#x)'), ['docs/HANDOFF.md'])
})

test('gate scripts and script libs have zero external imports', () => {
  const files = walkFiles('scripts').filter((p) => /^scripts\/(?:gate[^/]*|lib\/[^/]+)\.mjs$/.test(p))
  assert.ok(files.length >= 7, 'expected gate and lib scripts')
  const bad = files.flatMap((f) => externalImportsIn(read(f)).map((s) => `${f}:${s}`))
  assert.deepEqual(bad, [], `external imports forbidden in gate/lib scripts: ${bad.join(', ')}`)

  // Negative controls
  assert.deepEqual(externalImportsIn(`import x from 'lodash'\nimport('chalk')`), ['lodash', 'chalk'])
  assert.deepEqual(externalImportsIn(`import { readFileSync } from 'node:fs'\nimport { abs } from './lib/kit.mjs'`), [])
})

test('dsh-remedy-core has zero external deps and pure source imports', () => {
  const pkg = JSON.parse(read('packages/core/package.json')) as Record<string, Record<string, string> | undefined>
  const deps = Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.optionalDependencies ?? {}), ...(pkg.peerDependencies ?? {}) })
  assert.deepEqual(deps, [], `core must have zero dependencies: ${deps.join(', ')}`)

  const coreSrc = walkFiles('packages/core/src').filter((p) => p.endsWith('.ts'))
  const bad = coreSrc.flatMap((f) =>
    [...read(f).matchAll(IMP)]
      .map((m) => m[1] ?? '')
      .filter((s) => !s.startsWith('./') && !s.startsWith('../') && !(f === 'packages/core/src/seams-fs.ts' && (s === 'node:fs' || s === 'node:path')))
      .map((s) => `${f}:${s}`),
  )
  assert.deepEqual(bad, [], `unexpected core imports: ${bad.join(', ')}`)
})

test('core and read-only CLI/stream modules contain no filesystem write APIs and journalPath is guarded', () => {
  const roModules = [
    ...walkFiles('packages/core/src').filter((p) => p.endsWith('.ts')),
    ...[
      'cli',
      'cli-args',
      'explain-command',
      'seams-command',
      'session-scan',
      'session-log',
      'repair-stream',
      'failure-listener',
      'monitor',
    ].map((n) => `packages/plugin/src/${n}.ts`),
  ]
  const hits = roModules.filter((f) => existsSync(abs(f)) && WRITE_API.test(read(f)))
  assert.deepEqual(hits, [], `read-only modules must not call write APIs: ${hits.join(', ')}`)

  const idx = read('packages/plugin/src/index.ts')
  assert.match(idx, /if\s*\(\s*config\.journalPath\s*!==\s*undefined[\s\S]{0,160}journalWriter\s*\(/, 'journalPath writes must stay guarded')

  // Negative control
  assert.equal(WRITE_API.test(`writeFileSync(p, data, 'utf8')`), true)
})

test('zero UTF-8 BOM across tracked code/json files and LF line endings on copy facts/manifest', () => {
  const targets = [
    ...walkFiles('packages'),
    ...walkFiles('scripts'),
    ...walkFiles('tests'),
    ...walkFiles('audit'),
    ...walkFiles('docs'),
    ...walkFiles('data'),
    'package.json',
    'tsconfig.base.json',
    'tsconfig.tests.json',
  ].filter((p) => /\.(ts|mts|mjs|json)$/.test(p) && existsSync(abs(p)))

  const bomHits = targets.filter((p) => hasUtf8Bom(readBuf(p)))
  assert.deepEqual(bomHits, [], `UTF-8 BOM detected in: ${bomHits.join(', ')}`)

  const lfTargets = [...walkFiles('docs/copy/facts').filter((p) => p.endsWith('.md')), 'docs/copy/manifest.json']
  const crlfHits = lfTargets.filter((p) => existsSync(abs(p)) && read(p).includes('\r\n'))
  assert.deepEqual(crlfHits, [], `CRLF detected in LF-only copy files: ${crlfHits.join(', ')}`)

  // Negative controls
  assert.equal(hasUtf8Bom(Buffer.from([0xef, 0xbb, 0xbf, 0x7b])), true)
  assert.equal(hasUtf8Bom(Buffer.from('{"ok":true}\n', 'utf8')), false)
})

test('registry field bounds, no 2-arg writeFileSync, and no .tmp/local paths in live docs', () => {
  assert.deepEqual(registryFieldViolations(PATCHES), [], 'PATCHES prose exceeds concise bounds')

  const codeFiles = [
    ...walkFiles('packages/core/src'),
    ...walkFiles('packages/plugin/src'),
    ...walkFiles('scripts'),
  ].filter((p) => /\.(ts|mjs)$/.test(p))
  const twoArgHits = codeFiles.filter((p) => TWO_ARG_WRITE.test(read(p)))
  assert.deepEqual(twoArgHits, [], `2-arg writeFileSync bug found in: ${twoArgHits.join(', ')}`)

  const liveDocs = [
    'README.md',
    'README.zh-CN.md',
    'docs/compatibility.md',
    'docs/HANDOFF.md',
    'docs/PUBLISH.md',
    ...walkFiles('docs/adr'),
    ...walkFiles('packages').filter((p) => /\/README[^/]*\.md$/.test(p)),
  ]
  if (existsSync(abs('AGENTS.md'))) liveDocs.push('AGENTS.md')
  const tmpHits = liveDocs.filter((p) => existsSync(abs(p)) && TMP_OR_LOCAL.test(read(p)))
  assert.deepEqual(tmpHits, [], `live docs must not cite .tmp/ or local/: ${tmpHits.join(', ')}`)

  // Negative controls
  assert.deepEqual(
    registryFieldViolations([{ id: 'P-9999', symptom: 'x'.repeat(281), rootCause: 'ok', limits: ['y'.repeat(221)] }]),
    ['P-9999.symptom(281)', 'P-9999.limit(221)'],
  )
  assert.equal(TWO_ARG_WRITE.test(`writeFileSync(target, 'utf8')`), true)
  assert.equal(TMP_OR_LOCAL.test('run node .tmp/probe.mjs'), true)
})

test('ablation pruning lock: Condition A bloat files stay deleted and AGENTS.md stays concise (<= 3,500 B)', () => {
  const retired = [
    'PROJECT_RULES.md',
    'INDEX.md',
    'docs/AGENT-WORKFLOW.md',
    'docs/PROMOTION-PLAYBOOK.md',
    'docs/research/README.md',
  ]
  const present = retired.filter((rel) => existsSync(abs(rel)))
  assert.deepEqual(present, [], `discarded Condition A instruction files must remain absent: ${present.join(', ')}`)

  assert.equal(existsSync(abs('AGENTS.md')), true, 'AGENTS.md (Condition B) must exist')
  const agentsBytes = readBuf('AGENTS.md').length
  assert.ok(agentsBytes <= 3500, `AGENTS.md grew to ${agentsBytes} bytes (> 3500 B budget)`)
  assert.equal(hasUtf8Bom(readBuf('AGENTS.md')), false, 'AGENTS.md must not have UTF-8 BOM')
  assert.equal(read('AGENTS.md').includes('\r\n'), false, 'AGENTS.md must use LF line endings')

  // Negative control: >3500 B fails the bound
  assert.equal(3501 <= 3500, false)
})
