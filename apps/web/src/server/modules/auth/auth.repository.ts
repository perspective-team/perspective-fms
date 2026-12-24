import 'server-only'
import type { DbTx } from '@fms/db'

/** Pasang password pilihan pemilik. false = hash-nya sudah bukan `oldHash` (baru saja direset orang lain). */
export async function replacePassword(
  tx: DbTx,
  p: { id: string; oldHash: string; newHash: string },
): Promise<boolean> {
  const res = await tx`UPDATE core.account SET password_hash = ${p.newHash}, must_change_password = false
    WHERE id = ${p.id} AND password_hash = ${p.oldHash}`
  return res.count === 1
}
