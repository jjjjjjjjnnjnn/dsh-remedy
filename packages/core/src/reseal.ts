/**
 * Tool-call argument resealing (P-0005): one unquoted blob as a member value.
 * Only one segment, quoted so the whole text parses as one plain object, is
 * touched; ambiguity is refused. Safety properties (each has a negative control)
 * and the measurement are in `docs/patches/P-0005-bare-value-reseal.md`.
 */

const MAX_BYTES = 65536
const MAX_HEADS = 8
const MAX_COMMAS = 256
/** A bare value shorter than this is a token, not a blob: never reseal it. */
const MIN_RAW_LENGTH = 2

export type ResealRejectionCode = 'ambiguous-bare-value' | 'bare-value-unproven'

export interface ResealAccepted {
  readonly status: 'resealed'
  /** The member key whose value was bare. */
  readonly key: string
  /** The raw bytes the model wrote, unmodified. */
  readonly value: string
  /** The whole argument text, resealed and proven to parse. */
  readonly text: string
}

export interface ResealRefused {
  readonly status: 'refused'
  readonly code: ResealRejectionCode
  readonly detail: string
}

export type ResealResult = ResealAccepted | ResealRefused

interface Candidate {
  readonly key: string
  readonly raw: string
  readonly text: string
}

const MEMBER_HEAD = /"([^"\\]{1,120})"[ \t]*:[ \t]*/g
const COMMA = /,[ \t]/g

function refused(code: ResealRejectionCode, detail: string): ResealRefused {
  return { status: 'refused', code, detail }
}

/** Check if slice `[start, end)` could be a bare multi-line blob without allocating it. */
function couldBeBareBlobRange(text: string, start: number, end: number): boolean {
  if (end - start < MIN_RAW_LENGTH) return false
  const nl = text.indexOf('\n', start)
  if (nl === -1 || nl >= end) return false
  let i = start
  while (i < end) {
    const c = text.charCodeAt(i)
    if (c === 32 || c === 9 || c === 10 || c === 13 || ((c === 11 || c === 12 || c > 127) && text[i]!.trim() === '')) {
      i += 1
      continue
    }
    break
  }
  if (i >= end) return false
  const first = text.charCodeAt(i)
  // '"' (34), '{' (123), '[' (91), ']' (93), '}' (125), ',' (44), '-' (45), '0'..'9' (48..57)
  if (
    first === 34 ||
    first === 123 ||
    first === 91 ||
    first === 93 ||
    first === 125 ||
    first === 44 ||
    first === 45 ||
    (first >= 48 && first <= 57)
  ) {
    return false
  }
  if (first === 116 /* t */ && text.startsWith('true', i)) return false
  if (first === 102 /* f */ && text.startsWith('false', i)) return false
  if (first === 110 /* n */ && text.startsWith('null', i)) return false
  return true
}

/** Compute whether each head's opening quote sits at JSON depth 1 outside strings. */
function markDepthOneHeads(text: string, headStarts: readonly number[]): boolean[] {
  const result = new Array<boolean>(headStarts.length).fill(false)
  if (headStarts.length === 0) return result
  const limit = headStarts[headStarts.length - 1]!
  let headIdx = 0
  let depth = 0
  let inString = false
  let escaped = false

  for (let i = 0; i <= limit; i += 1) {
    while (headIdx < headStarts.length && headStarts[headIdx] === i) {
      result[headIdx] = !inString && depth === 1
      headIdx += 1
    }
    if (i === limit) break
    const code = text.charCodeAt(i)
    if (inString) {
      if (escaped) escaped = false
      else if (code === 92 /* \ */) escaped = true
      else if (code === 34 /* " */) inString = false
    } else if (code === 34 /* " */) {
      inString = true
    } else if (code === 123 /* { */ || code === 91 /* [ */) {
      depth += 1
    } else if (code === 125 /* } */ || code === 93 /* ] */) {
      depth -= 1
      if (depth < 0) break
    }
  }
  return result
}

/**
 * Reseal one bare value.
 *
 * @param text - the argument text that already failed to parse.
 * @param options - `truncated` when the stream ended on the token ceiling.
 */
export function resealToolCallArguments(text: string, options: { readonly truncated?: boolean } = {}): ResealResult {
  if (options.truncated === true) {
    return refused('bare-value-unproven', 'finish reason is length: a cut text is not a bare value')
  }
  if (text.length > MAX_BYTES) {
    return refused('bare-value-unproven', `the argument text is ${text.length} bytes, above the ${MAX_BYTES} byte reseal window`)
  }
  if (!text.includes('\n')) {
    return refused('bare-value-unproven', 'no bare multi-line value was found in the argument text')
  }

  const keys: string[] = []
  const headStarts: number[] = []
  const valueStarts: number[] = []
  MEMBER_HEAD.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = MEMBER_HEAD.exec(text)) !== null) {
    if (keys.length >= MAX_HEADS) {
      // Count remaining matches only enough to report accurately or fail cleanly
      let totalHeads = keys.length + 1
      while (MEMBER_HEAD.exec(text) !== null) totalHeads += 1
      return refused('ambiguous-bare-value', `${totalHeads} member heads is beyond the ${MAX_HEADS} head search window`)
    }
    keys.push(m[1]!)
    headStarts.push(m.index)
    valueStarts.push(m.index + m[0].length)
  }

  const commas: number[] = []
  COMMA.lastIndex = 0
  while ((m = COMMA.exec(text)) !== null) {
    if (commas.length >= MAX_COMMAS) {
      let totalCommas = commas.length + 1
      while (COMMA.exec(text) !== null) totalCommas += 1
      return refused('ambiguous-bare-value', `${totalCommas} commas is beyond the ${MAX_COMMAS} comma search window`)
    }
    commas.push(m.index)
  }

  const isDepthOne = markDepthOneHeads(text, headStarts)
  const candidates: Candidate[] = []
  let sawBlobShape = false

  for (let h = 0; h < keys.length; h += 1) {
    if (!isDepthOne[h]) continue
    const key = keys[h]!
    const valueStart = valueStarts[h]!
    for (let c = 0; c < commas.length; c += 1) {
      const commaAt = commas[c]!
      if (commaAt <= valueStart) continue
      if (!couldBeBareBlobRange(text, valueStart, commaAt)) continue
      sawBlobShape = true
      const raw = text.slice(valueStart, commaAt)
      const rebuilt = `${text.slice(0, valueStart)}${JSON.stringify(raw)}${text.slice(commaAt)}`
      let parsed: unknown
      try {
        parsed = JSON.parse(rebuilt)
      } catch {
        continue
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) continue
      if (!Object.hasOwn(parsed, key)) continue
      const value = Object.getOwnPropertyDescriptor(parsed, key)?.value
      if (typeof value !== 'string' || value !== raw) continue
      candidates.push({ key, raw, text: rebuilt })
    }
  }

  if (candidates.length === 0) {
    return refused(
      'bare-value-unproven',
      sawBlobShape
        ? 'a bare multi-line value was seen, but quoting it does not yield one plain object'
        : 'no bare multi-line value was found in the argument text',
    )
  }
  if (candidates.length > 1) {
    return refused(
      'ambiguous-bare-value',
      `${candidates.length} different segments each reseal into a valid object (keys: ${[...new Set(candidates.map((one) => one.key))].join(', ')})`,
    )
  }

  const only = candidates[0]!
  return { status: 'resealed', key: only.key, value: only.raw, text: only.text }
}
