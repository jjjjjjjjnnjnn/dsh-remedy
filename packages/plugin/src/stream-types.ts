/** `llm/stream` chunk, event and option shapes (erased at compile time). */

import type { RemedyCounters } from 'dsh-remedy-core'

export interface LlmFailure {
  readonly code?: string
  readonly message?: string
}

export type FinishReason =
  | { readonly kind: 'stop' }
  | { readonly kind: 'max-tokens' }
  | { readonly kind: 'error'; readonly failure: LlmFailure }
  | { readonly kind: 'aborted'; readonly failure?: LlmFailure }

export interface BlockStartChunk {
  readonly type: 'block-start'
  readonly index: number
  readonly blockType: 'text' | 'reasoning' | 'tool-call'
}

export interface DeltaChunk {
  readonly type: 'text-delta' | 'reasoning-delta'
  readonly index: number
  readonly text: string
}

export interface ToolCallDeltaChunk {
  readonly type: 'tool-call-delta'
  readonly index: number
  readonly id: string
  readonly name?: string
  readonly argumentsDelta: string
}

export interface BlockEndChunk {
  readonly type: 'block-end'
  readonly index: number
  readonly block:
    | { readonly type: 'tool-call'; readonly id: string; readonly name: string; readonly arguments: string }
    | { readonly type: 'text'; readonly text: string }
    | { readonly type: 'reasoning'; readonly text: string }
}

export interface UsageChunk {
  readonly type: 'usage'
  readonly usage: unknown
}

export interface FinishChunk {
  readonly type: 'finish'
  readonly reason: FinishReason
  readonly replayState?: unknown
}

export type StreamChunk =
  | BlockStartChunk
  | DeltaChunk
  | ToolCallDeltaChunk
  | BlockEndChunk
  | UsageChunk
  | FinishChunk

export type RepairEvent =
  | {
      readonly kind: 'repaired'
      readonly tool: string
      readonly callId: string
      readonly fragments: number
      readonly unattributed?: number
      readonly unproven?: number
    }
  | {
      readonly kind: 'resealed'
      readonly tool: string
      readonly callId: string
      readonly key: string
    }
  | {
      readonly kind: 'closed'
      readonly tool: string
      readonly callId: string
      readonly key: string
    }
  | {
      readonly kind: 'rejected'
      readonly tool: string
      readonly callId: string
      readonly code: string
      readonly detail: string
    }
  | { readonly kind: 'retry'; readonly detail: string }
  | { readonly kind: 'diagnosis'; readonly code: string; readonly detail: string }
  | { readonly kind: 'stream'; readonly counters: RemedyCounters }

export interface RepairStreamOptions {
  readonly maxCalls?: number
  readonly tools?: readonly ToolDeclaration[]
}

export interface ToolDeclaration {
  readonly name: string
  readonly parameters?: {
    readonly required?: readonly string[]
    readonly [key: string]: unknown
  }
}

export interface OpenCall {
  id: string
  name: string
  parts: string[]
}

export interface PendingBlock {
  readonly original: StreamChunk
  readonly synthesized: readonly StreamChunk[] | null
  readonly repaired: { readonly tool: string; readonly callId: string; readonly fragments: number } | null
  readonly resealed?: {
    readonly tool: string
    readonly callId: string
    readonly key: string
    readonly closed?: boolean
  }
  readonly spent: number
}
