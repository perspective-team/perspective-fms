/** PRNG ber-seed (mulberry32). Satu stream per unit supaya perilaku unit tidak saling memengaruhi. */
export class Rng {
  constructor(public state: number) {}

  static fromKey(seed: number | string, key: string): Rng {
    let h = 2166136261 ^ Number(seed)
    for (const ch of `${seed}:${key}`) {
      h ^= ch.charCodeAt(0)
      h = Math.imul(h, 16777619)
    }
    return new Rng(h >>> 0)
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0
    let t = this.state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  range(min: number, max: number): number {
    return min + (max - min) * this.next()
  }

  int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1))
  }

  chance(p: number): boolean {
    return this.next() < p
  }

  /** Normal (Box-Muller). */
  normal(mean = 0, sd = 1): number {
    const u = Math.max(1e-12, this.next())
    const v = this.next()
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
  }

  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)] as T
  }

  /** Pilih berdasarkan bobot. */
  weighted<T>(items: readonly { item: T; weight: number }[]): T {
    const total = items.reduce((a, b) => a + b.weight, 0)
    let r = this.next() * total
    for (const x of items) {
      r -= x.weight
      if (r <= 0) return x.item
    }
    return (items[items.length - 1] as { item: T }).item
  }
}
