import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function desktopVersionOf(parsed) {
  if (parsed === null || typeof parsed !== 'object') return null
  return typeof parsed.desktopVersion === 'string' && parsed.desktopVersion.trim() !== '' ? parsed.desktopVersion : null
}

export function readRuntimeVersion(candidates) {
  for (const c of candidates) {
    if (typeof c !== 'string' || c === '' || !existsSync(c)) continue
    try {
      const version = desktopVersionOf(JSON.parse(readFileSync(c, 'utf8')))
      if (version !== null) return { version, source: c, sha256: createHash('sha256').update(readFileSync(c)).digest('hex') }
    } catch { /* unreadable */ }
  }
  return { version: null, source: null, sha256: null }
}

export function runtimeCandidates(env = process.env, home) {
  const out = []
  if (typeof env.LOCALAPPDATA === 'string' && env.LOCALAPPDATA !== '') {
    out.push(join(env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'primary-runtime', 'runtime.json'))
  }
  if (typeof home === 'string' && home !== '') out.push(join(home, 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json'))
  return out
}
