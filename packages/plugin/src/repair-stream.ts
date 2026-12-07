/** `llm/stream` repair wrapper: P-0001..P-0003, P-0005, P-0027, P-0030, P-0033..P-0037, P-0053, P-0054. */

import {
  DEFAULT_MAX_CALLS,
  fragmentFit,
  repairToolCallArguments,
  type ToolCallInput,
} from 'dsh-remedy-core'
import { argumentsFromFailure, isFusionFailure, normalizeArguments } from './failure-text.js'
import type { RemedyMonitor } from './monitor.js'
import type {
  BlockEndChunk,
  FinishChunk,
  LlmFailure,
  OpenCall,
  PendingBlock,
  RepairEvent,
  RepairStreamOptions,
  StreamChunk,
  ToolDeclaration,
} from './stream-types.js'

export { RemedyMonitor } from './monitor.js'

export type {
  BlockEndChunk,
  BlockStartChunk,
  DeltaChunk,
  FinishChunk,
  FinishReason,
  LlmFailure,
  RepairEvent,
  RepairStreamOptions,
  StreamChunk,
  ToolCallDeltaChunk,
  ToolDeclaration,
  UsageChunk,
} from './stream-types.js'

export const UNATTRIBUTED_NAME = 'remedy_unattributed'

function ceilingOf(options: RepairStreamOptions): number {
  const value = options.maxCalls
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : DEFAULT_MAX_CALLS
}

function fitOf(call: ToolCallInput, tools: readonly ToolDeclaration[] | undefined) {
  if (!tools?.length) return 'unproven'
  const declaration = tools.find((tool) => tool.name === call.name)
  return declaration ? fragmentFit(call.arguments, declaration) : 'unproven'
}

function closeCall(index: number, call: ToolCallInput): BlockEndChunk {
  return {
    type: 'block-end',
    index,
    block: { type: 'tool-call', id: call.id, name: call.name, arguments: normalizeArguments(call.arguments) },
  }
}

function stopFinish(replayState: unknown): FinishChunk {
  return {
    type: 'finish',
    reason: { kind: 'stop' },
    ...(replayState === undefined ? {} : { replayState }),
  }
}

function nextSyntheticId(seenIds: Set<string>): string {
  let serial = 1
  while (seenIds.has(`call_remedy_${serial}`)) serial += 1
  const id = `call_remedy_${serial}`
  seenIds.add(id)
  return id
}

function joinParts(parts: readonly string[]): string {
  return parts.length === 0 ? '' : parts.length === 1 ? parts[0]! : parts.join('')
}

function isForeign(chunk: unknown): boolean {
  const c = chunk as {
    readonly type?: unknown
    readonly block?: { readonly type?: unknown; readonly arguments?: unknown; readonly id?: unknown; readonly name?: unknown } | null
    readonly reason?: { readonly kind?: unknown } | null
  } | null
  if (c === null || typeof c !== 'object' || typeof c.type !== 'string') return true
  if (c.type === 'block-end') {
    const b = c.block
    return b === null || typeof b !== 'object' || (b.type === 'tool-call' && (typeof b.arguments !== 'string' || typeof b.id !== 'string' || typeof b.name !== 'string'))
  }
  if (c.type === 'finish') return c.reason === null || typeof c.reason !== 'object' || typeof c.reason.kind !== 'string'
  return false
}

interface RescuePlan {
  readonly chunks: readonly StreamChunk[]
}

