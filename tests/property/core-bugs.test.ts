import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildInventory,
  closeMissingDelimiter,
  describePreflight,
  EFFORT_ORDER,
  endingOf,
  ENDINGS,
  findPatch,
  formatRemedyVerdict,
  fragmentFit,
  isFusedJsonObjectText,
  judgeRemedy,
  lostTools,
  messageAnswers,
  messageOnToolCall,
  noteAssistantMessage,
  orderRegistrants,
  PATCHES,
  patchRegistrySnapshot,
  preflightEffort,
  redact,
  redactValue,
  registrationsIn,
  registryProblems,
  repairToolCallArguments,
  resealToolCallArguments,
  reservedUsesIn,
  splitTopLevelJsonObjects,
  supportedEfforts,
  turnAnswered,
  turnOnToolCall,
  wouldRepair,
  type LastAnswer,
} from 'dsh-remedy-core'
import { array, bool, forall, int, json, pickGen, string } from './harness.ts'

const IDENT = pickGen(['read', 'write', 'ops_bash', 'ops_stat', 'ui_render', 'grep'])
const SAFE_USER = pickGen(['alice', 'bob', 'carol', 'dave_99'])

test('P-0001: fused plain JSON objects always split into parseable slices and repairToolCallArguments splits them', () => {
  forall(
    array(json(1), 4, 2),
    (items) => {
      const objs = items.filter((v) => v !== null && typeof v === 'object' && !Array.isArray(v))
      if (objs.length < 2) return
      const fused = objs.map((o) => JSON.stringify(o)).join('')
      const split = splitTopLevelJsonObjects(fused)
      assert.equal(split.ok, true)
      if (!split.ok) return
      assert.equal(split.slices.length, objs.length)
      assert.equal(isFusedJsonObjectText(fused), true)

      const res = repairToolCallArguments({ id: 'call_p1', name: 'read', arguments: fused })
      assert.equal(res.status, 'repaired')
      if (res.status !== 'repaired') return
      assert.equal(res.code, 'split')
      assert.equal(res.fragments, objs.length)
      assert.equal(wouldRepair({ id: 'call_p1', name: 'read', arguments: fused }), true)
    },
    { seed: 0x0001, runs: 300 },
  )
})

test('P-0002: repaired calls never collide with existingIds, respect maxCalls, and always parse as plain objects', () => {
  forall(
    array(json(1), 5, 2),
    (items) => {
      const objs = items.filter((v) => v !== null && typeof v === 'object' && !Array.isArray(v))
      if (objs.length < 2) return
      const fused = objs.map((o) => JSON.stringify(o)).join('')
      const existing = ['call_0#remedy-1', 'call_0#remedy-2']
      const res = repairToolCallArguments(
        { id: 'call_0', name: 'write', arguments: fused },
        { existingIds: existing, maxCalls: 8 },
      )
      assert.equal(res.status, 'repaired')
      if (res.status !== 'repaired') return
      const seen = new Set(existing)
      for (const [idx, call] of res.calls.entries()) {
        if (idx > 0) assert.ok(!seen.has(call.id), `collided with existing id ${call.id}`)
        seen.add(call.id)
        const parsed: unknown = JSON.parse(call.arguments)
        assert.ok(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed))
      }

      const capped = repairToolCallArguments(
        { id: 'call_0', name: 'write', arguments: fused },
        { maxCalls: 1 },
      )
      assert.equal(capped.status, 'rejected')
      if (capped.status === 'rejected') assert.equal(capped.code, 'too-many-calls')
    },
    { seed: 0x0002, runs: 250 },
  )
})

test('P-0003 & P-0034: refusal/unbooked failures never inflate repaired verdict states', () => {
  forall(
    array(int(0, 20), 6, 6),
    (nums) => {
      const counters = {
        streams: Math.max(1, nums[0]!),
        fused: 0,
        repaired: 0,
        unrepaired: 0,
        truncated: nums[1]!,
        errors: nums[2]!,
        refused: nums[3]!,
        withdrawn: nums[4]!,
      }
      const v = judgeRemedy(counters)
      assert.equal(v.state, 'quiet')
      const formatted = formatRemedyVerdict(v, counters)
      assert.ok(formatted.includes(`refused=${counters.refused}`))
      assert.ok(formatted.includes(`withdrawn=${counters.withdrawn}`))
    },
    { seed: 0x0003, runs: 200 },
  )
})

