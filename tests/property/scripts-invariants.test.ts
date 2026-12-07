import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { allowedNumbers, hasPlaceholder, proseNumbers, unknownNumbers } from '../../scripts/lib/copy-policy.mjs'
const budgetsUrl = new URL('../../scripts/lib/budgets.mjs', import.meta.url).href
const ssotUrl = new URL('../../scripts/gate_ssot.mjs', import.meta.url).href
const { CLI_CAP, CORE_CAP, CORE_FILE_CAPS, RESIDENCY_CAP, TOTAL_CAP } = (await import(budgetsUrl)) as {
  CLI_CAP: number
  CORE_CAP: number
  CORE_FILE_CAPS: Array<[string, number]>
  RESIDENCY_CAP: number
  TOTAL_CAP: number
}
const { resolveProducer } = (await import(ssotUrl)) as {
  resolveProducer: (producer: string) => string
}
import { summarize, unreadableSource } from '../../scripts/lib/intake.mjs'
import { array, forall, int, string } from './harness.ts'

const root = new URL('../../', import.meta.url)
const rootPath = fileURLToPath(root)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const exists = (path: string) => existsSync(new URL(path, root))

test('I-11 (B-03): daily-reach --json always emits complete promotion-snapshot/v1 schema including releases array', () => {
  const res = spawnSync(process.execPath, ['scripts/daily-reach.mjs', '--json'], {
    cwd: rootPath,
    encoding: 'utf8',
    maxBuffer: 32 << 20,
    timeout: 120000,
  })
  assert.equal(res.status, 0, res.stderr)
  const snap = JSON.parse(res.stdout) as Record<string, unknown>
  assert.equal(snap.schema, 'promotion-snapshot/v1')
  assert.equal(snap.project_id, 'dsh-remedy')
  for (const key of ['github', 'npm', 'catalogue', 'releases', 'social', 'upstream', 'unreachable', 'source']) {
    assert.ok(key in snap, `missing ${key}`)
  }
  assert.equal(Array.isArray(snap.releases), true, 'releases must always be an array even offline')
})

test('I-11 (intake): unreadable sources never collapse to zero counts', () => {
  forall(
    array(string(12, 'abcdefghijklmnopqrstuvwxyz-0123456789'), 5, 1),
    (ids) => {
      const sources = ids.map((id, i) => unreadableSource(`S-${i}-${id}`, 'network error'))
      const summary = summarize(sources)
      assert.equal(summary.answered, 0)
      assert.equal(summary.complete, false)
      for (const s of summary.sources) {
        assert.equal(s.ok, false)
        assert.equal(s.counts, null)
      }
    },
    { seed: 0x1101, runs: 100 },
  )
})

test('gate_ssot invariant: every retained data/results/*.json resolves to an existing canonical producer', () => {
  const dir = new URL('data/results/', root)
  const files = readdirSync(dir).filter((n) => n.endsWith('.json'))
  assert.ok(files.length > 0)
  for (const name of files) {
    const payload = JSON.parse(readFileSync(new URL(name, dir), 'utf8')) as { produced_by: string; schema_version: number }
    assert.equal(payload.schema_version, 1)
    if (!payload.produced_by.startsWith('dsh-remedy ')) {
      const resolved = resolveProducer(payload.produced_by)
      assert.ok(exists(resolved), `${name} producer ${payload.produced_by} -> ${resolved} missing`)
    }
    assert.ok(exists(`data/results/${name}.sha256`), `${name} missing .sha256`)
  }
})

test('copy-policy invariant: numbers inside code fences, inline code, and URLs are never flagged', () => {
  forall(
    int(100, 999999),
    (num) => {
      const facts = 'Only 1 and 2.'
      const safe = `See \`${num}\` and https://example.com/${num} and\n\`\`\`ts\nconst x = ${num}\n\`\`\``
      assert.deepEqual(unknownNumbers(safe, facts), [])
      assert.deepEqual(proseNumbers(safe), [])
      assert.ok(allowedNumbers(facts).has('1'))
      assert.equal(hasPlaceholder('clean text 123'), false)
    },
    { seed: 0x2002, runs: 200 },
  )
})

test('budgets invariant: caps are consistent and positive', () => {
  assert.ok(RESIDENCY_CAP > 0 && CLI_CAP > 0 && TOTAL_CAP > 0)
  assert.ok(RESIDENCY_CAP + CLI_CAP >= TOTAL_CAP)
  const registryCap = CORE_FILE_CAPS.find(([n]) => n === 'registry.js')?.[1] ?? 0
  assert.ok(registryCap > 0 && registryCap < CORE_CAP)
})
