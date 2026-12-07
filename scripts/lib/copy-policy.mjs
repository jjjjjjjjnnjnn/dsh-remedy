export function proseText(text) {
  return text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ').replace(/https?:\/\/\S+/g, ' ')
}

export function proseNumbers(text) {
  return [...new Set(proseText(text).match(/\d+/g) ?? [])]
}

export const RESERVED_DIGITS = ['117']

export function allowedNumbers(facts) {
  return new Set([...(facts.match(/\d+/g) ?? []), ...Array.from({ length: 11 }, (_, i) => String(i)), ...RESERVED_DIGITS])
}

export function unknownNumbers(text, facts) {
  const allowed = allowedNumbers(facts)
  return proseNumbers(text).filter((n) => !allowed.has(n))
}

const PLACEHOLDER = /\b(TODO|TBD|FIXME|YOUR_[A-Z_]+|lorem ipsum)\b/i
export function hasPlaceholder(text) { return PLACEHOLDER.test(text) }

export const WRITERS = { inSession: 'in-session', priorChannel: 'agy-gemini-3.8-flash-high' }
export const LIVE_WRITERS = { ...WRITERS }
