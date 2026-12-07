import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildInventory,
  capabilityDrift,
  closeMissingDelimiter,
  EFFORT_ORDER,
  formatRemedyVerdict,
  fragmentFit,
  isFusedJsonObjectText,
  judgeRemedy,
  lostTools,
  noteAssistantMessage,
  orderRegistrants,
  preflightEffort,
  redact,
  repairToolCallArguments,
  resealToolCallArguments,
  splitTopLevelJsonObjects,
  supportedEfforts,
  turnAnswered,
  turnOnToolCall,
  type CloserResult,
  type EffortLevel,
  type LastAnswer,
  type ModelCapability,
} from 'dsh-remedy-core'
import { array, bool, forall, int, json, makeRng, pickGen, string } from './harness.ts'

// Brute-force reference implementation of `closeMissingDelimiter` (original semantics)
function refPlain(text: string): boolean {
  try {
    const value: unknown = JSON.parse(text)
    return value !== null && typeof value === 'object' && !Array.isArray(value)
  } catch {
    return false
  }
}

function refCloseMissingDelimiter(text: string, options: { readonly truncated?: boolean } = {}): CloserResult {
  if (options.truncated === true) return { status: 'refused', code: 'closer-unproven', detail: '' }
  if (text.length > 32768) return { status: 'refused', code: 'closer-unproven', detail: '' }
  if (refPlain(text)) return { status: 'refused', code: 'closer-unproven', detail: '' }

  const found: Array<{ at: number; delimiter: ']' | '}'; text: string }> = []
  let inString = false
  let escaped = false
  let sites = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch !== '}' && ch !== ']') continue
    sites += 1
    if (sites > 1024) return { status: 'refused', code: 'closer-unproven', detail: '' }
    for (const delimiter of [']', '}'] as const) {
      const rebuilt = `${text.slice(0, i)}${delimiter}${text.slice(i)}`
      if (refPlain(rebuilt)) found.push({ at: i, delimiter, text: rebuilt })
    }
  }
  if (inString) return { status: 'refused', code: 'closer-unproven', detail: '' }
  if (found.length === 0) return { status: 'refused', code: 'closer-unproven', detail: '' }
  if (found.length > 1) return { status: 'refused', code: 'closer-ambiguous', detail: '' }
  const only = found[0]!
  return { status: 'closed', at: only.at, delimiter: only.delimiter, text: only.text }
}

test('I-01: json-split balances strings/depth, never splits inside strings, and mismatched {] is rejected downstream', () => {
  const objGen = json(2)
  forall(
    array(objGen, 5, 1),
    (objs) => {
      const normalized = objs.filter((v) => v !== null && typeof v === 'object' && !Array.isArray(v))
      if (normalized.length === 0) return true
      const rawSlices = normalized.map((o) => JSON.stringify(o))
      const text = rawSlices.join(' \n\t ')
      const split = splitTopLevelJsonObjects(text)
      assert.equal(split.ok, true)
      if (!split.ok) return
      assert.deepEqual(split.slices, rawSlices)
      assert.equal(isFusedJsonObjectText(text), rawSlices.length >= 2)
      for (const slice of split.slices) {
        assert.equal(slice.startsWith('{'), true)
        assert.equal(slice.endsWith('}'), true)
        assert.doesNotThrow(() => JSON.parse(slice))
      }
      return true
    },
    { seed: 0x101a, runs: 600 },
  )

  // Arbitrary strings: any accepted split slice starts with `{`, ends with `}` or `]`,
  // and any mismatched `{]` slice is rejected by `repairToolCallArguments`.
  forall(
    string(80, '{}[]":\\,a1 \n\t'),
    (text) => {
      const split = splitTopLevelJsonObjects(text)
      if (!split.ok) {
        assert.equal(isFusedJsonObjectText(text), false)
        return
      }
      for (const slice of split.slices) {
        assert.equal(slice.startsWith('{'), true)
        assert.ok(slice.endsWith('}') || slice.endsWith(']'))
      }
      const repaired = repairToolCallArguments({ id: 'c1', name: 'read', arguments: text })
      if (repaired.status === 'repaired') {
        for (const call of repaired.calls) {
          const parsed: unknown = JSON.parse(call.arguments)
          assert.ok(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed))
        }
      }
    },
    { seed: 0x101b, runs: 1500 },
  )

  // Explicit mismatched `{]` case from I-01 proof note
  const mismatched = '{"a":[1,2}{"b":3}'
  const repairRes = repairToolCallArguments({ id: 'c1', name: 'read', arguments: mismatched })
  assert.equal(repairRes.status, 'rejected')
})

