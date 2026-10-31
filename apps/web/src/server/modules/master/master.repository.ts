import 'server-only'
import { db } from '../../db'

export type DelayCodeRow = { code: string; category: 'standby' | 'delay' | 'maintenance'; name: string }

export async function delayCodes(): Promise<DelayCodeRow[]> {
  return db()<DelayCodeRow[]>`SELECT code, category, name FROM delay_code ORDER BY code`
}
