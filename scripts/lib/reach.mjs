export function versionRank(version) {
  const p = String(version).split('-')[0].split('.').map((x) => Number(x) || 0)
  return (p[0] || 0) * 1e6 + (p[1] || 0) * 1e3 + (p[2] || 0)
}

export function latestShare(versions, published = null, windowEnd = null, publishedAt = {}) {
  const counts = versions ?? {}
  const names = Object.keys(counts)
  if (names.length === 0) return null
  const total = names.reduce((sum, n) => sum + (Number(counts[n]) || 0), 0)
  if (total === 0) return null

  const fromRegistry = Array.isArray(published) && published.length > 0
  const newest = (fromRegistry ? published : names).slice().sort((a, b) => versionRank(b) - versionRank(a)).slice(0, 2)
  const missing = newest
    .filter((v) => !Object.prototype.hasOwnProperty.call(counts, v))
    .map((version) => {
      const stamp = typeof publishedAt[version] === 'string' ? publishedAt[version].slice(0, 10) : ''
      return { version, reason: typeof windowEnd === 'string' && stamp > windowEnd ? 'published_after_window_end' : 'no_row_in_window' }
    })
  const top = newest.reduce((sum, n) => sum + (Number(counts[n]) || 0), 0)
  return { share: top / total, top, total, newest, newestSource: fromRegistry ? 'registry' : 'downloads', missing, comparable: fromRegistry && missing.length === 0 }
}
