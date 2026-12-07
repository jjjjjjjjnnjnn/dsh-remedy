#!/usr/bin/env node
/** One intake pass: node scripts/collect_leads.mjs [--stamp <ISO>] */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { abs, flag, hasFlag, isoStamp, repoRoot, writeArtifact } from './lib/kit.mjs'
import { candidatesFromDiscussions, knownNumbers, okSource, summarize, unreadableSource } from './lib/intake.mjs'

const stamp = isoStamp(flag('stamp', new Date().toISOString()))
if (stamp === null) { process.stderr.write('collect_leads: --stamp must be ISO-8601\n'); process.exit(2) }
const only = new Set(['dsh', 'self', 'npm', 'reddit', 'census'].filter((n) => hasFlag(n)))
const runnable = (n) => only.size === 0 || only.has(n)
const TERMS = flag('terms', 'MALFORMED,STREAM_CLOSED,empty tool,parallel tool,session resume').split(',')
const REPO = 'deepseek-ai/deepseek-harness', SELF = 'jjjjjjjjnnjnn/dsh-remedy', sources = [], notes = []
const run = (c, a, o = {}) => spawnSync(c, a, { encoding: 'utf8', ...o })
const runTool = (c, a) => spawnSync(c, a, { encoding: 'utf8', shell: process.platform === 'win32' })

if (runnable('dsh')) {
  try {
    const byNum = new Map(), perTerm = []
    for (const term of TERMS) {
      const r = run('gh', ['api', 'graphql', '--input', '-'], { input: JSON.stringify({ query: `{ search(type: DISCUSSION, query: ${JSON.stringify(`repo:${REPO} ${term}`)}, first: 20) { discussionCount nodes { ... on Discussion { number title url updatedAt } } } }` }) })
      if (r.status !== 0) throw new Error(r.stderr || 'gh graphql failed')
      const d = JSON.parse(r.stdout).data?.search; const nodes = d?.nodes ?? []
      perTerm.push({ term, discussionCount: d?.discussionCount ?? null, returned: nodes.length })
      for (const n of nodes) byNum.set(n.number, n)
    }
    const known = knownNumbers(existsSync(abs('docs/research/leads.md')) ? readFileSync(abs('docs/research/leads.md'), 'utf8') : '')
    const candidates = candidatesFromDiscussions([...byNum.values()]).filter((n) => !known.has(n.number))
    sources.push(okSource('S-DSH', { terms: perTerm.length, discussions_by_term: perTerm, unique_discussions: byNum.size, already_in_ledger: [...byNum.keys()].filter((n) => known.has(n)).length, new_candidates: candidates.length }, { candidates }))
    notes.push(`S-DSH: ${candidates.length} candidate(s) not yet in leads.md`)
  } catch (e) { sources.push(unreadableSource('S-DSH', e instanceof Error ? e.message : String(e))) }
}

if (runnable('self')) {
  try {
    const r = run('gh', ['api', '-X', 'GET', `repos/${SELF}/issues`, '-f', 'state=open', '-f', 'per_page=50'])
    if (r.status !== 0) throw new Error(r.stderr || 'gh failed')
    const issues = JSON.parse(r.stdout), users = issues.filter((i) => !i.pull_request && i.user?.type !== 'Bot')
    sources.push(okSource('S-SELF', { open_total: issues.length, user_issues: users.length, user_prs: issues.filter((i) => i.pull_request && i.user?.type !== 'Bot').length, bot_prs: issues.filter((i) => i.pull_request && i.user?.type === 'Bot').length }, { user_issues: users.map((i) => ({ number: i.number, title: i.title })) }))
  } catch (e) { sources.push(unreadableSource('S-SELF', e instanceof Error ? e.message : String(e))) }
}

if (runnable('npm')) {
  try {
    const packages = ['dsh-remedy', 'dsh-remedy-core'], detail = {}
    for (const name of packages) {
      const r = runTool('npm', ['view', name, 'dist-tags.latest'])
      if (r.status !== 0) throw new Error(`npm view ${name} failed`)
      const res = await fetch(`https://api.npmjs.org/downloads/point/last-month/${name}`)
      if (!res.ok) throw new Error(`npm downloads ${name}: HTTP ${res.status}`)
      detail[name] = { latest: String(r.stdout).trim(), downloads: await res.json() }
    }
    sources.push(okSource('S-NPM', { packages: 2, downloads_last_month: Object.fromEntries(packages.map((n) => [n, detail[n].downloads.downloads ?? null])), latest: Object.fromEntries(packages.map((n) => [n, detail[n].latest ?? null])) }, detail))
  } catch (e) { sources.push(unreadableSource('S-NPM', e instanceof Error ? e.message : String(e))) }
}

if (runnable('reddit')) {
  const failures = []; let answered = null
  for (const url of ['https://www.reddit.com/r/DeepSeek/search.json?q=harness&restrict_sr=1&sort=new&limit=5', 'https://api.reddit.com/r/DeepSeek/search.json?q=harness&restrict_sr=1&limit=5']) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'dsh-remedy-intake/1 (+https://github.com/jjjjjjjjnnjnn/dsh-remedy)' } })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      answered = { url, body: await res.json() }; break
    } catch (e) { failures.push(`${url}: ${String(e?.cause?.code ?? e?.message ?? e)}`) }
  }
  if (!answered) { sources.push(unreadableSource('S-REDDIT', failures.join('; '))); notes.push('S-REDDIT: unreadable') }
  else { const c = answered.body?.data?.children ?? []; sources.push(okSource('S-REDDIT', { posts: c.length }, { url: answered.url, titles: c.map((x) => x.data?.title ?? '') })) }
}

if (runnable('census')) {
  const dir = flag('sessions', ''), cli = abs('packages/plugin/dist/cli.js')
  if (!dir || !existsSync(dir) || !existsSync(cli)) sources.push(unreadableSource('S-CENSUS', !dir ? 'no --sessions' : !existsSync(dir) ? `missing ${dir}` : 'missing dist/cli.js'))
  else {
    const r = run(process.execPath, [cli, 'scan', dir, '--json'])
    let rep = null; try { rep = JSON.parse(r.stdout) } catch {}
    if (!rep) sources.push(unreadableSource('S-CENSUS', `scan exited ${r.status}`))
    else sources.push(okSource('S-CENSUS', { files: rep.files ?? null, attempts: rep.attempts ?? null, fusion_failures: rep.fusion_failures ?? null, fused_calls: rep.fused_calls ?? null, unreadable_lines: rep.unreadable_lines ?? null }, { exit_code: r.status }))
  }
}

const name = `intake-${stamp.replaceAll(':', '-')}.json`, payload = { schema_version: 1, produced_by: 'scripts/collect_leads.mjs', generated_at: stamp, source: { git_head: run('git', ['rev-parse', 'HEAD'], { cwd: repoRoot() }).stdout?.trim() ?? null, terms: TERMS }, intake: summarize(sources), notes }
try { writeArtifact(`data/results/${name}`, payload) } catch (e) { process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`); process.exit(2) }
process.stdout.write(`RECORDED data/results/${name}\n${payload.intake.note}\n`)
