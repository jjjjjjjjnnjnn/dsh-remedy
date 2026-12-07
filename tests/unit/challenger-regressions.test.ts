import assert from 'node:assert/strict'
import { test } from 'node:test'
import { repairToolCallArguments } from 'dsh-remedy-core'
import { RemedyMonitor, repairStream, type StreamChunk } from 'dsh-remedy'

test('R88 regression (toolcall-repair.ts isBlank): non-ASCII whitespace id/name/arguments match .trim() === ""', () => {
  for (const ws of ['\u00A0', '\uFEFF', '\u2003', '\u3000']) {
    const missingId = repairToolCallArguments({ id: ws, name: 'read', arguments: '{"a":1}{"b":2}' })
    assert.equal(missingId.status, 'rejected', `non-ASCII whitespace id ${JSON.stringify(ws)} must be rejected`)
    if (missingId.status === 'rejected') assert.equal(missingId.code, 'missing-id')

    const missingName = repairToolCallArguments({ id: 'c1', name: ws, arguments: '{"a":1}{"b":2}' })
    assert.equal(missingName.status, 'rejected', `non-ASCII whitespace name ${JSON.stringify(ws)} must be rejected`)
    if (missingName.status === 'rejected') assert.equal(missingName.code, 'missing-name')

    const emptyArgs = repairToolCallArguments({ id: 'c1', name: 'read', arguments: ws })
    assert.equal(emptyArgs.status, 'unchanged', `non-ASCII whitespace arguments ${JSON.stringify(ws)} must be unchanged`)
    if (emptyArgs.status === 'unchanged') assert.equal(emptyArgs.code, 'empty-arguments')
  }
})

test('I-04 regression (repair-stream.ts catch): mid-stream throw after held repair/reseal withdraws pending instead of committing', async () => {
  const cases = [
    { label: 'split', args: '{"a":1}{"b":2}' },
    { label: 'reseal', args: '{"code": \nconst x = 1;\n, "d": 1}' },
    { label: 'closer', args: '{"root":"c1","components":[{"id":"c1","items":[{"id":"a"}]}}' },
  ] as const

  for (const tc of cases) {
    const monitor = new RemedyMonitor()
    const out: StreamChunk[] = []
    async function* src(): AsyncGenerator<unknown> {
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c0', name: 'edit', arguments: tc.args } }
      yield { type: 'block-start', index: 1, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 1, id: 'c1', name: 'edit', argumentsDelta: '{"path":' }
      throw new Error(`mid-stream drop (${tc.label})`)
    }

    await assert.rejects(async () => {
      for await (const chunk of repairStream(src(), monitor)) out.push(chunk)
    }, /mid-stream drop/)

    const counters = monitor.counters()
    assert.equal(counters.errors, 1, `${tc.label}: error must be recorded`)
    assert.equal(counters.repaired, 0, `${tc.label}: split repair must be withdrawn on throw`)
    assert.equal(counters.resealed ?? 0, 0, `${tc.label}: reseal must be withdrawn on throw`)
    assert.equal(counters.closed ?? 0, 0, `${tc.label}: closer restore must be withdrawn on throw`)
    assert.equal(counters.withdrawn, 1, `${tc.label}: withdrawal must be recorded`)
    assert.equal(
      monitor.events().some((e) => e.kind === 'repaired'),
      false,
      `${tc.label}: no repaired event may be emitted when the stream throws`,
    )
    const ends = out.filter((c): c is Extract<StreamChunk, { type: 'block-end' }> => c.type === 'block-end')
    assert.equal(ends.length, 1, `${tc.label}: only original block-end must flush`)
    if (ends[0]?.block.type === 'tool-call') {
      assert.equal(ends[0].block.arguments, tc.args, `${tc.label}: original arguments must pass through`)
    }
  }
})