test('P-0004, P-0028 & P-0038: redact removes secrets, Windows escaped paths, POSIX paths, and encoded project keys across platforms', () => {
  forall(
    SAFE_USER,
    (user) => {
      const samples = [
        `C:\\Users\\${user}\\Desktop\\repo\\a.ts`,
        `C:\\\\Users\\\\${user}\\\\Desktop\\\\repo\\\\a.ts`,
        `C:/Users/${user}/Desktop/repo/a.ts`,
        `/home/${user}/Desktop/repo/a.ts`,
        `/Users/${user}/Desktop/repo/a.ts`,
        `--C-Users-${user}-Desktop-repo--`,
        `--Users-${user}-Desktop-repo--`,
        `--home-${user}-Desktop-repo--`,
        `sk-${user}0123456789abcdef`,
        `Bearer ${user}0123456789abcdef`,
        `${user}@example.com`,
      ]
      for (const s of samples) {
        const res = redact(s)
        assert.ok(res.summary.replacements >= 1, `failed to redact: ${s}`)
        assert.ok(!res.text.includes(user), `leaked user "${user}" in "${res.text}"`)
      }
      const valRes = redactValue({ path: samples[1], nested: [{ mail: samples[10] }] })
      const dump = JSON.stringify(valRes.value)
      assert.ok(!dump.includes(user))
      assert.ok(valRes.summary.replacements >= 2)
    },
    { seed: 0x0004, runs: 100 },
  )
})

test('P-0005: bare multi-line member value reseals uniquely, refuses ambiguity/single-line/truncation', () => {
  forall(
    array(string(24, 'abcdefghijklmnopqrstuvwxyz_; =()'), 3, 1),
    (lines) => {
      const blob = `\nconst ${lines.join('\n')}\n`
      const text = `{"code": ${blob}, "desc": "ok"}`
      const res = resealToolCallArguments(text)
      assert.equal(res.status, 'resealed')
      if (res.status !== 'resealed') return
      assert.equal(res.key, 'code')
      assert.equal(res.value, blob)
      const parsed = JSON.parse(res.text) as Record<string, unknown>
      assert.equal(Object.hasOwn(parsed, 'code'), true)
      assert.equal(parsed.code, blob)

      // Truncated is always refused
      assert.equal(resealToolCallArguments(text, { truncated: true }).status, 'refused')
      // Single-line bare token is always refused
      assert.equal(resealToolCallArguments('{"code": const_x, "desc": "ok"}').status, 'refused')
    },
    { seed: 0x0005, runs: 250 },
  )
})

test('P-0006, P-0044, P-0047 & P-0052: turn endings, answered blocks, reasoning-only silence, and tool-call ending', () => {
  assert.deepEqual([...ENDINGS], ['completed', 'max_tokens', 'aborted', 'error'])
  assert.equal(endingOf('max-tokens'), 'max_tokens')

  forall(
    array(bool(), 2, 2),
    (flags) => {
      const last = new Map<string, LastAnswer>()
      const hasTool = Boolean(flags[0])
      const hasText = Boolean(flags[1])
      const blocks = [
        { type: 'reasoning', text: 'thinking...' },
        ...(hasText ? [{ type: 'text', text: 'answer' }] : [{ type: 'text', text: '   ' }]),
        ...(hasTool ? [{ type: 'tool-call' }] : []),
      ]
      assert.equal(messageAnswers(blocks), hasTool || hasText)
      assert.equal(messageOnToolCall(blocks), hasTool)
      noteAssistantMessage(last, 'turn-1', 1, blocks)
      assert.equal(turnAnswered(last, 'turn-1'), hasTool || hasText)
      assert.equal(turnOnToolCall(last, 'turn-1'), hasTool)
    },
    { seed: 0x0044, runs: 200 },
  )
})

