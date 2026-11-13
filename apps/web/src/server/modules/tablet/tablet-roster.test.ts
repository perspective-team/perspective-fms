// Tes daftar "Operator lain crew ini" di DB lokal (butuh `make infra && make seed`).
import { dbReady, withRollback } from '@fms/db/test-db'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/server/db', () => import('@/server/test-db-mock'))

const { bindTx } = await import('@/server/test-db-mock')
const { crewOperatorsElsewhere } = await import('./tablet.repository')

const ready = await dbReady()
const skip = !ready && Boolean(process.env.CI)

describe.skipIf(skip)('crewOperatorsElsewhere (DB sungguhan)', () => {
  beforeAll(() => {
    if (!ready) throw new Error('DB belum siap. Jalankan `make infra && make seed`, lalu ulangi tes ini.')
  })

  it('operator crew A di unit lain, tanpa roster unit ini, cadangan, dan crew B', async () => {
    await withRollback(async (sql) => {
      bindTx(sql)
      const list = await crewOperatorsElsewhere('DT-305', ['A'])
      expect(list).toContainEqual(
        expect.objectContaining({ id: 'OPR-1001', unitId: 'DT-101', name: 'Agus Setiawan' }),
      )
      const ids = list.map((o) => o.id)
      expect(ids).not.toContain('OPR-1025')
      expect(ids).not.toContain('OPR-1073')
      expect(ids).not.toContain('OPR-1037')
      // dipanggil sebelum login: cuma kolom daftar nama (NIK + versi foto sejak feedback 14 Nov), tanpa PIN/sim_profile
      for (const o of list)
        expect(Object.keys(o).sort()).toEqual(['employeeNo', 'id', 'name', 'photoUpdatedAt', 'unitId'])
    })
  })
})
