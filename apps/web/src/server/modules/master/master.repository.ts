import 'server-only'
import { db } from '../../db'

export type DelayCodeRow = { code: string; category: 'standby' | 'delay' | 'maintenance'; name: string }

export async function delayCodes(): Promise<DelayCodeRow[]> {
  return db()<DelayCodeRow[]>`SELECT code, category, name FROM delay_code ORDER BY code`
}

/** Daftar operator tanpa data sensitif (sim_profile & PIN tidak pernah keluar). */
export async function operators() {
  return db()<{ id: string; name: string; crew: string; role: string; title: string | null }[]>`
    SELECT id, full_name AS name, crew, role, title FROM operator WHERE is_active ORDER BY id`
}
