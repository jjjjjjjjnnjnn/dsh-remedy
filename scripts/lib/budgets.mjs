/**
 * P-0012 / P-0031 — byte budgets by load path.
 *
 * approved_by: R88-optimization (2026-12-07).
 * Measured after M2/M3 optimization:
 *   plugin: residency 32 020 / 35 000, cli 40 389 / 41 500, total 72 409 / 76 000
 *   core:   71 342 / 76 000, registry.js 26 886 / 30 000
 */

export const RESIDENCY_FILES = [
  'index.js',
  'failure-listener.js',
  'repair-stream.js',
  'monitor.js',
  'failure-text.js',
  'stream-types.js',
  'session-log.js',
]

export const CLI_FILES = [
  'cli.js',
  'cli-args.js',
  'scan-command.js',
  'session-scan.js',
  'explain-command.js',
  'seams-command.js',
]

export const RESIDENCY_CAP = 35000
export const CLI_CAP = 41500
export const TOTAL_CAP = 76000

export const CORE_CAP = 76000
export const CORE_FILE_CAPS = [['registry.js', 30000]]

export const FILE_CAPS = [
  ['repair-stream.js', 23000],
  ['session-scan.js', 14000],
  ['cli.js', 10000],
]

export const UNCHECKED_LIMIT = 10000
