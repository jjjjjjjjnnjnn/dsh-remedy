#!/usr/bin/env node
/** Gate: outward copy matches manifest hashes, fact pack numbers, and writer attribution. */
import { exists, readJson, readText, runGate, sha256 } from './lib/kit.mjs'
import { hasPlaceholder, unknownNumbers, WRITERS } from './lib/copy-policy.mjs'

await runGate('copy', async ({ checks, mutate }) => {
  const manifest = readJson('docs/copy/manifest.json'), facts = readText('docs/copy/facts/public-repo-facts.md'), factsHash = sha256(facts)
  const entries = Array.isArray(manifest.entries) ? manifest.entries : [], writers = new Set(Object.values(WRITERS))
  checks.require('entries-present', entries.length > 0, `${entries.length}`)
  checks.add('writer-recorded', manifest.model_default === WRITERS.inSession, String(manifest.model_default))

  for (const e of entries) {
    checks.add(`target-exists:${e.name}`, exists(e.target), e.target)
    if (!exists(e.target)) continue
    const text = readText(e.target), actual = sha256(text), expected = mutate ? `${actual.slice(0, -1)}0` : e.output_sha256
    checks.add(`bytes:${e.name}`, actual === expected, `${String(expected).slice(0, 12)} vs ${actual.slice(0, 12)}`)
    const frozen = typeof e.frozen_at === 'string'
    checks.add(`facts-current:${e.name}`, frozen || e.facts_sha256 === factsHash, frozen ? 'frozen' : '')
    checks.add(`writer:${e.name}`, frozen ? writers.has(String(e.model)) : String(e.model) === WRITERS.inSession, String(e.model))
    if (e.target.endsWith('.md')) checks.add(`no-placeholder:${e.name}`, !hasPlaceholder(text), '')
    const extra = unknownNumbers(text, facts)
    checks.add(`numbers:${e.name}`, frozen || extra.length === 0, frozen ? 'frozen' : extra.join(', '))
  }

  for (const r of ['README.md', 'README.zh-CN.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CODE_OF_CONDUCT.md', 'CHANGELOG.md', 'packages/plugin/README.md', 'packages/core/README.md']) {
    checks.add(`covered:${r}`, entries.some((e) => e.target === r), r)
  }

  const meta = readJson('docs/copy/repo-metadata.json')
  checks.add('metadata-description-length', typeof meta.description === 'string' && meta.description.length <= 160, `${String(meta.description).length}`)
  checks.add('metadata-topics', Array.isArray(meta.topics) && meta.topics.length >= 8 && meta.topics.length <= 12, `${meta.topics?.length ?? 0}`)
  checks.add('metadata-topics-shape', (meta.topics ?? []).every((t) => /^[a-z0-9-]+$/.test(t)), 'kebab')
  checks.add('plugin-description', readJson('packages/plugin/package.json').description === meta.plugin_description, 'plugin')
  checks.add('core-description', readJson('packages/core/package.json').description === meta.core_description, 'core')
  checks.add('manifest-facts', entries.every((e) => typeof e.frozen_at === 'string' || e.facts_sha256 === factsHash), 'current')
})
