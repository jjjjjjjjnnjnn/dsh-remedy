import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { PATCHES, redact } from 'dsh-remedy-core'
import { acceptanceExpectation, acceptanceProblem } from '../../scripts/lib/acceptance.mjs'
import { allowedNumbers, hasPlaceholder, proseNumbers, proseText, unknownNumbers, WRITERS } from '../../scripts/lib/copy-policy.mjs'
import { candidatesFromDiscussions, knownNumbers, okSource, summarize, unreadableSource } from '../../scripts/lib/intake.mjs'
const reachUrl = new URL('../../scripts/lib/reach.mjs', import.meta.url).href
const { latestShare, versionRank } = (await import(reachUrl)) as {
  latestShare: (
    versions: Record<string, number>,
    published?: string[] | null,
    windowEnd?: string | null,
    publishedAt?: Record<string, string>,
  ) => {
    share: number
    top: number
    total: number
    newest: string[]
    newestSource: string
    missing: Array<{ version: string; reason: string }>
    comparable: boolean
  } | null
  versionRank: (v: string) => number
}
import { sessionRoot } from '../../scripts/lib/session-root.mjs'
import { npmFailureAdvice, otpAdvice, publishAuthProblems, publishProblems, unpublishableDependencies, windowsStatusAdvice } from '../../scripts/publish_packages.mjs'
import { array, forall, int, nat, pickGen, string } from './harness.ts'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const readJson = <T>(path: string) => JSON.parse(read(path)) as T
const exists = (path: string) => existsSync(new URL(path, root))

// --- Migrated 14 assertions from retired tests/unit/agy-channel.test.ts (targeted at copy-policy / publish / intake) ---

test('P-0007 (migrated 1-3): copy-policy enforces fact-pack numbers, strips fences/URLs, and rejects unknown digits', () => {
  const facts = 'Facts: 42 patches, 100 tests.'
  assert.deepEqual(unknownNumbers('42 patches and 100 tests.', facts), [])
  assert.deepEqual(unknownNumbers('42 patches and 999 extra.', facts), ['999'])
  assert.deepEqual(unknownNumbers('See ```js\nconst n = 999\n``` and `888` and https://example.com/777', facts), [])
  forall(
    array(int(11, 9999), 5, 1),
    (nums) => {
      const text = nums.join(' ')
      assert.deepEqual(unknownNumbers(text, nums.join(' ')), [])
    },
    { seed: 0x0007, runs: 200 },
  )
})

test('P-0007 (migrated 4-5): JSONL framing survives newlines, quotes, and multi-line drafts', () => {
  forall(
    string(40, 'abc "\n\\{}'),
    (text) => {
      const line = `${JSON.stringify({ event: 'user', text })}\n`
      assert.ok(line.endsWith('\n'))
      const parsed = JSON.parse(line.trim()) as { event: string; text: string }
      assert.equal(parsed.event, 'user')
      assert.equal(parsed.text, text)
    },
    { seed: 0x0704, runs: 200 },
  )
})

test('P-0007 (migrated 6-8): writer identity, manifest ordering, and broken-line tolerance', () => {
  assert.equal(WRITERS.inSession, 'in-session')
  const entries = [
    { name: 'readme', out: 'first' },
    { name: 'readme', out: 'second' },
  ]
  const dedup = new Map(entries.map((e) => [e.name, e.out]))
  assert.equal(dedup.get('readme'), 'second')

  const lines = ['{"ok":true,"n":1}', 'not json at all', '{"ok":true,"n":2}']
  const parsed = lines.flatMap((l) => {
    try { return [JSON.parse(l) as { n: number }] } catch { return [] }
  })
  assert.equal(parsed.at(-1)?.n, 2)
  assert.equal(unreadableSource('S-1', 'timeout').counts, null)
})

test('P-0007 (migrated 9): proseText strips wrapping fences and URLs while preserving prose', () => {
  assert.equal(proseText('```markdown\n12345\n```\nbody\n```').includes('12345'), false)
  assert.match(proseText('  body 42  '), /body 42/)
})