/** A proven fusion becomes N `block-end` chunks and an error finish becomes `{kind:'stop'}`; anything unproven passes through. */
export async function* repairStream(
  source: AsyncIterable<unknown>,
  monitor: RemedyMonitor,
  options: RepairStreamOptions = {},
): AsyncGenerator<StreamChunk> {
  monitor.enterStream()

  const ceiling = ceilingOf(options)
  const fallbackOwned = options.tools?.some((tool) => tool.name === UNATTRIBUTED_NAME) === true
  const open = new Map<number, OpenCall>()
  const seenIds = new Set<string>()
  const pending: PendingBlock[] = []
  let holding = false
  let pendingRepairCount = 0
  let synthesized = 0
  let highestIndex = -1
  let blockEndsSeen = 0
  let truncated = false
  let finished = false
  let failed = false
  let exhausted = false
  let blockRejected = false
  let withdrawing: 'rejected' | 'truncated' | null = null
  let nameConflict = false
  let refusedHere = false
  let passOnly = false

  const hold = (entry: PendingBlock): void => {
    holding = true
    pending.push(entry)
    if (entry.repaired !== null || entry.resealed !== undefined) {
      pendingRepairCount += 1
      if (blockRejected && withdrawing === null) withdrawing = 'rejected'
    }
  }

  const holdPlain = (chunk: StreamChunk): void => {
    holding = true
    pending.push({ original: chunk, synthesized: null, repaired: null, spent: 0 })
  }

  const withdrawPending = (reason: 'rejected' | 'truncated'): void => {
    if (pendingRepairCount > 0 && (withdrawing === null || reason === 'truncated')) withdrawing = reason
  }

  const planRescue = (failure: LlmFailure | undefined): RescuePlan | null => {
    if (nameConflict || blockRejected || fallbackOwned) return null
    if (!isFusionFailure(failure)) return null

    const candidates: Array<{ index: number; call: ToolCallInput }> = []
    if (open.size > 0) {
      const entries = [...open.entries()].sort((a, b) => a[0] - b[0])
      for (const [index, call] of entries) {
        candidates.push({ index, call: { id: call.id, name: call.name, arguments: joinParts(call.parts) } })
      }
    } else {
      if (blockEndsSeen > 0) return null
      const recovered = argumentsFromFailure(failure)
      if (!recovered) return null
      candidates.push({ index: -1, call: { id: '', name: recovered.name, arguments: recovered.text } })
    }

    const decisions: Array<{
      index: number
      calls: readonly ToolCallInput[]
      fused: boolean
      reseal: { tool: string; callId: string; key: string; closed: boolean } | null
    }> = []
    let planned = 0
    let proven: { name: string; id: string } | null = null
    for (const candidate of candidates) {
      let id = candidate.call.id
      if (id.trim() === '') id = nextSyntheticId(seenIds)
      const result = repairToolCallArguments(
        { id, name: candidate.call.name, arguments: candidate.call.arguments },
        { truncated, maxCalls: ceiling - synthesized - planned, existingIds: seenIds },
      )
      if (result.status === 'rejected') {
        refusedHere = true
        monitor.recordRejected(candidate.call.name, id, result.code, result.detail)
        if (proven !== null) {
          monitor.recordAbandoned(
            proven.name,
            proven.id,
            `candidate "${candidate.call.name}" at index ${String(candidate.index)} was rejected (${result.code}), so the proven split was abandoned`,
          )
        }
        return null
      }
      if (result.status === 'repaired') {
        if (result.code === 'split') planned += result.calls.length
        for (const call of result.calls) seenIds.add(call.id)
        if (proven === null) {
          const first = result.calls[0]
          if (first !== undefined) proven = { name: first.name, id: first.id }
        }
        decisions.push({
          index: candidate.index,
          calls: result.calls,
          fused: true,
          reseal:
            result.code === 'split'
              ? null
              : { tool: candidate.call.name, callId: id, key: result.key ?? '', closed: result.code === 'closed' },
        })
        continue
      }
      decisions.push({ index: candidate.index, calls: result.calls, fused: false, reseal: null })
    }

    if (proven === null) return null

    const chunks: StreamChunk[] = []
    const counts: Array<{ unattributed: number; unproven: number }> = []
    for (const decision of decisions) {
      let unattributed = 0
      let unproven = 0
      for (let offset = 0; offset < decision.calls.length; offset += 1) {
        const call = decision.calls[offset]!
        if (offset === 0 && decision.index !== -1) {
          chunks.push(closeCall(decision.index, call))
          continue
        }
        highestIndex += 1
        const index = highestIndex
        chunks.push({ type: 'block-start', index, blockType: 'tool-call' })
        if (offset > 0) {
          const fit = fitOf(call, options.tools)
          if (fit === 'foreign') {
            unattributed += 1
            chunks.push(closeCall(index, { ...call, name: UNATTRIBUTED_NAME }))
            continue
          }
          if (fit === 'unproven') unproven += 1
        }
        chunks.push(closeCall(index, call))
      }
      counts.push({ unattributed, unproven })
    }

    synthesized += planned
    for (let at = 0; at < decisions.length; at += 1) {
      const decision = decisions[at]!
      if (!decision.fused) continue
      const first = decision.calls[0]
      if (!first) continue
      if (decision.reseal !== null) {
        monitor.recordInPlace(decision.reseal.tool, decision.reseal.callId, decision.reseal.key, decision.reseal.closed)
        continue
      }
      monitor.recordRepaired(first.name, first.id, decision.calls.length, counts[at]!.unattributed, counts[at]!.unproven)
    }

    return { chunks }
  }

  function* flushPending(): Generator<StreamChunk> {
    if (pending.length === 0) return
    const blocks = pending.splice(0, pending.length)
    pendingRepairCount = 0
    for (const entry of blocks) {
      if (entry.resealed !== undefined) {
        if (withdrawing !== null) {
          if (withdrawing === 'rejected') {
            monitor.recordRejected(
              entry.resealed.tool,
              entry.resealed.callId,
              'rolled-back',
              'a later block in the same stream was rejected, so this reseal was withdrawn',
            )
          }
          yield entry.original
          continue
        }
        monitor.recordInPlace(entry.resealed.tool, entry.resealed.callId, entry.resealed.key, entry.resealed.closed === true)
        if (entry.synthesized !== null) yield* entry.synthesized
        continue
      }
      if (entry.repaired !== null && withdrawing !== null) {
        synthesized -= entry.spent
        if (withdrawing === 'rejected') {
          monitor.recordAbandoned(
            entry.repaired.tool,
            entry.repaired.callId,
            'a later block in the same stream was rejected, so this proven split was withdrawn',
          )
          monitor.recordRejected(
            entry.repaired.tool,
            entry.repaired.callId,
            'rolled-back',
            'a later block in the same stream was rejected, so this repair was withdrawn',
          )
        }
        yield entry.original
        continue
      }
      if (entry.repaired !== null) {
        monitor.recordRepaired(entry.repaired.tool, entry.repaired.callId, entry.repaired.fragments)
        if (entry.synthesized !== null) yield* entry.synthesized
        continue
      }
      if (entry.synthesized !== null) {
        yield* entry.synthesized
        continue
      }
      yield entry.original
    }
  }

  try {
    for await (const raw of source) {
      if (passOnly) {
        const seen = raw as StreamChunk
        if (seen?.type === 'finish') {
          finished = true
          if (seen.reason?.kind === 'error') monitor.recordError()
        }
        yield seen
        continue
      }
      if (isForeign(raw)) {
        yield* flushPending()
        passOnly = true
        open.clear()
        yield raw as StreamChunk
        continue
      }
      const chunk = raw as StreamChunk
      switch (chunk.type) {
        case 'block-start': {
          if (chunk.index > highestIndex) highestIndex = chunk.index
          if (chunk.blockType === 'tool-call') {
            open.set(chunk.index, { id: '', name: '', parts: [] })
          }
          if (holding) holdPlain(chunk)
          else yield chunk
          break
        }
        case 'tool-call-delta': {
          if (chunk.index > highestIndex) highestIndex = chunk.index
          let call = open.get(chunk.index)
          if (call === undefined) {
            call = { id: '', name: '', parts: [] }
            open.set(chunk.index, call)
          }
          let out: StreamChunk = chunk
          if (chunk.id !== '') {
            if (chunk.id !== call.id) {
              call.id = chunk.id
              seenIds.add(chunk.id)
            }
          } else {
            if (call.id === '') call.id = nextSyntheticId(seenIds)
            refusedHere = true
            monitor.recordRejected(call.name, call.id, 'empty-id-delta', `index ${chunk.index} carried no id`)
            out = { ...chunk, id: call.id }
          }
          if (typeof chunk.name === 'string' && chunk.name !== '') {
            if (call.name !== '' && call.name !== chunk.name) {
              nameConflict = true
              refusedHere = true
              monitor.recordRejected(
                call.name,
                call.id,
                'name-changed',
                `index ${chunk.index} carried "${call.name}" and then "${chunk.name}"`,
              )
            } else {
              call.name = chunk.name
            }
          }
          if (typeof chunk.argumentsDelta === 'string') {
            if (chunk.argumentsDelta !== '') call.parts.push(chunk.argumentsDelta)
          } else {
            monitor.recordError()
          }
          if (holding) holdPlain(out)
          else yield out
          break
        }
        case 'text-delta':
        case 'reasoning-delta': {
          if (chunk.index > highestIndex) highestIndex = chunk.index
          if (holding) holdPlain(chunk)
          else yield chunk
          break
        }
        case 'block-end': {
          if (chunk.index > highestIndex) highestIndex = chunk.index
          blockEndsSeen += 1
          if (chunk.block.type === 'tool-call') {
            open.delete(chunk.index)
            if (chunk.block.id !== '') seenIds.add(chunk.block.id)
            const result = repairToolCallArguments(chunk.block, {
              maxCalls: ceiling - synthesized,
              existingIds: seenIds,
            })
            if (result.status === 'repaired') {
              const chunks: StreamChunk[] = []
              for (let offset = 0; offset < result.calls.length; offset += 1) {
                const call = result.calls[offset]!
                seenIds.add(call.id)
                if (offset === 0) {
                  chunks.push(closeCall(chunk.index, call))
                  continue
                }
                highestIndex += 1
                const index = highestIndex
                chunks.push({ type: 'block-start', index, blockType: 'tool-call' })
                chunks.push(closeCall(index, call))
              }
              if (result.code !== 'split') {
                hold({
                  original: chunk,
                  synthesized: chunks,
                  repaired: null,
                  resealed: { tool: chunk.block.name, callId: chunk.block.id, key: result.key ?? '', closed: result.code === 'closed' },
                  spent: 0,
                })
                break
              }
              synthesized += result.calls.length
              hold({
                original: chunk,
                synthesized: chunks,
                repaired: { tool: chunk.block.name, callId: chunk.block.id, fragments: result.fragments },
                spent: result.calls.length,
              })
            } else if (result.status === 'rejected') {
              refusedHere = true
              monitor.recordRejected(chunk.block.name, chunk.block.id, result.code, result.detail)
              if (result.code === 'missing-id' || result.code === 'missing-name') {
                if (chunk.block.name.trim() === '' && fallbackOwned) {
                  holdPlain(chunk)
                  break
                }
                const id = chunk.block.id.trim() === '' ? nextSyntheticId(seenIds) : chunk.block.id
                const name = chunk.block.name.trim() === '' ? UNATTRIBUTED_NAME : chunk.block.name
                hold({ original: chunk, synthesized: [closeCall(chunk.index, { id, name, arguments: chunk.block.arguments })], repaired: null, spent: 0 })
                break
              }
              blockRejected = true
              withdrawPending('rejected')
              holdPlain(chunk)
            } else if (chunk.block.arguments.trim() === '') {
              hold({ original: chunk, synthesized: [closeCall(chunk.index, chunk.block)], repaired: null, spent: 0 })
            } else {
              holdPlain(chunk)
            }
          } else {
            open.delete(chunk.index)
            holdPlain(chunk)
          }
          break
        }
        case 'usage': {
          if (holding) holdPlain(chunk)
          else yield chunk
          break
        }
        case 'finish': {
          finished = true
          if (chunk.reason.kind === 'max-tokens') {
            truncated = true
            monitor.recordTruncated()
            withdrawPending('truncated')
          } else if (chunk.reason.kind !== 'stop') {
            withdrawPending('rejected')
          }
          yield* flushPending()
          if (chunk.reason.kind === 'error') {
            const plan = blockEndsSeen > 0 ? null : planRescue(chunk.reason.failure)
            if (plan !== null) {
              for (const repaired of plan.chunks) yield repaired
              yield stopFinish(chunk.replayState)
              return
            }
            if (!(refusedHere && isFusionFailure(chunk.reason.failure))) monitor.recordError()
          }
          yield chunk
          return
        }
        default: {
          if (holding) holdPlain(chunk)
          else yield chunk
        }
      }
    }
    exhausted = true
    yield* flushPending()
  } catch (error) {
    failed = true
    if (finished) {
      monitor.recordError()
      throw error
    }
    const failure: LlmFailure = {
      code: (error as { code?: string } | null)?.code,
      message: error instanceof Error ? error.message : String(error),
    }
    const plan = blockEndsSeen > 0 ? null : planRescue(failure)
    if (plan === null) {
      if (!(refusedHere && isFusionFailure(failure))) monitor.recordError()
      withdrawPending('rejected')
      yield* flushPending()
      throw error
    }
    for (const repaired of plan.chunks) yield repaired
    yield stopFinish(undefined)
  } finally {
    if (!finished && !failed && !exhausted && (open.size > 0 || pending.length > 0)) {
      monitor.recordRejected(
        '<abandoned>',
        '',
        'consumer-abort',
        `${open.size} open call(s) and ${pending.length} held chunk(s) were never emitted because the consumer stopped early`,
      )
    }
    monitor.recordStreamEnd()
  }
}