test('P-0013 & P-0042: preflightEffort enforces map precedence, suggests lower effort, and never mutates effective', () => {
  forall(
    pickGen([...EFFORT_ORDER, 'medium', 'ultra', undefined]),
    (declared) => {
      const cap = { reasoning: { efforts: ['off', 'high', 'xhigh', 'max'], defaultEffort: 'high' } }
      const d = preflightEffort(declared, cap)
      const sup = supportedEfforts(cap)
      assert.deepEqual([...sup], ['off', 'high', 'xhigh', 'max'])
      if (declared === undefined) {
        assert.equal(d.verdict, 'ok')
        assert.equal(d.effective, 'high')
      } else if (sup.includes(declared)) {
        assert.equal(d.verdict, 'ok')
        assert.equal(d.effective, declared)
      } else {
        assert.equal(d.verdict, 'refuse')
        assert.equal(d.effective, declared)
        assert.ok(d.suggestion !== undefined && sup.includes(d.suggestion))
      }
      const line = describePreflight('opendesign', 'model', d)
      assert.ok(line.startsWith('opendesign/model:'))
    },
    { seed: 0x0013, runs: 200 },
  )
})

test('P-0016 & P-0032: registry has 55 unique patches, zero structural problems, and O(1) findPatch parity', () => {
  assert.equal(PATCHES.length, 55)
  assert.deepEqual(registryProblems(), [])
  const snap = patchRegistrySnapshot()
  assert.equal(snap.schema_version, 1)
  assert.equal(snap.patches.length, PATCHES.length)

  forall(
    pickGen(PATCHES),
    (patch) => {
      assert.equal(findPatch(patch.id), patch)
      assert.equal(findPatch('P-9999'), undefined)
    },
    { seed: 0x0016, runs: 120 },
  )
})

test('P-0027 & P-0030: fragmentFit handles required, closed schema, type/enum/const, and open schemas conservatively', () => {
  forall(
    IDENT,
    (toolName) => {
      const closedSchema = {
        name: toolName,
        parameters: {
          type: 'object',
          required: ['file_path'],
          properties: {
            file_path: { type: 'string' },
            mode: { enum: ['fast', 'safe'] },
            v: { const: 1 },
          },
          additionalProperties: false,
        },
      }
      assert.equal(fragmentFit('{"file_path":"a.ts","mode":"fast","v":1}', closedSchema), 'fits')
      assert.equal(fragmentFit('{"command":"ls"}', closedSchema), 'foreign')
      assert.equal(fragmentFit('{"file_path":123}', closedSchema), 'foreign')
      assert.equal(fragmentFit('{"file_path":"a.ts","mode":"warp"}', closedSchema), 'foreign')
      assert.equal(fragmentFit('{"file_path":"a.ts","v":2}', closedSchema), 'foreign')
      assert.equal(fragmentFit('{"file_path":"a.ts","extra":1}', closedSchema), 'foreign')
      assert.equal(fragmentFit('{"command":"ls"}', { name: toolName, parameters: { type: 'object' } }), 'unproven')
    },
    { seed: 0x0030, runs: 100 },
  )
})

test('P-0033 & P-0036: empty identity is rejected and non-empty delta identity is preserved on repair', () => {
  forall(
    string(10, ' \t\n\u00A0\uFEFF\u2003\u3000'),
    (blank) => {
      const missingId = repairToolCallArguments({ id: blank, name: 'read', arguments: '{"a":1}{"b":2}' })
      assert.equal(missingId.status, 'rejected')
      if (missingId.status === 'rejected') assert.equal(missingId.code, 'missing-id')

      const missingName = repairToolCallArguments({ id: 'call_1', name: blank, arguments: '{"a":1}{"b":2}' })
      assert.equal(missingName.status, 'rejected')
      if (missingName.status === 'rejected') assert.equal(missingName.code, 'missing-name')

      const emptyArgs = repairToolCallArguments({ id: 'call_1', name: 'read', arguments: blank })
      assert.equal(emptyArgs.status, 'unchanged')
      if (emptyArgs.status === 'unchanged') assert.equal(emptyArgs.code, 'empty-arguments')
    },
    { seed: 0x0033, runs: 100 },
  )

  const preserved = repairToolCallArguments({ id: 'delta_id_42', name: 'read', arguments: '{"a":1}{"b":2}' })
  assert.equal(preserved.status, 'repaired')
  if (preserved.status === 'repaired') assert.equal(preserved.calls[0]?.id, 'delta_id_42')
})

