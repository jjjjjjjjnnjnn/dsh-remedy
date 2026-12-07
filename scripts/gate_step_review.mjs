#!/usr/bin/env node
/** Gate: every gate has a 5-axis review with resolving evidence and AI disclosure session. */

import { exists, readJson, readText, runGate } from './lib/kit.mjs'

const AXES = ['correctness', 'reproducibility', 'compliance', 'ssot', 'adversarial']

await runGate('step-review', async ({ checks, mutate }) => {
  const ledger = readJson('audit/gate_ledger.json')
  const steps = readJson('audit/step_reviews.json').steps ?? []
  const gateIds = (ledger.gates ?? []).map((g) => g.id).sort()
  const reviewed = [...new Set(steps.map((s) => s.gate))].sort()
  checks.add('every-gate-reviewed', JSON.stringify(gateIds) === JSON.stringify(reviewed), `gates [${gateIds.join(',')}] vs reviewed [${reviewed.join(',')}]`)
  const ids = steps.map((s) => s.id)
  checks.add('step-ids-unique', new Set(ids).size === ids.length, ids.join(','))

  for (const [index, step] of steps.entries()) {
    const axes = mutate && index === 0 ? { ...step.axes, adversarial: '' } : (step.axes ?? {})
    const missing = AXES.filter((a) => typeof axes[a] !== 'string' || axes[a].trim() === '')
    checks.add(`axes:${step.id}`, missing.length === 0, missing.length === 0 ? 'five axes' : `missing ${missing.join(',')}`)
    const evidence = Array.isArray(step.evidence) ? step.evidence : []
    checks.add(`evidence:${step.id}`, evidence.length > 0, `${evidence.length} path(s)`)
    for (const p of evidence) checks.add(`evidence-exists:${step.id}:${p}`, exists(p), p)
  }

  const disclosure = readText('audit/AI_DISCLOSURE_LOG.md')
  checks.add('ai-disclosure-session', /SessionID/.test(disclosure) && /`[^`]+`/.test(disclosure), 'SessionID required')
  checks.add('ai-disclosure-patch', /P-0001/.test(disclosure), 'P-0001 required')
})
