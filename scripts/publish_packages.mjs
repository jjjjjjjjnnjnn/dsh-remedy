import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url))), ORDER = ['packages/core', 'packages/plugin']
const flag = (n, fb) => { const i = process.argv.indexOf(`--${n}`); return i === -1 ? fb : process.argv[i + 1] }
const dryRun = process.argv.includes('--dry-run'), otp = flag('otp', null), WINDOWS = process.platform === 'win32'
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8')), UNPUBLISHABLE = /^(workspace|file|link|portal):/, BLOCK = 512

export function unpublishableDependencies(manifest) {
  const problems = []
  for (const f of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const b = manifest?.[f]; if (!b) continue
    for (const [k, v] of Object.entries(b)) if (typeof v === 'string' && UNPUBLISHABLE.test(v)) problems.push(`${f}.${k} is "${v}"; unpublishable protocol`)
  }
  return problems
}

export function publishProblems({ root, core, plugin, distExists, packed }) {
  const p = []
  if (root.private !== true) p.push('root must stay "private": true')
  if (core.name !== 'dsh-remedy-core') p.push(`core is ${core.name}`)
  if (plugin.name !== 'dsh-remedy') p.push(`plugin is ${plugin.name}`)
  if (core.version !== plugin.version) p.push(`core ${core.version} != plugin ${plugin.version}`)
  if (core.publishConfig?.access !== 'public') p.push('core publishConfig must be public')
  if (plugin.publishConfig?.access !== 'public') p.push('plugin publishConfig must be public')
  if (!distExists.core) p.push('core dist missing; run pnpm run build')
  if (!distExists.plugin) p.push('plugin dist missing; run pnpm run build')
  if (packed?.core) p.push(`packed core: ${packed.core}`)
  if (packed?.plugin) p.push(`packed plugin: ${packed.plugin}`)
  return p
}

export function npmFailureAdvice(status) {
  if (status === 404) return ['404 on PUT: check `npm whoami`; if 401 run `npm login`']
  if (status === 401 || status === 403) return ['Unauthenticated: run `npm login` and check `npm whoami`']
  if (status === 402 || status === 429) return ['Rate limited or billing: wait, then run `npm whoami`']
  return ['Pass --otp <code> if prompted, or check `npm whoami`']
}

export function publishAuthProblems(whoami) {
  const status = whoami?.status, name = String(whoami?.stdout ?? '').trim(), said = `${whoami?.stdout ?? ''}\n${whoami?.stderr ?? ''}`
  if (status === 0 && name !== '') return []
  if (status === 0) return ['`npm whoami` empty; run `npm login`']
  if (status === 401 || status === 403 || /(?:E40[13]|401 Unauthorized|403 Forbidden)/.test(said)) return ['`npm whoami` answered 401; run `npm login`']
  const detail = String(whoami?.stderr ?? '').split('\n').find((l) => l.trim() !== '') ?? 'no output'
  return [`\`npm whoami\` exited ${String(status ?? 'without status')}: ${detail.trim()}`]
}

export function otpAdvice(status, stderr) {
  const text = String(stderr ?? '')
  if (status !== 1 || !/EOTP|one-time password/i.test(text)) return []
  return [
    'The registry wants a one-time password; this is EOTP, not a permission problem.',
    '  re-run with --otp <code> from your authenticator, or open the URL npm printed:',
    ...text.split('\n').map((l) => l.replace(/npm error\s*/g, '').trim()).filter((l) => l.startsWith('http')).map((u) => `  ${u}`),
  ]
}

export function windowsStatusAdvice(status) {
  if (typeof status !== 'number') return []
  const msg = (code) => [`npm exited ${status} (Windows 0x${code}) before it answered the registry. Re-run \`npm publish <tarball> --access public\`.`]
  return status === 3221226505 ? msg('C0000409') : status === 3221225477 ? msg('C0000005') : []
}

export function packedManifest(tgzPath) {
  const bytes = gunzipSync(readFileSync(tgzPath))
  for (let offset = 0; offset + BLOCK <= bytes.length;) {
    const hdr = bytes.subarray(offset, offset + BLOCK), name = hdr.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')
    if (name === '') return null
    const size = Number.parseInt(hdr.subarray(124, 136).toString('utf8').trim(), 8); if (!Number.isFinite(size) || size < 0) return null
    const body = offset + BLOCK
    if (name === 'package/package.json') return JSON.parse(bytes.subarray(body, body + size).toString('utf8'))
    offset = body + Math.ceil(size / BLOCK) * BLOCK
  }
  return null
}

const run = (c, a, cwd, stdio = 'inherit') => spawnSync(WINDOWS ? [c, ...a].join(' ') : c, WINDOWS ? [] : a, { cwd, stdio, encoding: 'utf8', shell: WINDOWS })

function main() {
  const root = readJson(join(ROOT, 'package.json')), core = readJson(join(ROOT, 'packages/core/package.json')), plugin = readJson(join(ROOT, 'packages/plugin/package.json'))
  const probs = publishProblems({ root, core, plugin, distExists: { core: existsSync(join(ROOT, 'packages/core/dist/index.js')), plugin: existsSync(join(ROOT, 'packages/plugin/dist/cli.js')) } })
  if (probs.length) { console.error('publish refused:', probs.join('; ')); return 2 }
  const auth = publishAuthProblems(run('npm', ['whoami'], ROOT, 'pipe'))
  if (auth.length) { (dryRun ? console.warn : console.error)(auth.join('; ')); if (!dryRun) return 2 }
  const staging = mkdtempSync(join(tmpdir(), 'dsh-remedy-publish-'))
  try {
    for (const rel of ORDER) {
      const cwd = join(ROOT, rel), m = readJson(join(cwd, 'package.json'))
      if (run('pnpm', ['pack', '--pack-destination', staging], cwd).status !== 0) return 1
      const tgz = join(staging, `${m.name}-${m.version}.tgz`), pub = existsSync(tgz) ? packedManifest(tgz) : null
      if (!pub || unpublishableDependencies(pub).length || (rel === 'packages/plugin' && pub.dependencies?.[core.name] !== core.version)) return 1
      const res = run('npm', ['publish', tgz, '--access', 'public', ...(otp ? ['--otp', otp] : []), ...(dryRun ? ['--dry-run'] : [])], cwd, 'pipe')
      if (res.stdout) process.stdout.write(String(res.stdout)); if (res.stderr) process.stderr.write(String(res.stderr))
      if (res.status !== 0) {
        const adv = windowsStatusAdvice(res.status), otpA = otpAdvice(res.status, res.stderr)
        for (const l of adv.length ? adv : otpA.length ? otpA : npmFailureAdvice(res.status)) console.error(l)
        return res.status ?? 1
      }
    }
  } finally { rmSync(staging, { force: true, recursive: true }) }
  console.log(dryRun ? 'dry run ok.' : 'published. Next: node scripts/record.mjs --kind publish --stamp <ISO> --retries 3')
  return 0
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) process.exitCode = main()
