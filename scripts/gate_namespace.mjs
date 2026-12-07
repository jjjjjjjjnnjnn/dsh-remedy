#!/usr/bin/env node
/** Gate: cordis.patch.yml only mounts insert: remedy-* rows under bare name dsh-remedy. */

import { exists, readJson, readText, runGate } from './lib/kit.mjs'

const UPSTREAM_IDS = new Set(['plugin-manager', 'plugin-market', 'tools', 'session', 'llm', 'web', 'permission', 'agent-loop', 'client-modules'])
const RESERVED_CONFIG_KEYS = new Set(['llm', 'tools', 'session', 'web', 'permission', 'pluginManager', 'plugin-manager'])

function parsePatch(text) {
  const problems = [], rows = []
  let inInsert = false, insertIndent = -1, current = null
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '' || line.trim().startsWith('#')) continue
    const indent = /^ */.exec(line)[0].length
    const trimmed = line.trim()
    if (trimmed === '- insert:') { inInsert = true; insertIndent = indent; current = null; continue }
    if (inInsert && indent <= insertIndent) { inInsert = false; current = null }
    if (trimmed.startsWith('- id:')) {
      const id = trimmed.slice(5).trim()
      if (!inInsert) problems.push(`row "${id}" is a bare patch target, not an insert:`)
      current = { id, indent, keys: {} }
      rows.push(current)
      continue
    }
    if (current !== null && indent > current.indent) {
      const m = /^([A-Za-z_][A-Za-z0-9_-]*):\s*(.*)$/.exec(trimmed)
      if (m) current.keys[m[1]] = m[2]
    }
  }
  if (rows.length === 0) problems.push('no rows found')
  for (const row of rows) {
    if (!row.id.startsWith('remedy-')) problems.push(`row "${row.id}" must start with "remedy-"`)
    if (UPSTREAM_IDS.has(row.id)) problems.push(`row "${row.id}" reuses an upstream id`)
    if (row.keys.name !== 'dsh-remedy') problems.push(`row "${row.id}" must mount bare name "dsh-remedy"`)
    for (const key of Object.keys(row.keys)) if (RESERVED_CONFIG_KEYS.has(key)) problems.push(`row "${row.id}" shadows "${key}"`)
  }
  return { problems, rows }
}

await runGate('namespace', async ({ checks, mutate }) => {
  const base = readText('packages/plugin/cordis.patch.yml')
  const { problems, rows } = parsePatch(mutate ? `${base}\n- id: tools\n  name: dsh-remedy\n` : base)
  checks.require('rows-present', rows.length > 0, `${rows.length} row(s)`)
  checks.require('patch-shape', problems.length === 0, problems.join('; '))
  const pkg = readJson('packages/plugin/package.json')
  checks.add('package-name', pkg.name === 'dsh-remedy', String(pkg.name))
  checks.add('bundle-patch', pkg.dsh?.bundle?.patch === './cordis.patch.yml', String(pkg.dsh?.bundle?.patch))
  checks.add('module-built', exists('packages/plugin/dist/index.js'), 'packages/plugin/dist/index.js')
})
