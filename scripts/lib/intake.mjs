export function okSource(id, counts, detail = {}) {
  return { id, ok: true, counts, detail, unreadable_reason: null }
}

export function unreadableSource(id, reason, detail = {}) {
  return { id, ok: false, counts: null, detail, unreadable_reason: String(reason) }
}

export function summarize(sources) {
  const answered = sources.filter((s) => s.ok).length
  const unreadable = sources.filter((s) => !s.ok).map((s) => s.id)
  return {
    sources, answered, unreadable, complete: unreadable.length === 0,
    note: unreadable.length === 0 ? 'every registered source answered' : `${unreadable.length} source(s) could not be read: ${unreadable.join(', ')}; their counts are null, not zero`,
  }
}

export function candidatesFromDiscussions(nodes) {
  return (nodes ?? [])
    .filter((n) => typeof n?.number === 'number' && typeof n?.url === 'string')
    .map((n) => ({ number: n.number, title: String(n.title ?? ''), url: n.url, updatedAt: String(n.updatedAt ?? '') }))
}

export function knownNumbers(leadsText) {
  const numbers = new Set()
  for (const m of String(leadsText).matchAll(/discussions\/(\d+)/g)) numbers.add(Number(m[1]))
  return numbers
}
