/**
 * Operator yang ditampilkan untuk satu unit: yang sedang login (sesi tablet atau simulasi), kalau tidak ada
 * operator roster terjadwal shift ini (ditandai "terjadwal").
 */
export function liveOperator(p: {
  loggedIn?: boolean
  operatorId?: string | null
  names?: ReadonlyMap<string, string>
  rosterName?: string | null
}): { name: string | null; scheduled: boolean } {
  if (p.loggedIn && p.operatorId)
    return { name: p.names?.get(p.operatorId) ?? p.operatorId, scheduled: false }
  return { name: p.rosterName ?? null, scheduled: true }
}
