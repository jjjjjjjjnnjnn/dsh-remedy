#!/usr/bin/env node
/** Read-only seam inventory: node scripts/scan_plugin_seams.mjs [--profile desktop] [--stamp <ISO>] */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileUrl, flag, hasFlag, isoStamp, writeArtifact } from './lib/kit.mjs'

const profileName = flag('profile', 'desktop'), stamp = isoStamp(flag('stamp', new Date().toISOString()))
if (stamp === null) { process.stderr.write('scan_plugin_seams: invalid --stamp\n'); process.exit(2) }
const profileDir = join(homedir(), '.dsh', 'profiles', profileName)
if (!existsSync(join(profileDir, 'package.json'))) { process.stderr.write(`scan_plugin_seams: no profile at ${profileDir}\n`); process.exit(3) }

let bundles = []
try { const p = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8')); bundles = Array.isArray(p?.dsh?.profile?.bundles) ? p.dsh.profile.bundles : [] } catch {}

const core = await import(fileUrl('packages/core/dist/index.js'))
const scan = core.scanProfile(profileDir), inv = core.buildInventory(scan.packages)
const payload = {
  schema_version: 1, produced_by: 'scripts/scan_plugin_seams.mjs', generated_at: stamp,
  profile: { name: profileName, dir: profileDir, packages: scan.packages.length, bundle_order: bundles },
  reserved: ['remedy_unattributed'], seams: inv.seams, conflicts: inv.conflicts, warnings: inv.warnings,
  read: { files: scan.files_read, bytes: scan.bytes_read, skipped_large_files: scan.skipped_large_files, unreadable_dirs: scan.unreadable_dirs },
}
const red = core.redactValue(payload), out = flag('out', `data/results/seam-inventory-${stamp.replaceAll(':', '-')}.json`)
let digest; try { digest = writeArtifact(out, { ...red.value, redaction: red.summary }) } catch (e) { process.stderr.write(`${String(e)}\n`); process.exit(2) }
if (!hasFlag('json')) {
  process.stdout.write(`profile ${profileName}: ${scan.packages.length} packages, ${scan.files_read} files\n`)
  for (const r of inv.seams) process.stdout.write(`${r.same_seam ? 'SAME' : '    '}  ${r.seam.padEnd(24)} ${r.registrants.map((e) => `${e.name}${e.prepend ? '(prepend)' : ''}`).join(' -> ')}\n`)
}
process.stdout.write(`RECORDED ${out}\nsha256 ${digest}\n`)