test('I-02: closeMissingDelimiter matches brute-force reference over 55,000+ cases', () => {
  const rng = makeRng(0x102c105e)
  const templates = [
    '{"a":[1,2]}',
    '{"a":{"b":[1,2]},"c":3}',
    '{"root":"c1","components":[{"id":"c1","props":{"options":[{"id":"a"}]}}]}',
    '{"k":"} ] { [","arr":[{"x":1}]}',
    '{"a":{"b":"escaped \\" } [ quote"}}',
  ]

  let checked = 0
  const verifyCase = (candidate: string, truncated = false) => {
    const actual = closeMissingDelimiter(candidate, truncated ? { truncated: true } : {})
    const expected = refCloseMissingDelimiter(candidate, truncated ? { truncated: true } : {})
    assert.equal(actual.status, expected.status, `status mismatch on ${JSON.stringify(candidate)}`)
    if (actual.status === 'closed' && expected.status === 'closed') {
      assert.equal(actual.at, expected.at, `at mismatch on ${JSON.stringify(candidate)}`)
      assert.equal(actual.delimiter, expected.delimiter, `delimiter mismatch on ${JSON.stringify(candidate)}`)
      assert.equal(actual.text, expected.text, `text mismatch on ${JSON.stringify(candidate)}`)
      assert.equal(`${actual.text.slice(0, actual.at)}${actual.text.slice(actual.at + 1)}`, candidate)
    } else if (actual.status === 'refused' && expected.status === 'refused') {
      assert.equal(actual.code, expected.code, `refusal code mismatch on ${JSON.stringify(candidate)}`)
    }
    checked += 1
  }

  // 1. Systematic single-closer deletion & mutation on valid JSON shapes (~20,000 cases)
  for (let i = 0; i < 4000; i += 1) {
    const base =
      i % 2 === 0
        ? rng.pick(templates)
        : JSON.stringify(json(2).generate(rng))
    if (typeof base !== 'string') continue
    verifyCase(base, false)
    // Drop one closer or swap one closer or insert extra bracket
    const closerPositions: number[] = []
    for (let j = 0; j < base.length; j += 1) {
      if (base[j] === '}' || base[j] === ']') closerPositions.push(j)
    }
    if (closerPositions.length > 0) {
      const dropAt = rng.pick(closerPositions)
      verifyCase(base.slice(0, dropAt) + base.slice(dropAt + 1), false)
      verifyCase(base.slice(0, dropAt) + (base[dropAt] === '}' ? ']' : '}') + base.slice(dropAt + 1), false)
      verifyCase(base.slice(0, dropAt) + ']' + base.slice(dropAt), false)
      if (i % 10 === 0) {
        verifyCase(base.slice(0, dropAt) + base.slice(dropAt + 1), true)
      }
    }
    // Truncated prefix
    if (base.length > 3) {
      const cut = rng.int(1, base.length - 1)
      verifyCase(base.slice(0, cut), false)
    }
    // Fused pair
    verifyCase(`${base}${rng.pick(templates)}`, false)
  }

  // 2. Random adversarial bracket/string soup (~35,000 cases)
  const alphabet = '{}[]":\\,a1 '
  for (let i = 0; i < 35_000; i += 1) {
    const len = rng.int(1, 32)
    let s = '{'
    for (let k = 0; k < len; k += 1) {
      s += alphabet[rng.nat(alphabet.length - 1)]!
    }
    verifyCase(s, false)
  }

  assert.ok(checked >= 55_000, `expected >= 55000 checks, ran ${checked}`)
})

