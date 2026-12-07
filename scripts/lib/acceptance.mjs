export function acceptanceProblem(output, fixtureCount) {
  const text = String(output ?? '')
  const counted = /OK\s+(\d+)\s+fixture\(s\)/.exec(text)
  if (counted === null) return 'verify did not print "OK <n> fixture(s)"'
  const printed = Number(counted[1])
  if (!Number.isInteger(printed) || printed < 1) return `verify printed a count of ${counted[1]}, which is not a fixture count`
  if (printed !== fixtureCount) return `verify reported ${printed} fixture(s) while the repository ships ${fixtureCount}: the tarball and the canonical fixtures disagree`
  const lines = text.split(/\r?\n/).filter((line) => /^(PASS|FAIL)\s/.test(line))
  const failed = lines.filter((line) => line.startsWith('FAIL'))
  if (failed.length > 0) return `${failed.length} fixture line(s) failed: ${failed[0].slice(0, 80)}`
  if (lines.length !== printed) return `verify printed ${printed} in total but ${lines.length} per-fixture line(s)`
  return null
}

export function acceptanceExpectation(fixtureCount) {
  return `OK ${fixtureCount} fixture(s)`
}
