#!/usr/bin/env node
/** Parameterized Linux verification recorder (replaces record_linux_*.mjs). */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { abs, flag } from './lib/kit.mjs'
import { emitArtifact, requireStamp, sha256 } from './lib/record-kit.mjs'

const stamp = requireStamp('record_linux', false), round = flag('round', 'linux')
const dir = flag('dir', existsSync(abs('.tmp/r70-linux')) ? '.tmp/r70-linux' : '.tmp/linux-evidence')
const readOpt = (names) => { for (const n of names) { const p = abs(join(dir, n)); if (existsSync(p)) return { name: n, buf: readFileSync(p), text: readFileSync(p, 'utf8') } } return null }
const verify = readOpt(['verify.log']), mutate = readOpt(['mutate.log']), size = readOpt(['size.log'])
if (!verify || !mutate || !size) process.exit(3)
const versions = readOpt(['versions.log', 'host.txt']), cli = readOpt(['cli.log', 'cli-verify.log', 'cli-bin.log'])
const sizeOf = (l) => { const m = new RegExp(`${l}\\s+[—-]?\\s*(\\d+) of (\\d+)`).exec(size.text); return m ? { bytes: +m[1], cap: +m[2] } : null }
const tests = +(/tests (\d+)/.exec(verify.text)?.[1] ?? -1), pass = +(/pass (\d+)/.exec(verify.text)?.[1] ?? -1), fail = +(/fail (\d+)/.exec(verify.text)?.[1] ?? -1)
const gM = /ALL GREEN · (\d+) gates/.exec(verify.text), mM = /(\d+)\/(\d+) gates caught/.exec(mutate.text) ?? /NEGATIVE CONTROL PASSED · (\d)\/(\d)/.exec(mutate.text), expT = flag('expected-tests')
if ((expT !== undefined && tests !== +expT) || tests <= 0 || pass !== tests || fail !== 0 || !gM || !mM || mM[1] !== mM[2]) process.exit(4)
const sources = {}
for (const n of ['versions.log', 'host.txt', 'verify.log', 'mutate.log', 'size.log', 'cli.log', 'cli-verify.log', 'cli-bin.log', 'rules.log', 'hostile.log', 'cli-symlink.log', 'verify-npx.log', 'install.log']) {
  const it = readOpt([n]); if (it) sources[it.name] = sha256(it.buf)
}
emitArtifact('record_linux', flag('out', `data/results/live-linux-${stamp.replaceAll(':', '-')}.json`), {
  schema_version: 1, produced_by: 'scripts/record_linux.mjs', generated_at: stamp, round,
  host: { kernel: versions?.text.split(/\r?\n/).find((l) => l.startsWith('Linux')) ?? versions?.text.split(/\r?\n/)[0] ?? '', distro: /PRETTY_NAME="([^"]+)"/.exec(versions?.text ?? '')?.[1] ?? null, node: /v(\d+\.\d+\.\d+)/.exec(versions?.text ?? '')?.[1] ?? null },
  verify: { tests, pass, fail, gates: +gM[1], negative_control: `${mM[1]}/${mM[2]}`, fixtures: cli ? (/OK\s+(\d+)\s+fixture\(s\)/.exec(cli.text)?.[1] ?? null) : null },
  byte_account: { residency: sizeOf('size/residency'), cli: sizeOf('size/cli'), total: sizeOf('size/total'), core_total: sizeOf('size/core-total'), registry: sizeOf('size/core-file:registry\\.js') },
  sources,
})