test('I-03: reseal enforces Object.hasOwn + depth-1 member head validation against prototype & nested shadowing', () => {
  // Explicit regression counterexamples for I-03
  const protoNestedCases = [
    '{"outer": {"toString": \nfoo\n, "a": 1}}',
    '{"outer": {"constructor": \nfoo\n, "a": 1}}',
    '{"outer": {"valueOf": \nfoo\n, "a": 1}}',
    '{"outer": {"__proto__": \nfoo\n, "a": 1}}',
    '{"code": "\\nfoo\\n", "nested": {"code": \nfoo\n, "a": 1}}',
    '{"toString": "\\nfoo\\n", "nested": {"toString": \nfoo\n, "a": 1}}',
    '{"a": {"b": \nline1\nline2\n, "c": 1}, "b": "\\nline1\\nline2\\n"}',
  ]
  for (const text of protoNestedCases) {
    const res = resealToolCallArguments(text)
    assert.equal(res.status, 'refused', `nested/prototype case must refuse, got resealed for: ${text}`)
  }

  // Top-level bare __proto__ or toString at depth 1 DOES reseal safely via own property check
  const topLevelProto = '{"__proto__": \nconst x = 1;\n, "a": 1}'
  const protoRes = resealToolCallArguments(topLevelProto)
  assert.equal(protoRes.status, 'resealed')
  if (protoRes.status === 'resealed') {
    assert.equal(protoRes.key, '__proto__')
    const parsed = JSON.parse(protoRes.text) as Record<string, unknown>
    assert.equal(Object.hasOwn(parsed, '__proto__'), true)
    assert.equal(Object.getOwnPropertyDescriptor(parsed, '__proto__')?.value, '\nconst x = 1;\n')
  }

  // Exhaustive combinatorial check over (outerKey, innerKey, outerQuoted, innerBare)
  const keys = ['code', 'toString', 'constructor', '__proto__', 'other']
  const blob = '\nconst x = 1;\n'
  const quotedBlob = JSON.stringify(blob)
  for (const outerKey of keys) {
    for (const innerKey of keys) {
      // Nested bare value under outer object should ALWAYS refuse (not depth-1)
      const nestedOnly = `{"${outerKey}": ${quotedBlob}, "nested": {"${innerKey}": ${blob}, "z": 1}}`
      assert.equal(
        resealToolCallArguments(nestedOnly).status,
        'refused',
        `nested bare value (${outerKey}/${innerKey}) must refuse`,
      )
      // Top-level bare value with sibling nested object should reseal ONLY to outerKey
      if (outerKey !== 'nested') {
        const topWithNested = `{"${outerKey}": ${blob}, "nested": {"${innerKey}": "ok", "z": 1}}`
        const res = resealToolCallArguments(topWithNested)
        assert.equal(res.status, 'resealed', `top-level bare (${outerKey}/${innerKey}) should reseal`)
        if (res.status === 'resealed') {
          assert.equal(res.key, outerKey)
          const parsed = JSON.parse(res.text) as Record<string, unknown>
          assert.equal(Object.hasOwn(parsed, outerKey), true)
          assert.equal(Object.getOwnPropertyDescriptor(parsed, outerKey)?.value, blob)
        }
      }
    }
  }
})

test('I-05: redact is idempotent and never leaks any of the 7 secret/path classes', () => {
  const secretPieces = [
    'sk-abcdefghij1234567890',
    'Bearer abcdefghijklmnop123',
    'api_key="supersecret12345"',
    'password: mysecretpassword99',
    'alice.bob@company.example.com',
    'C:\\Users\\alice\\Desktop\\proj\\a.ts',
    'C:\\\\Users\\\\alice\\\\Desktop\\\\proj\\\\a.ts',
    'C:/Users/alice/Desktop/proj/a.ts',
    '/home/alice/work/file.ts',
    '/Users/alice/work/file.ts',
    '--C-Users-alice-Desktop-repo--',
    '--Users-alice-Desktop-repo--',
    '--home-alice-Desktop-repo--',
  ]
  forall(
    array(pickGen([...secretPieces, ' normal text ', '{"k":', '}']), 6, 1),
    (parts) => {
      const input = parts.join(' ')
      const pass1 = redact(input)
      const pass2 = redact(pass1.text)
      assert.equal(pass2.text, pass1.text, 'redact must be idempotent')
      assert.equal(pass2.summary.replacements, 0, 'second pass must report 0 replacements')
      assert.deepEqual(pass2.summary.kinds, [])
      assert.ok(!pass1.text.includes('abcdefghij1234567890'), 'leaked api-key')
      assert.ok(!pass1.text.includes('abcdefghijklmnop123'), 'leaked bearer')
      assert.ok(!pass1.text.includes('supersecret12345'), 'leaked assignment')
      assert.ok(!pass1.text.includes('mysecretpassword99'), 'leaked password')
      assert.ok(!pass1.text.includes('alice.bob@company.example.com'), 'leaked email')
      assert.ok(!/\\alice\\|\/alice\/|-alice-/.test(pass1.text), 'leaked home account')
    },
    { seed: 0x1055, runs: 800 },
  )
})

