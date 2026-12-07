#!/usr/bin/env node
/** Gate: SSOT integrity for data/results/*.json + .sha256. */
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { exists, listDir, readText, runGate, sha256 } from './lib/kit.mjs'

const PRODUCERS = /^(scripts\/|dsh-remedy )/
const PRODUCER_ALIASES = new Map([
  ...['host', 'r53', 'r55', 'r56', 'r57', 'r58', 'r62', 'r65', 'r66', 'r69', 'r70'].map((r) => [`scripts/record_linux_${r}.mjs`, 'scripts/record_linux.mjs']),
  ...['absence', 'adaptation', 'capability_drift', 'completed_answer', 'credential_probe', 'empty_call_probe', 'explain_drift', 'external_fusion', 'external_refusal', 'install_acceptance', 'live_census', 'live_mount', 'neighbour_contract', 'neighbour_turn', 'prestep_enter', 'prestep_probe', 'prestep_ui', 'publish', 'r72_live', 'reach_truth', 'repair_turn', 'request_error_seam', 'session_sample', 'toolcall_turn'].map((k) => [`scripts/record_${k}.mjs`, 'scripts/record.mjs']),
  ...['probe_hostile_neighbours', 'probe_withdrawn_reachability', 'replay_malformed_corpus', 'stress_repair', 'redact_artifacts'].map((k) => [`scripts/${k}.mjs`, 'scripts/probe.mjs']),
])

export function resolveProducer(producer) { return PRODUCER_ALIASES.get(producer) ?? producer }

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await runGate('ssot', async ({ checks, mutate }) => {
    const entries = listDir('data/results').filter((e) => e.isFile && e.name.endsWith('.json'))
    checks.require('results-present', entries.length > 0, 'no data/results/*.json yet')
    for (const entry of entries) {
      const path = `data/results/${entry.name}`, text = readText(path)
      let payload
      try { payload = JSON.parse(text) } catch (e) { checks.add(`json:${entry.name}`, false, String(e)); continue }
      const ok = typeof payload.produced_by === 'string' && PRODUCERS.test(payload.produced_by) && typeof payload.generated_at === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(payload.generated_at) && payload.schema_version === 1
      checks.add(`fields:${entry.name}`, ok, ok ? `${payload.produced_by} @ ${payload.generated_at}` : 'invalid metadata')
      checks.add(`producer:${entry.name}`, typeof payload.produced_by === 'string' && (payload.produced_by.startsWith('dsh-remedy ') || exists(resolveProducer(payload.produced_by))), String(payload.produced_by ?? ''))
      let expected = null; try { expected = readText(`${path}.sha256`) } catch { expected = null }
      const actual = sha256(text), compared = mutate ? `${actual.slice(0, -1)}0` : actual
      checks.add(`hash:${entry.name}`, expected !== null && expected.trim().split(/\s+/)[0] === compared, expected === null ? 'missing .sha256' : compared.slice(0, 12))
    }
  })
}
