/**
 * Aturan Assign di detail unit (dump truck), murni tanpa IO.
 * Spec: docs/superpowers/specs/2026-12-06-unit-assign-design.md.
 */
import type { UnitAssignKind } from '@fms/shared'

/** Perintah yang berlaku di muat/buang berikutnya, bukan saat diterima. */
export const DEFERRED_ORDER_KINDS = ['next_dump', 'next_load'] as const

export function isDeferredOrder(kind: string): kind is (typeof DEFERRED_ORDER_KINDS)[number] {
  return kind === 'next_dump' || kind === 'next_load'
}

/** Pilihan yang memilih area buang (sisanya memilih excavator/fleet). */
export function isDumpAssign(kind: string): kind is 'next_dump' | 'dump_now' {
  return kind === 'next_dump' || kind === 'dump_now'
}

/**
 * Pilihan yang tidak bisa dipakai dengan muatan sekarang: Loading langsung butuh truk kosong,
 * Dumping langsung butuh truk bermuatan. null = boleh.
 */
export function assignBlocked(kind: UnitAssignKind, loaded: boolean): 'loaded' | 'empty' | null {
  if (kind === 'load_now' && loaded) return 'loaded'
  if (kind === 'dump_now' && !loaded) return 'empty'
  return null
}

/**
 * Momen perintah yang ditunda berlaku (dihitung worker dari telemetri):
 * next_dump di muat selesai berikutnya (kosong jadi bermuatan sesudah diterima), next_load di ritase berikutnya.
 */
export function deferredTrigger(kind: string): 'load_complete' | 'dump_complete' | null {
  if (kind === 'next_dump') return 'load_complete'
  if (kind === 'next_load') return 'dump_complete'
  return null
}
