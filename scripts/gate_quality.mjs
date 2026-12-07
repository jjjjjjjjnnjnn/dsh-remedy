#!/usr/bin/env node
/** Gate: mechanized code, dependency, redaction, encoding, and registry quality rules. */
import { readFileSync } from 'node:fs'
import { abs, exists, fileUrl, listFilesRecursive, readJson, readText, runGate } from './lib/kit.mjs'

const IMP = /(?:import\s+(?:[^'"]+from\s+)?|import\s*\(\s*)['"]([^'"]+)['"]/g
const HOME = /(?:^|[^A-Za-z])[A-Za-z]:[\\/]+Users[\\/]+(?!<|alice\b|bob\b|\.\.\.)[A-Za-z0-9._-]+|\/home\/(?!<|alice\b|bob\b)[A-Za-z0-9._-]+/
const SECRET = /\b(?:sk-[A-Za-z0-9]{16,}|npm_[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,})\b|\/\/registry\.npmjs\.org\/:_authToken=/
const TWO_ARG = /writeFileSync\([^,]+,\s*['"](?:utf8|utf-8)['"]\s*\)/
const WRITE_API = /\b(?:writeFileSync|writeFile|appendFileSync|appendFile|rmSync|rm|unlinkSync|unlink|mkdirSync|mkdir|renameSync|rename)\s*\(/

await runGate('quality', async ({ checks, mutate, strict }) => {
  const badGate = listFilesRecursive('scripts').filter((p) => /^scripts\/(?:gate[^/]*|lib\/[^/]+)\.mjs$/.test(p))
    .flatMap((f) => [...readText(f).matchAll(IMP)].map((m) => m[1]).filter((s) => !s.startsWith('node:') && !s.startsWith('./') && !s.startsWith('../')).map((s) => `${f}:${s}`))
  checks.add('gate-zero-external-imports', badGate.length === 0, badGate.join(', '))

  const cPkg = readJson('packages/core/package.json'), cDeps = Object.keys({ ...(cPkg.dependencies ?? {}), ...(cPkg.optionalDependencies ?? {}), ...(cPkg.peerDependencies ?? {}) })
  checks.add('core-zero-deps', cDeps.length === 0, cDeps.join(', '))

  const coreSrc = listFilesRecursive('packages/core/src').filter((p) => p.endsWith('.ts'))
  const badCore = coreSrc.flatMap((f) => [...readText(f).matchAll(IMP)].map((m) => m[1]).filter((s) => !s.startsWith('./') && !s.startsWith('../') && !(f === 'packages/core/src/seams-fs.ts' && (s === 'node:fs' || s === 'node:path'))).map((s) => `${f}:${s}`))
  checks.add('core-pure-imports', badCore.length === 0, badCore.join(', '))

  const roHits = [...coreSrc, ...['cli', 'cli-args', 'explain-command', 'seams-command', 'session-scan', 'session-log', 'repair-stream', 'failure-listener', 'monitor'].map((n) => `packages/plugin/src/${n}.ts`)].filter((f) => exists(f) && WRITE_API.test(readText(f)))
  checks.add('read-only-modules', roHits.length === 0, roHits.join(', '))

  const idxTs = readText('packages/plugin/src/index.ts')
  checks.add('plugin-journal-guarded', (idxTs.match(/\b(?:appendFileSync|writeFileSync|mkdirSync)\s*\(/g) ?? []).length <= 2 && /if\s*\(\s*config\.journalPath\s*!==\s*undefined[\s\S]{0,160}journalWriter\s*\(/.test(idxTs), 'guarded')
  const docWalk = (dirs) => dirs.filter((f) => exists(f) && /\.(md|json|yml|yaml|txt)$/.test(f))
  checks.add('no-tmp-in-live-docs', !['README.md', 'README.zh-CN.md', 'docs/compatibility.md', ...listFilesRecursive('docs/adr'), ...listFilesRecursive('packages').filter((p) => /\/README[^/]*\.md$/.test(p)), ...(strict ? ['AGENTS.md', 'docs/PUBLISH.md'] : [])].some((f) => exists(f) && /\.tmp[\\/]|\blocal\//.test(readText(f))), '')
  checks.add('no-home-path-leaks', !docWalk(['README.md', 'README.zh-CN.md', 'docs/compatibility.md', ...listFilesRecursive('docs/adr'), ...listFilesRecursive('docs/copy'), ...listFilesRecursive('data'), ...listFilesRecursive('packages').filter((p) => /\/README[^/]*\.md$/.test(p)), ...(strict ? listFilesRecursive('docs') : [])]).some((f) => HOME.test(readText(f))), '')
  checks.add('no-secret-tokens', !docWalk([...listFilesRecursive('docs'), ...listFilesRecursive('data'), 'README.md', 'README.zh-CN.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CODE_OF_CONDUCT.md']).some((f) => SECRET.test(readText(f))), '')
  checks.add('copy-lf-line-endings', ![...listFilesRecursive('docs/copy/facts').filter((p) => p.endsWith('.md')), 'docs/copy/manifest.json'].some((f) => exists(f) && readText(f).includes('\r\n')), '')
  checks.add('zero-utf8-bom', ![...listFilesRecursive('packages'), ...listFilesRecursive('scripts'), ...listFilesRecursive('tests'), ...listFilesRecursive('audit'), ...listFilesRecursive('docs'), ...listFilesRecursive('data'), 'package.json', 'tsconfig.base.json', 'tsconfig.tests.json'].some((p) => /\.(ts|mts|mjs|json)$/.test(p) && exists(p) && (() => { const b = readFileSync(abs(p)); return b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf })()), '')

  const core = await import(fileUrl('packages/core/dist/index.js'))
  const over = core.PATCHES.flatMap((p) => [...(p.symptom.length > 280 ? [`${p.id}.s`] : []), ...(p.rootCause.length > 360 ? [`${p.id}.r`] : []), ...p.limits.filter((l) => l.length > 220).map(() => `${p.id}.l`)])
  checks.add('registry-field-bounds', over.length === 0, over.join(', '))

  const twoArgHits = [...listFilesRecursive('packages/core/src'), ...listFilesRecursive('packages/plugin/src'), ...listFilesRecursive('scripts')]
    .filter((f) => /\.(ts|mjs)$/.test(f) && TWO_ARG.test(mutate && f === 'scripts/gate_quality.mjs' ? 'writeFileSync' + "('x', 'utf8')" : readText(f)))
  checks.add('no-two-arg-writefilesync', twoArgHits.length === 0, twoArgHits.join(', '))

  checks.add('plugin-workspace-core', readJson('packages/plugin/package.json').dependencies?.['dsh-remedy-core'] === 'workspace:*', 'workspace:*')
})
