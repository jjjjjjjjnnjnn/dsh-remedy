/**
 * P-0037 — restore one dropped closing delimiter, only when it is the only way to
 * parse. Rule and negative controls: `docs/patches/P-0037-missing-closer.md`.
 *
 * End-of-text is never a site (a cut tail looks the same as a missing final
 * closer), and exactly one interior (site, delimiter) pair may parse. The result
 * is the original text plus one character, never a re-serialisation.
 */

const MAX_BYTES = 32768
const MAX_SITES = 1024

export type CloserRejectionCode = 'closer-ambiguous' | 'closer-unproven'

export interface CloserAccepted {
  readonly status: 'closed'
  readonly at: number
  readonly delimiter: ']' | '}'
  readonly text: string
}

export interface CloserRefused {
  readonly status: 'refused'
  readonly code: CloserRejectionCode
  readonly detail: string
}

export type CloserResult = CloserAccepted | CloserRefused

const no = (code: CloserRejectionCode, detail: string): CloserRefused => ({ status: 'refused', code, detail })

function plain(text: string): boolean {
  try {
    const value: unknown = JSON.parse(text)
    return value !== null && typeof value === 'object' && !Array.isArray(value)
  } catch {
    return false
  }
}

const isWs = (code: number, text: string, i: number): boolean =>
  code === 32 || code === 10 || code === 13 || code === 9 || ((code === 11 || code === 12 || code > 127) && text[i]!.trim() === '')

/** Restore one dropped closer, or refuse. */
export function closeMissingDelimiter(text: string, options: { readonly truncated?: boolean } = {}): CloserResult {
  if (options.truncated === true) return no('closer-unproven', 'a cut text is not a missing closer')
  const len = text.length
  if (len > MAX_BYTES) return no('closer-unproven', `${len} bytes is beyond the ${MAX_BYTES} window`)

  let inString = false
  let escaped = false
  let sites = 0
  let opens = 0
  let closes = 0
  let minDepth = 0
  let firstChar = -1
  let closedTop = false
  let sawContentAfterClose = false

  // Token stream for bracket simulation: positive = charCode (123/91/125/93), parallel siteOffset for closers.
  // Bounded to MAX_SITES * 2 + 4 since opens === closes + 1 is required for any valid insertion.
  const tokCode: number[] = []
  const tokPos: number[] = []

  for (let i = 0; i < len; i += 1) {
    const code = text.charCodeAt(i)
    if (inString) {
      if (escaped) escaped = false
      else if (code === 92 /* \ */) escaped = true
      else if (code === 34 /* " */) inString = false
      continue
    }

    if (firstChar === -1) {
      if (isWs(code, text, i)) continue
      firstChar = code
    } else if (closedTop && !sawContentAfterClose && !isWs(code, text, i)) {
      sawContentAfterClose = true
    }

    if (code === 34 /* " */) {
      inString = true
      continue
    }

    if (code === 123 /* { */ || code === 91 /* [ */) {
      opens += 1
      if (tokCode.length <= MAX_SITES * 2 + 4) {
        tokCode.push(code)
        tokPos.push(i)
      }
      continue
    }

    if (code === 125 /* } */ || code === 93 /* ] */) {
      sites += 1
      if (sites > MAX_SITES) {
        if (!inString && opens === closes + 1 && !sawContentAfterClose && firstChar === 123 && plain(text)) {
          return no('closer-unproven', 'the text already parses')
        }
        return no('closer-unproven', `${sites} sites exceeds the ${MAX_SITES} window`)
      }
      closes += 1
      const d = opens - closes
      if (d < minDepth) minDepth = d
      if (d === 0) closedTop = true
      if (tokCode.length <= MAX_SITES * 2 + 4) {
        tokCode.push(code)
        tokPos.push(i)
      }
    }
  }

  if (!inString && firstChar === 123 && !sawContentAfterClose && minDepth >= 0 && opens === closes) {
    if (plain(text)) return no('closer-unproven', 'the text already parses')
  }
  if (inString) return no('closer-unproven', 'the text ends inside a string')
  if (firstChar !== 123 || sawContentAfterClose || minDepth < 0 || opens !== closes + 1 || sites === 0) {
    return no('closer-unproven', `none of ${sites} sites yields one plain object`)
  }

  // Exact structural simulation: test only interior closer sites where inserting the
  // top-of-stack matching delimiter balances the entire bracket sequence.
  const found: Array<{ at: number; delimiter: ']' | '}'; text: string }> = []
  const stack: number[] = []
  const sim: number[] = []
  const nTok = tokCode.length

  for (let t = 0; t < nTok; t += 1) {
    const code = tokCode[t]!
    if (code === 123 || code === 91) {
      stack.push(code)
      continue
    }

    // `code` is `}` (125) or `]` (93); stack is non-empty because minDepth >= 0 and opens === closes + 1.
    const sLen = stack.length
    if (sLen >= 2) {
      const top = stack[sLen - 1]!
      const second = stack[sLen - 2]!
      const expectedAfterInsert = second === 123 ? 125 : 93
      if (code === expectedAfterInsert) {
        // Simulate remaining tokens t + 1 .. nTok - 1 with top two popped.
        sim.length = sLen - 2
        for (let k = 0; k < sLen - 2; k += 1) sim[k] = stack[k]!
        let valid = true
        for (let u = t + 1; u < nTok; u += 1) {
          const uc = tokCode[u]!
          if (uc === 123 || uc === 91) {
            sim.push(uc)
          } else {
            const popped = sim.pop()
            if (popped === undefined || (uc === 125 ? popped !== 123 : popped !== 91)) {
              valid = false
              break
            }
          }
        }
        if (valid && sim.length === 0) {
          const delimiter: ']' | '}' = top === 123 ? '}' : ']'
          const at = tokPos[t]!
          const rebuilt = `${text.slice(0, at)}${delimiter}${text.slice(at)}`
          if (plain(rebuilt)) found.push({ at, delimiter, text: rebuilt })
        }
      }
    }

    // Advance unedited prefix stack; stop if text already has a mismatch before any later site.
    const popped = stack.pop()
    if (popped === undefined || (code === 125 ? popped !== 123 : popped !== 91)) {
      break
    }
  }

  if (found.length === 0) return no('closer-unproven', `none of ${sites} sites yields one plain object`)
  if (found.length > 1) {
    return no('closer-ambiguous', `${found.length} sites parse (${found.map((one) => `${one.delimiter}@${one.at}`).join(', ')})`)
  }
  const only = found[0]
  if (only === undefined) return no('closer-unproven', 'no candidate survived the proof')
  if (`${only.text.slice(0, only.at)}${only.text.slice(only.at + 1)}` !== text) return no('closer-unproven', 'not the original plus one')
  return { status: 'closed', at: only.at, delimiter: only.delimiter, text: only.text }
}
