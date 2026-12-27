type Me =
  | { data?: { mustChangePassword: boolean; sites: { id: string; roleId?: string }[] } }
  | null
  | undefined

/** Halaman tujuan sesudah stream ditutup server, dari jawaban `/api/auth/me`. null = tetap di sini, sambung ulang. */
export function leaveTo(status: number | undefined, me: Me, site: string | null): string | null {
  if (status === 401) return '/login'
  if (!me?.data) return null
  if (me.data.mustChangePassword) return '/password'
  return me.data.sites.some((s) => s.id === site) ? null : '/'
}

/** Role akun di site ini berbeda dari yang dipakai layar. Jawaban gagal = belum tentu berubah, jadi tidak. */
export function roleChanged(me: Me, site: string | null, role: string): boolean {
  const now = me?.data?.sites.find((s) => s.id === site)?.roleId
  return now !== undefined && now !== role
}