test('I-07: preflightEffort exhaustive check over all 2^5 x 2^5 x 6 = 6,144 combinations', () => {
  const levels = EFFORT_ORDER
  const declaredChoices: ReadonlyArray<EffortLevel | undefined> = [undefined, ...levels]
  let count = 0

  for (let effMask = 0; effMask < 32; effMask += 1) {
    const efforts = levels.filter((_, idx) => (effMask & (1 << idx)) !== 0)
    for (let mapMask = 0; mapMask < 32; mapMask += 1) {
      // bit = 1 => explicit null; bit = 0 => mapped wire string (non-empty map)
      const thinkingLevelMap: Record<string, unknown> = {}
      for (let idx = 0; idx < 5; idx += 1) {
        const lvl = levels[idx]!
        thinkingLevelMap[lvl] = (mapMask & (1 << idx)) !== 0 ? null : lvl
      }
      const cap: ModelCapability = { reasoning: { efforts, thinkingLevelMap, defaultEffort: 'high' } }
      const sup = supportedEfforts(cap)

      // Map-over-efforts precedence: result depends only on mapMask, not effMask
      const expectedByMap = levels.filter((_, idx) => (mapMask & (1 << idx)) === 0)
      assert.deepEqual([...sup], expectedByMap)

      for (const declared of declaredChoices) {
        const decision = preflightEffort(declared, cap)
        count += 1
        if (declared === undefined) {
          assert.equal(decision.verdict, 'ok')
          assert.equal(decision.effective, 'high')
        } else if (sup.includes(declared)) {
          assert.equal(decision.verdict, 'ok')
          assert.equal(decision.effective, declared)
        } else {
          assert.equal(decision.verdict, 'refuse')
          assert.equal(decision.effective, declared, 'never silently clamp effective')
          if (sup.length > 0) {
            assert.ok(decision.suggestion !== undefined && sup.includes(decision.suggestion))
          } else {
            assert.equal(decision.suggestion, undefined)
          }
        }
      }
    }
  }
  assert.equal(count, 6144)
})

test('I-08: attribute conservative soundness on undecidable schemas & non-objects', () => {
  const undecidableSchemas = [
    undefined,
    {},
    { type: 'object' },
    { type: 'object', properties: { a: { oneOf: [{ type: 'string' }, { type: 'number' }] } } },
    { type: 'object', properties: { a: { anyOf: [{ type: 'string' }], pattern: '^[a-z]+$' } } },
  ]

  forall(
    json(2),
    (val) => {
      const text = JSON.stringify(val)
      const isPlainObj = val !== null && typeof val === 'object' && !Array.isArray(val)
      for (const parameters of undecidableSchemas) {
        const fit = fragmentFit(text, { name: 'tool', ...(parameters ? { parameters } : {}) })
        if (!isPlainObj) {
          assert.equal(fit, 'foreign', 'non-object must always be foreign')
        } else {
          assert.notEqual(fit, 'foreign', 'undecidable schema must never claim foreign on plain object')
        }
      }
    },
    { seed: 0x1080, runs: 500 },
  )

  for (const invalid of ['{bad', '123', '"str"', 'null', '[1,2]']) {
    assert.equal(fragmentFit(invalid, { name: 'tool', parameters: { type: 'object' } }), 'foreign')
  }
})