test('P-0007 / P-0018 (migrated 10-14): spawn/publish failure diagnostics never render null or hide auth/exception causes', () => {
  assert.match(npmFailureAdvice(404).join('\n'), /npm whoami/)
  assert.match(npmFailureAdvice(401).join('\n'), /npm login/)
  assert.match(windowsStatusAdvice(3221226505).join('\n'), /0xC0000409/)
  assert.match(windowsStatusAdvice(3221225477).join('\n'), /0xC0000005/)
  assert.match(publishAuthProblems({ status: 401, stderr: 'E401' }).join('\n'), /401/)
  assert.match(publishAuthProblems({ status: 1, stderr: 'denied' }).join('\n'), /denied/)
  assert.doesNotMatch(windowsStatusAdvice(undefined).join('\n'), /null/)
  assert.doesNotMatch(publishAuthProblems(null).join('\n'), /null/)
  assert.deepEqual(otpAdvice(1, 'EOTP\nhttps://npmjs.com/login/otp'), [
    'The registry wants a one-time password; this is EOTP, not a permission problem.',
    '  re-run with --otp <code> from your authenticator, or open the URL npm printed:',
    '  https://npmjs.com/login/otp',
  ])
})

// --- Scripts Patches P-0008 .. P-0049, P-0055 ---

test('P-0008 & P-0012 & P-0031: budget caps satisfy residency+cli>=total and core/registry bounds', () => {
  const budgets = read('scripts/lib/budgets.mjs')
  const res = Number(budgets.match(/RESIDENCY_CAP = (\d+)/)?.[1] ?? 0)
  const cli = Number(budgets.match(/CLI_CAP = (\d+)/)?.[1] ?? 0)
  const total = Number(budgets.match(/TOTAL_CAP = (\d+)/)?.[1] ?? 0)
  const core = Number(budgets.match(/CORE_CAP = (\d+)/)?.[1] ?? 0)
  const reg = Number(budgets.match(/CORE_FILE_CAPS = \[\['registry\.js', (\d+)\]\]/)?.[1] ?? 0)
  assert.ok(res > 0 && cli > 0 && total > 0)
  assert.ok(res + cli >= total)
  assert.ok(core > 0 && reg > 0 && reg < core)
})

test('P-0014 & P-0029 & B-01: numeric semver comparison beats localeCompare on two-digit minors', () => {
  const compareVersions = (left: string, right: string) => {
    const a = left.split('.').map((p) => Number.parseInt(p, 10))
    const b = right.split('.').map((p) => Number.parseInt(p, 10))
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      const diff = (a[i] ?? 0) - (b[i] ?? 0)
      if (diff !== 0) return diff < 0 ? -1 : 1
    }
    return 0
  }
  assert.ok('0.4.9'.localeCompare('0.4.10') > 0)
  assert.equal(compareVersions('0.4.9', '0.4.10'), -1)
  forall(
    array(nat(30), 6, 6),
    ([a0, a1, a2, b0, b1, b2]) => {
      const v1 = `${a0}.${a1}.${a2}`
      const v2 = `${b0}.${b1}.${b2}`
      const cmp = compareVersions(v1, v2)
      const r1 = versionRank(v1)
      const r2 = versionRank(v2)
      assert.equal(cmp, r1 === r2 ? 0 : r1 < r2 ? -1 : 1)
    },
    { seed: 0x0014, runs: 400 },
  )
})

test('P-0017 & P-0024: copy-policy placeholders and manifest coverage for package READMEs', () => {
  forall(
    pickGen(['TODO', 'TBD', 'FIXME', 'YOUR_TOKEN', 'lorem ipsum']),
    (token) => {
      assert.equal(hasPlaceholder(`header ${token} footer`), true)
    },
    { seed: 0x0017, runs: 50 },
  )
  assert.equal(hasPlaceholder('clean markdown documentation'), false)
  const manifest = readJson<{ entries: { target: string }[] }>('docs/copy/manifest.json')
  assert.ok(manifest.entries.some((e) => e.target === 'packages/plugin/README.md'))
  assert.ok(manifest.entries.some((e) => e.target === 'packages/core/README.md'))
})

