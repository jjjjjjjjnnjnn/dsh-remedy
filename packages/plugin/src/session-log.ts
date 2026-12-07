/** DSH v4 session log reader: single/multi-frame zstd or plain JSONL. */

import { zstdDecompressSync } from 'node:zlib'

interface ZstdInfoResult {
  readonly buffer: Buffer
  readonly engine: { readonly bytesWritten: number }
}

const zstdInfo = zstdDecompressSync as unknown as (buf: Buffer, opts: { info: true }) => ZstdInfoResult

function hasMagicAt(buffer: Buffer, offset: number): boolean {
  return (
    offset + 4 <= buffer.length &&
    buffer[offset] === 0x28 &&
    buffer[offset + 1] === 0xb5 &&
    buffer[offset + 2] === 0x2f &&
    buffer[offset + 3] === 0xfd
  )
}

/** Decompress a concatenated-frame zstd log, or pass plain JSONL through. */
export function decompressSessionLog(buffer: Buffer): string {
  if (buffer.length === 0) return ''
  if (buffer[0] === 0x7b) return buffer.toString('utf8')
  if (!hasMagicAt(buffer, 0)) throw new Error('not a zstd session log: no frame magic at offset 0')

  const first = zstdInfo(buffer, { info: true })
  const firstWritten = first.engine.bytesWritten
  if (firstWritten >= buffer.length || firstWritten <= 0) return first.buffer.toString('utf8')

  const parts: Buffer[] = [first.buffer]
  let offset = firstWritten
  while (offset < buffer.length) {
    if (!hasMagicAt(buffer, offset)) {
      throw new Error(`not a zstd session log: no frame magic at offset ${offset}`)
    }
    const next = zstdInfo(buffer.subarray(offset), { info: true })
    parts.push(next.buffer)
    if (next.engine.bytesWritten <= 0) break
    offset += next.engine.bytesWritten
  }
  return Buffer.concat(parts).toString('utf8')
}
