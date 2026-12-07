#!/usr/bin/env node
/** Reach report: node scripts/traffic-report.mjs [--json] */
import { execFileSync } from 'node:child_process'
import { latestShare } from './lib/reach.mjs'

const REPO = 'jjjjjjjjnnjnn/dsh-remedy', PACKAGES = ['dsh-remedy', 'dsh-remedy-core'], PERIOD = 'last-week', jsonOnly = process.argv.includes('--json')
const gh = (ep) => JSON.parse(execFileSync('gh', ['api', ep], { encoding: 'utf8', maxBuffer: 32 << 20 }))
async function npmJson(u) { const r = await fetch(u, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() }

export function assetSummary(assets) {
  return [{ name: 'plugin tarball', re: /^dsh-remedy-\d+\.\d+\.\d+\.tgz$/ }, { name: 'core tarball', re: /^dsh-remedy-core-\d+\.\d+\.\d+\.tgz$/ }].map((k) => {
    const f = assets.filter((a) => k.re.test(a.name)), dl = f.reduce((s, a) => s + (Number(a.downloads) || 0), 0)
    return { name: k.name, releases: f.length, downloads: dl, perRelease: f.length ? dl / f.length : 0 }
  })
}

const errors = [], fail = (l, e) => { errors.push(`${l}: ${String(e.message ?? e).slice(0, 120)}`); return null }, npm = {}
for (const name of PACKAGES) {
  try {
    const pv = await npmJson(`https://api.npmjs.org/versions/${name}/${PERIOD}`), pt = await npmJson(`https://api.npmjs.org/downloads/point/${PERIOD}/${name}`)
    const v = pv.downloads && typeof pv.downloads === 'object' ? pv.downloads : {}
    let meta = null; try { const p = await npmJson(`https://registry.npmjs.org/${encodeURIComponent(name)}`); meta = { published: Object.keys(p.versions ?? {}), time: p.time ?? {} } } catch (e) { fail(`registry:${name}`, e) }
    const win = { start: pt.start ?? null, end: pt.end ?? null }
    npm[name] = { period: PERIOD, window: win, downloads: typeof pt.downloads === 'number' ? pt.downloads : null, versions: v, published: meta?.published ?? null, latestShare: latestShare(v, meta?.published ?? null, win.end, meta?.time ?? {}) }
  } catch (e) { fail(`npm:${name}`, e) }
}

let views = null, clones = null, referrers = null, releases = null, ciRuns = null, meta = null
try { meta = gh(`repos/${REPO}`) } catch (e) { fail('repo metadata', e) }
try { views = gh(`repos/${REPO}/traffic/views`); clones = gh(`repos/${REPO}/traffic/clones`); referrers = gh(`repos/${REPO}/traffic/referrers`) } catch (e) { fail('github traffic', e) }
try { releases = gh(`repos/${REPO}/releases?per_page=20`).map((r) => ({ tag: r.tag_name, published: r.published_at, assets: r.assets.map((a) => ({ name: a.name, downloads: a.download_count })) })) } catch (e) { fail('github releases', e) }
try { ciRuns = (gh(`repos/${REPO}/actions/runs?per_page=100`).workflow_runs ?? []).length } catch (e) { fail('github actions', e) }

const ciBase = ciRuns === null ? null : ciRuns * 4, cloneCnt = typeof clones?.count === 'number' ? clones.count : null
const report = {
  schema_version: 1, produced_by: 'scripts/traffic-report.mjs', generated_at: new Date().toISOString(), repo: REPO, window: PERIOD, npm,
  github: {
    stars: typeof meta?.stargazers_count === 'number' ? meta.stargazers_count : null, forks: typeof meta?.forks_count === 'number' ? meta.forks_count : null,
    views: views ? { count: views.count, unique: views.unique } : 'unreachable',
    clones: clones ? { count: cloneCnt, unique: clones.unique, ciCloneBaseline: ciBase, humanish: cloneCnt === null ? null : Math.max(0, cloneCnt - (ciBase ?? 0)) } : 'unreachable',
    referrers: referrers ? referrers.slice(0, 10).map((r) => ({ source: r.referrer, views: r.count })) : 'unreachable',
    releases: releases ? releases.slice(0, 8) : 'unreachable',
    assets: releases ? assetSummary(releases.flatMap((r) => r.assets)) : [],
  },
  unreachable: errors,
}
if (jsonOnly) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
else {
  for (const n of PACKAGES) { const p = npm[n]; if (p) process.stdout.write(`${n}: downloads ${String(p.downloads)} · latestShare ${p.latestShare ? (p.latestShare.share * 100).toFixed(1) + '%' : 'n/a'}\n`) }
  process.stdout.write(`github views ${JSON.stringify(report.github.views)} · clones ${JSON.stringify(report.github.clones)}\n`)
  if (errors.length) process.stdout.write(`unreachable: ${errors.join('; ')}\n`)
}
if (errors.length > 0 && Object.keys(npm).length === 0) process.exit(2)