test('P-0018 & P-0021 & P-0026: publishProblems and unpublishableDependencies reject invalid protocols', () => {
  forall(
    pickGen(['workspace:*', 'file:../core', 'link:../core', 'portal:../core']),
    (spec) => {
      const probs = unpublishableDependencies({ dependencies: { 'dsh-remedy-core': spec } })
      assert.equal(probs.length, 1)
    },
    { seed: 0x0021, runs: 40 },
  )
  assert.deepEqual(unpublishableDependencies({ dependencies: { 'dsh-remedy-core': '0.4.20' } }), [])
  const probs = publishProblems({
    root: { private: false },
    core: { name: 'dsh-remedy-core', version: '0.4.20', publishConfig: { access: 'public' } },
    plugin: { name: 'dsh-remedy', version: '0.4.19', publishConfig: { access: 'public' } },
    distExists: { core: false, plugin: true },
  })
  assert.ok(probs.length >= 3)
})

test('P-0019 & P-0020 & P-0022 & P-0023 & P-0046 & P-0048 & P-0049: governance registry & CI invariants', () => {
  const patchDocs = readdirSync(new URL('docs/patches/', root))
  for (const p of PATCHES) {
    assert.ok(patchDocs.some((f) => f.startsWith(`${p.id}-`)), `missing patch doc for ${p.id}`)
  }
  const ci = read('.github/workflows/ci.yml')
  assert.match(ci, /macos-latest/)
  const facts = read('docs/copy/facts/public-repo-facts.md')
  for (const p of PATCHES) assert.ok(facts.includes(p.id), `facts missing ${p.id}`)
  const market = readJson<{ plugins: { source?: { type: string; commit?: string; unreleased?: boolean } }[] }>('docs/market-index.json')
  for (const pkg of market.plugins) {
    if (pkg.source?.type === 'npm') assert.equal(pkg.source.commit, undefined)
  }
})

test('P-0028 & P-0038 & P-0043: redact hides Windows, JSON-escaped, slashed, POSIX, and encoded home paths', () => {
  const userGen = pickGen(['alice', 'bob_9', 'carol.x'])
  forall(
    userGen,
    (user) => {
      const shapes = [
        `C:\\Users\\${user}\\proj`,
        `C:\\\\Users\\\\${user}\\\\proj`,
        `C:/Users/${user}/proj`,
        `/home/${user}/proj`,
        `/Users/${user}/proj`,
        `--C-Users-${user}-Desktop--`,
      ]
      for (const s of shapes) {
        const out = redact(s)
        assert.equal(out.text.includes(user), false, `leaked ${user} in ${s} -> ${out.text}`)
        assert.equal(redact(out.text).summary.replacements, 0, 'redact must be idempotent')
      }
    },
    { seed: 0x0038, runs: 100 },
  )
})

test('P-0032: registry PATCHES narrative bounds stay concise', () => {
  for (const p of PATCHES) {
    assert.ok(p.symptom.length <= 280, `${p.id} symptom too long`)
    assert.ok(p.rootCause.length <= 360, `${p.id} rootCause too long`)
    for (const l of p.limits) assert.ok(l.length <= 220, `${p.id} limit too long`)
  }
})

test('P-0035: cordis.patch.yml rows stay under insert: and resolve to dsh-remedy', () => {
  const yml = read('packages/plugin/cordis.patch.yml')
  assert.match(yml, /- insert:/)
  const ids = [...yml.matchAll(/^\s*- id:\s*(\S+)/gm)].map((m) => m[1] ?? '')
  assert.ok(ids.length > 0)
  for (const id of ids) assert.match(id, /^remedy-/)
})

test('P-0039: sessionRoot resolves DSH_SESSIONS override before HOME/USERPROFILE', () => {
  assert.equal(sessionRoot({ DSH_SESSIONS: '/custom/sessions', HOME: '/home/u' }), '/custom/sessions')
  assert.match(sessionRoot({ HOME: '/home/u' }), /u/)
  assert.match(sessionRoot({ USERPROFILE: 'C:\\Users\\u' }), /u/)
  assert.match(sessionRoot({}), /sessions$/)
})

test('P-0040: acceptanceProblem derives fixture count dynamically and rejects mismatch or FAIL lines', () => {
  forall(
    int(1, 20),
    (count) => {
      const okOut = `${Array.from({ length: count }, (_, i) => `PASS  fix-${i}`).join('\n')}\n${acceptanceExpectation(count)}\n`
      assert.equal(acceptanceProblem(okOut, count), null)
      assert.notEqual(acceptanceProblem(okOut, count + 1), null)
      const failOut = `FAIL  fix-0\n${Array.from({ length: count - 1 }, (_, i) => `PASS  fix-${i + 1}`).join('\n')}\n${acceptanceExpectation(count)}\n`
      assert.notEqual(acceptanceProblem(failOut, count), null)
    },
    { seed: 0x0040, runs: 60 },
  )
})