test('I-10: answer last-step dominance, capability <=1 loss, verdict 4-state partition, seams order monotonicity', () => {
  // 1. answer.ts: last step dominates regardless of arrival order
  const stepGen = array(
    {
      generate(rng) {
        return {
          step: rng.int(1, 20),
          answered: rng.bool(),
          toolCall: rng.bool(),
        }
      },
      *shrink() {},
    },
    10,
    1,
  )
  forall(
    stepGen,
    (events) => {
      const last = new Map<string, LastAnswer>()
      let maxStep = -Infinity
      let expectedAnswered = false
      let expectedTool = false
      for (const ev of events) {
        const blocks = ev.toolCall
          ? [{ type: 'tool-call' }]
          : ev.answered
            ? [{ type: 'text', text: 'ok' }]
            : [{ type: 'reasoning', text: 'think' }]
        noteAssistantMessage(last, 't1', ev.step, blocks)
        if (ev.step >= maxStep) {
          maxStep = ev.step
          expectedAnswered = ev.answered || ev.toolCall
          expectedTool = ev.toolCall
        }
      }
      assert.equal(turnAnswered(last, 't1'), expectedAnswered)
      assert.equal(turnOnToolCall(last, 't1'), expectedTool)
    },
    { seed: 0x10a1, runs: 400 },
  )

  // 2. capability.ts: <= 1 loss per tool, incremental matches lostTools
  const toolsPool = ['read', 'write', 'ops_stat', 'ops_glob']
  const capTraceGen = {
    generate(rng: ReturnType<typeof makeRng>) {
      const headers: Array<{ seq: number; reason: string; tools: string[] }> = []
      const calls: Array<{ seq: number; name: string }> = []
      const n = rng.int(1, 40)
      for (let seq = 1; seq <= n; seq += 1) {
        if (rng.bool(0.3)) {
          const reason = rng.pick(['initial', 'resume', 'change', 'series', 'unknown'])
          const tools = toolsPool.filter(() => rng.bool(0.5))
          headers.push({ seq, reason, tools })
        } else {
          calls.push({ seq, name: rng.pick(toolsPool) })
        }
      }
      return { headers, calls }
    },
    *shrink() {},
  }
  forall(
    capTraceGen,
    ({ headers, calls }) => {
      const losses = lostTools(headers, calls)
      const seenTools = new Set<string>()
      for (const loss of losses) {
        assert.ok(!seenTools.has(loss.tool), `duplicate loss for ${loss.tool}`)
        seenTools.add(loss.tool)
        assert.ok(loss.reason === 'resume' || loss.reason === 'change')
        assert.ok(loss.callsBefore >= 1)
        const priorCalls = calls.filter((c) => c.name === loss.tool && c.seq < loss.atSeq).length
        assert.equal(loss.callsBefore, priorCalls)
      }
      // Also verify incremental capabilityDrift matches when fed in sorted order
      const d = capabilityDrift()
      const merged = [
        ...headers.map((h) => ({ kind: 'h' as const, seq: h.seq, h })),
        ...calls.map((c) => ({ kind: 'c' as const, seq: c.seq, c })),
      ].sort((a, b) => a.seq - b.seq)
      for (const ev of merged) {
        if (ev.kind === 'h') d.header(ev.seq, ev.h.reason, ev.h.tools)
        else d.call(ev.seq, ev.c.name)
      }
      assert.deepEqual(d.losses(), losses)
    },
    { seed: 0x10a2, runs: 500 },
  )

  // 3. verdict.ts: total 4-state partition + 0.3.x omission compatibility
  forall(
    array(int(0, 10), 10, 10),
    (nums) => {
      const counters = {
        streams: nums[0]!,
        fused: nums[1]!,
        repaired: nums[2]!,
        unrepaired: nums[3]!,
        truncated: nums[4]!,
        errors: nums[5]!,
        refused: nums[6]!,
        withdrawn: nums[7]!,
      }
      const v = judgeRemedy(counters)
      assert.ok(['unmeasured', 'quiet', 'repaired', 'degraded'].includes(v.state))
      const line = formatRemedyVerdict(v, counters)
      assert.ok(!line.includes('resealed='))
      assert.ok(!line.includes('closed='))
    },
    { seed: 0x10a3, runs: 300 },
  )

  // 4. seams.ts: prepend monotonicity (prepends before plains)
  const regGen = array(
    {
      generate: (rng) => ({
        prepend: rng.bool(),
        load_index: rng.bool(0.2) ? null : rng.int(0, 50),
      }),
      *shrink() {},
    },
    12,
    0,
  )
  forall(
    regGen,
    (regs) => {
      const ordered = orderRegistrants(regs)
      assert.equal(ordered.length, regs.length)
      let seenPlain = false
      for (const r of ordered) {
        if (!r.prepend) seenPlain = true
        else assert.equal(seenPlain, false, 'prepend entry appeared after plain entry')
      }
      const inv = buildInventory(
        ordered.map((r, i) => ({
          name: `pkg-${i}`,
          version: '1.0.0',
          load_index: r.load_index,
          registrations: [{ seam: 'llm/stream', mode: 'on', prepend: r.prepend }],
        })),
      )
      assert.equal(inv.seams.length, ordered.length > 0 ? 1 : 0)
    },
    { seed: 0x10a4, runs: 300 },
  )
})