test('P-0037: closeMissingDelimiter restores unique interior closer and refuses EOF / ambiguous / truncated', () => {
  forall(
    int(1, 5),
    (depth) => {
      const inner = `${'{"x":'.repeat(depth)}[1,2${'}'.repeat(depth)}`
      // Only missing the `]` before the `}`s: unique interior closer if depth >= 1
      const res = closeMissingDelimiter(inner)
      assert.equal(res.status, 'closed')
      if (res.status === 'closed') {
        assert.equal(res.delimiter, ']')
        assert.doesNotThrow(() => JSON.parse(res.text))
      }
      assert.equal(closeMissingDelimiter(inner, { truncated: true }).status, 'refused')
      // Missing final closer only (no closer site at all)
      assert.equal(closeMissingDelimiter('{"a":1').status, 'refused')
    },
    { seed: 0x0037, runs: 100 },
  )
})

test('P-0050: capabilityDrift books at most one loss per tool and ignores series/unknown/post-drop calls', () => {
  forall(
    array(IDENT, 6, 1),
    (names) => {
      const used = names[0]!
      const unused = 'never_called_tool'
      const losses = lostTools(
        [
          { seq: 1, reason: 'initial', tools: [used, unused] },
          { seq: 5, reason: 'series', tools: [] },
          { seq: 6, reason: 'unknown', tools: [] },
          { seq: 10, reason: 'resume', tools: [] },
          { seq: 20, reason: 'change', tools: [] },
        ],
        [
          { seq: 3, name: used },
          { seq: 15, name: used },
          { seq: 16, name: 'called_after_drop' },
        ],
      )
      assert.equal(losses.length, 1)
      assert.equal(losses[0]?.tool, used)
      assert.equal(losses[0]?.atSeq, 10)
      assert.equal(losses[0]?.callsBefore, 1)
    },
    { seed: 0x0050, runs: 150 },
  )
})

test('P-0054 & B-07: reservedUsesIn & seams detect reserved name and dotted ctx.on/ctx.emit registrations', () => {
  forall(
    bool(),
    (prepend) => {
      const code = `ctx.on('llm/stream', fn, { prepend: ${prepend} }); ctx.emit('agent/error', ev);`
      const regs = registrationsIn(code)
      assert.equal(regs.length, 2)
      assert.equal(regs[0]?.seam, 'llm/stream')
      assert.equal(regs[0]?.prepend, prepend)
      assert.equal(regs[1]?.seam, 'agent/error')
      assert.deepEqual(reservedUsesIn('tools.includes("remedy_unattributed")', ['remedy_unattributed']), ['remedy_unattributed'])

      const inv = buildInventory([
        { name: 'dsh-remedy', version: '0.4.20', load_index: 1, registrations: regs, reserved: ['remedy_unattributed'] },
        { name: 'third-party', version: '1.0.0', load_index: 2, registrations: [], reserved: ['remedy_unattributed'] },
      ])
      assert.equal(inv.warnings.some((w) => w.includes('third-party@1.0.0 uses the reserved name')), true)
      assert.equal(inv.warnings.some((w) => w.includes('dsh-remedy@0.4.20 uses the reserved name')), false)
      assert.equal(orderRegistrants(regs.map((r, idx) => ({ prepend: r.prepend, load_index: idx }))).length, 2)
    },
    { seed: 0x0054, runs: 50 },
  )
})
