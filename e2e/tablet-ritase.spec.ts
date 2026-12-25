import { expect, test } from '@playwright/test'
import { releaseTablet, startTabletShift, tabletState, waitTabletMain } from './tablet-helpers'

// Ritase tablet sehari produksi (klien 24 Des): angka besar = operator hari ini, target cuma di "Shift ini".
const UNIT = 'DT-308'

test(`${UNIT}: ritase hari ini, shift ini, dan unit hari ini sesuai state`, async ({ page }) => {
  test.setTimeout(180_000)
  try {
    await startTabletShift(page, UNIT)
    await waitTabletMain(page, 'Shift selesai')
    const { ritaseToday, ritase } = await tabletState(page)
    expect(ritase).toBe(ritaseToday.operatorShift)
    expect(ritaseToday.operatorDay).toBeGreaterThanOrEqual(ritaseToday.operatorShift)
    await expect(page.getByText('Ritase hari ini', { exact: true })).toBeVisible()
    await expect(page.getByText(/^Shift ini \d+( \/ \d+)?$/)).toBeVisible()
    await expect(page.getByText(/^Unit hari ini \d+$/)).toBeVisible()
  } finally {
    await releaseTablet(page)
  }
})