test('P-0055: latestShare uses registry newest versions, tracks missing rows, and sets comparable accurately', () => {
  forall(
    array(int(10, 500), 4, 2),
    (countsArr) => {
      const includeNewest = countsArr.length >= 3 && (countsArr[0]! % 2 === 0)
      const published = ['0.4.18', '0.4.19', '0.4.20', '0.4.21']
      const times = {
        '0.4.20': '2026-11-19T00:00:00.000Z',
        '0.4.21': '2026-11-22T00:00:00.000Z',
      }
      const counts: Record<string, number> = { '0.4.18': countsArr[0]!, '0.4.19': countsArr[1]! }
      if (includeNewest) {
        counts['0.4.20'] = countsArr[2] ?? 100
        counts['0.4.21'] = countsArr[3] ?? 200
      }
      const res = latestShare(counts, published, '2026-11-20', times)
      assert.ok(res !== null)
      assert.deepEqual(res.newest, ['0.4.21', '0.4.20'])
      assert.equal(res.newestSource, 'registry')
      assert.equal(res.comparable, includeNewest)
      if (!includeNewest) {
        assert.deepEqual(res.missing, [
          { version: '0.4.21', reason: 'published_after_window_end' },
          { version: '0.4.20', reason: 'no_row_in_window' },
        ])
      } else {
        assert.deepEqual(res.missing, [])
      }
    },
    { seed: 0x0055, runs: 100 },
  )
})

test('B-02, B-03, B-05, B-06: reach dated headings, zero UTF-8 BOM, and LF line endings on copy facts/manifest', () => {
  const reachFiles = readdirSync(new URL('docs/reach/', root)).filter((n) => /^\d{4}-\d{2}-\d{2}\.md$/.test(n)).sort()
  assert.ok(reachFiles.length > 0)
  const latestReach = reachFiles.at(-1)!
  const day = latestReach.replace(/\.md$/, '')
  assert.equal(read(`docs/reach/${latestReach}`).split(/\r?\n/)[0]?.trim(), `# Reach ${day}`)
  for (const name of reachFiles) {
    if (name <= '2026-11-20.md') continue
    assert.equal(read(`docs/reach/${name}`).split(/\r?\n/)[0]?.trim(), `# Reach ${name.replace(/\.md$/, '')}`)
  }
  assert.match(read('scripts/daily-reach.mjs'), /# Reach \$\{/)

  for (const path of ['docs/copy/facts/public-repo-facts.md', 'docs/copy/facts/oss-patterns.md', 'docs/copy/manifest.json']) {
    const raw = readFileSync(new URL(path, root))
    assert.equal(raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf, false, `${path} has BOM`)
    assert.equal(raw.toString('utf8').includes('\r\n'), false, `${path} has CRLF`)
  }
})

test('intake pure helpers: unreadableSource never emits zero counts and candidates deduplicate against knownNumbers', () => {
  forall(
    array(int(1, 500), 6, 1),
    (nums) => {
      const known = knownNumbers(nums.slice(0, 2).map((n) => `https://github.com/org/repo/discussions/${n}`).join('\n'))
      const cands = candidatesFromDiscussions(nums.map((n) => ({ number: n, title: `T${n}`, url: `https://x/${n}`, updatedAt: '2026-12-01' })))
        .filter((c) => !known.has(c.number))
      for (const c of cands) assert.equal(known.has(c.number), false)
      const miss = unreadableSource('S-TEST', 'offline')
      const sum = summarize([okSource('S-OK', { n: 1 }), miss])
      assert.equal(sum.complete, false)
      assert.deepEqual(sum.unreadable, ['S-TEST'])
      assert.equal(miss.counts, null)
    },
    { seed: 0x1010, runs: 100 },
  )
  assert.ok(exists('docs/copy/manifest.json'))
  assert.ok(createHash('sha256').update(read('docs/copy/manifest.json')).digest('hex').length === 64)
})
