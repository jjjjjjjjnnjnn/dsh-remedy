/** P-0050 (#12348): a tool this session called before the header that stopped declaring it (doc: patches/P-0050). */

/** One `request/header` event as this rule needs it. */
export interface HeaderTools {
  readonly seq: number
  readonly reason: string
  readonly tools: readonly string[]
}

/** One tool the session had used and the current header no longer declares. */
export interface ToolLoss {
  readonly tool: string
  readonly atSeq: number
  readonly reason: string
  readonly callsBefore: number
}

/** `series` adds and drops nothing here (91 headers, 0) and an unknown reason is not evidence. */
const reDescribes = (reason: string): boolean => reason === 'resume' || reason === 'change'

function countBefore(entry: { seqs: number[]; sorted: boolean }, seq: number): number {
  const arr = entry.seqs
  const len = arr.length
  if (len === 0) return 0
  if (!entry.sorted) {
    arr.sort((a, b) => a - b)
    entry.sorted = true
  }
  if (arr[len - 1]! < seq) return len
  if (arr[0]! >= seq) return 0
  let lo = 0
  let hi = len
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (arr[mid]! < seq) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** The rule, folded event by event (what `scan` streams); `lostTools` below replays a whole log. */
export function capabilityDrift(): {
  header: (seq: number, reason: string, tools: readonly string[]) => void
  call: (seq: number, name: string) => void
  losses: () => ToolLoss[]
} {
  const declared = new Set<string>()
  const booked = new Set<string>()
  const callSeqs = new Map<string, { seqs: number[]; sorted: boolean }>()
  const out: ToolLoss[] = []
  return {
    header(seq, reason, tools) {
      const carried = new Set(tools)
      if (reDescribes(reason)) {
        for (const tool of declared) {
          if (carried.has(tool) || booked.has(tool)) continue
          const entry = callSeqs.get(tool)
          if (entry === undefined) continue
          const before = countBefore(entry, seq)
          if (before === 0) continue
          booked.add(tool)
          out.push({ tool, atSeq: seq, reason, callsBefore: before })
        }
      }
      for (const tool of carried) declared.add(tool)
    },
    call(seq, name) {
      const entry = callSeqs.get(name)
      if (entry === undefined) {
        callSeqs.set(name, { seqs: [seq], sorted: true })
      } else {
        if (entry.sorted && seq < entry.seqs[entry.seqs.length - 1]!) entry.sorted = false
        entry.seqs.push(seq)
      }
    },
    losses() {
      return out
    },
  }
}

function isSortedBySeq(items: readonly { readonly seq: number }[]): boolean {
  for (let i = 1; i < items.length; i += 1) {
    if (items[i]!.seq < items[i - 1]!.seq) return false
  }
  return true
}

/** One loss per `(session, tool)`, booked at the first header that stopped declaring it. */
export function lostTools(
  headers: readonly HeaderTools[],
  calls: readonly { readonly seq: number; readonly name: string }[],
): ToolLoss[] {
  const drift = capabilityDrift()
  if (isSortedBySeq(headers) && isSortedBySeq(calls)) {
    let hi = 0
    let ci = 0
    const hLen = headers.length
    const cLen = calls.length
    while (hi < hLen && ci < cLen) {
      const h = headers[hi]!
      const c = calls[ci]!
      if (h.seq <= c.seq) {
        drift.header(h.seq, h.reason, h.tools)
        hi += 1
      } else {
        drift.call(c.seq, c.name)
        ci += 1
      }
    }
    while (hi < hLen) {
      const h = headers[hi]!
      drift.header(h.seq, h.reason, h.tools)
      hi += 1
    }
    while (ci < cLen) {
      const c = calls[ci]!
      drift.call(c.seq, c.name)
      ci += 1
    }
    return drift.losses()
  }

  const bySeq = [
    ...headers.map((header) => ({ kind: 'header' as const, header })),
    ...calls.map((call) => ({ kind: 'call' as const, call })),
  ].sort((a, b) => (a.kind === 'header' ? a.header.seq : a.call.seq) - (b.kind === 'header' ? b.header.seq : b.call.seq))
  for (const item of bySeq) {
    if (item.kind === 'header') drift.header(item.header.seq, item.header.reason, item.header.tools)
    else drift.call(item.call.seq, item.call.name)
  }
  return drift.losses()
}
