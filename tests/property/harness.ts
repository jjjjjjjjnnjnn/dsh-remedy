import assert from 'node:assert/strict'

/** Deterministic PRNG interface. */
export interface Rng {
  /** Uniform float in `[0, 1)`. */
  next(): number
  /** Integer in `[0, max]`. */
  nat(max: number): number
  /** Integer in `[min, max]`. */
  int(min: number, max: number): number
  /** Pick one item from a non-empty array. */
  pick<T>(items: readonly T[]): T
  /** Boolean with probability `p` of true. */
  bool(p?: number): boolean
}

/** Mulberry32 deterministic 32-bit PRNG. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Xorshift32 deterministic PRNG. */
export function xorshift32(seed: number): () => number {
  let state = (seed >>> 0) || 0x12345678
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
}

export function makeRng(seed: number, kind: 'mulberry32' | 'xorshift32' = 'mulberry32'): Rng {
  const next = kind === 'xorshift32' ? xorshift32(seed) : mulberry32(seed)
  const nat = (max: number): number => {
    if (max <= 0) return 0
    return Math.min(max, Math.floor(next() * (max + 1)))
  }
  const int = (min: number, max: number): number => min + nat(max - min)
  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new Error('Rng.pick requires non-empty array')
    return items[Math.min(items.length - 1, Math.floor(next() * items.length))]!
  }
  const bool = (p = 0.5): boolean => next() < p
  return { next, nat, int, pick, bool }
}

export interface Gen<T> {
  generate(rng: Rng): T
  shrink(value: T): Iterable<T>
}

export function nat(max: number): Gen<number> {
  return {
    generate: (rng) => rng.nat(max),
    *shrink(value) {
      if (value <= 0) return
      yield 0
      let step = Math.floor(value / 2)
      while (step > 0) {
        yield value - step
        step = Math.floor(step / 2)
      }
    },
  }
}

export function int(min: number, max: number): Gen<number> {
  return {
    generate: (rng) => rng.int(min, max),
    *shrink(value) {
      if (value === min) return
      yield min
      const mid = min + Math.trunc((value - min) / 2)
      if (mid !== value && mid !== min) yield mid
    },
  }
}

export function bool(p = 0.5): Gen<boolean> {
  return {
    generate: (rng) => rng.bool(p),
    *shrink(value) {
      if (value) yield false
    },
  }
}

export function oneOf<T>(...gens: readonly Gen<T>[]): Gen<T> {
  if (gens.length === 0) throw new Error('oneOf requires at least one generator')
  return {
    generate: (rng) => rng.pick(gens).generate(rng),
    *shrink() {
      // Branchless fallback
    },
  }
}

export function pickGen<T>(items: readonly T[]): Gen<T> {
  return {
    generate: (rng) => rng.pick(items),
    *shrink(value) {
      if (items.length > 0 && value !== items[0]) yield items[0]!
    },
  }
}

const DEFAULT_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789_- {}[]":,\\/\n\t'

export function string(maxLen: number, alphabet = DEFAULT_ALPHABET): Gen<string> {
  return {
    generate(rng) {
      const len = rng.nat(maxLen)
      let out = ''
      for (let i = 0; i < len; i += 1) {
        out += alphabet[rng.nat(alphabet.length - 1)]!
      }
      return out
    },
    *shrink(value) {
      if (value.length === 0) return
      yield ''
      if (value.length > 1) {
        const half = Math.floor(value.length / 2)
        yield value.slice(0, half)
        yield value.slice(half)
        for (let i = 0; i < value.length; i += Math.max(1, Math.floor(value.length / 6))) {
          yield value.slice(0, i) + value.slice(i + 1)
        }
      }
    },
  }
}

export function array<T>(itemGen: Gen<T>, maxLen: number, minLen = 0): Gen<T[]> {
  return {
    generate(rng) {
      const len = rng.int(minLen, maxLen)
      const out: T[] = []
      for (let i = 0; i < len; i += 1) out.push(itemGen.generate(rng))
      return out
    },
    *shrink(value) {
      if (value.length <= minLen) return
      if (minLen === 0) yield []
      const half = Math.max(minLen, Math.floor(value.length / 2))
      if (half < value.length) yield value.slice(0, half)
      for (let i = 0; i < value.length; i += Math.max(1, Math.floor(value.length / 6))) {
        if (value.length - 1 >= minLen) {
          yield [...value.slice(0, i), ...value.slice(i + 1)]
        }
      }
    },
  }
}

export function json(maxDepth = 2): Gen<unknown> {
  const keys = ['a', 'b', 'code', 'path', 'command', 'text', '__proto__', 'constructor', 'toString']
  const strVals = ['x', 'a } { b', 'escaped " quote', 'line1\nline2', 'C:\\Users\\alice\\x', '/home/bob/y']
  const genNode = (rng: Rng, depth: number): unknown => {
    if (depth <= 0) {
      switch (rng.nat(4)) {
        case 0:
          return null
        case 1:
          return rng.bool()
        case 2:
          return rng.int(-100, 1000)
        default:
          return rng.pick(strVals)
      }
    }
    switch (rng.nat(5)) {
      case 0:
        return genNode(rng, 0)
      case 1: {
        const len = rng.nat(3)
        const arr: unknown[] = []
        for (let i = 0; i < len; i += 1) arr.push(genNode(rng, depth - 1))
        return arr
      }
      default: {
        const count = rng.int(1, 3)
        const obj: Record<string, unknown> = {}
        for (let i = 0; i < count; i += 1) {
          const k = rng.pick(keys)
          Object.defineProperty(obj, k, {
            value: genNode(rng, depth - 1),
            enumerable: true,
            writable: true,
            configurable: true,
          })
        }
        return obj
      }
    }
  }
  return {
    generate: (rng) => genNode(rng, maxDepth),
    *shrink(value) {
      if (Array.isArray(value) && value.length > 0) yield []
      else if (value !== null && typeof value === 'object' && Object.keys(value).length > 0) yield {}
    },
  }
}

export interface ForallOptions {
  readonly seed?: number
  readonly runs?: number
  readonly maxShrinks?: number
}

function fails<T>(predicate: (value: T) => boolean | void, value: T): Error | null {
  try {
    const out = predicate(value)
    if (out === false) return new Error('predicate returned false')
    return null
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err))
  }
}

/**
 * Run `runs` deterministic property checks with shrinking on first failure.
 * Returns iteration count on success; throws an AssertionError with seed &
 * minimal counterexample on failure.
 */
export function forall<T>(gen: Gen<T>, predicate: (value: T) => boolean | void, options: ForallOptions = {}): number {
  const seed = options.seed ?? 0x5eed2026
  const runs = options.runs ?? 500
  const maxShrinks = options.maxShrinks ?? 100
  const rng = makeRng(seed)

  for (let i = 0; i < runs; i += 1) {
    const initial = gen.generate(rng)
    const initialErr = fails(predicate, initial)
    if (initialErr === null) continue

    let smallest = initial
    let smallestErr = initialErr
    let shrinks = 0
    let improved = true
    while (improved && shrinks < maxShrinks) {
      improved = false
      for (const candidate of gen.shrink(smallest)) {
        shrinks += 1
        const err = fails(predicate, candidate)
        if (err !== null) {
          smallest = candidate
          smallestErr = err
          improved = true
          break
        }
        if (shrinks >= maxShrinks) break
      }
    }

    assert.fail(
      `Property falsified (seed=${seed}, run=${i}, shrinks=${shrinks}): ${smallestErr.message}\nCounterexample: ${JSON.stringify(smallest)}`,
    )
  }
  return runs
}
