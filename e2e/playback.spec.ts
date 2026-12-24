import { expect, test } from '@playwright/test'
import { login, s } from './helpers'

// Playback: grafik speed punya pita aktivitas + legenda, API jejak ikut mengirim rentang aktivitas.
test('playback: pita aktivitas di bawah grafik speed', async ({ page }) => {
  await login(page, 'dispatcher')
  // filter bawaan Shift ini; hours lama tetap diterima; rentang > 24 jam ditolak server
  const res = await page.request.get(s('/api/units/DT-103/track?period=shift'))
  expect(res.ok()).toBe(true)
  const { data } = await res.json()
  expect(Array.isArray(data.activity)).toBe(true)
  expect((await page.request.get(s('/api/units/DT-103/track?hours=1'))).ok()).toBe(true)
  const tooLong = await page.request.get(
    s('/api/units/DT-103/track?period=custom&fromAt=2026-11-01T00:00:00Z&toAt=2026-11-03T00:00:00Z'),
  )
  expect(tooLong.status()).toBe(400)

  await page.goto('/playback?unit=DT-103')
  await expect(page.getByRole('button', { name: 'Shift ini' })).toHaveAttribute('aria-pressed', 'true')
  // popup rentang: cuma jalan pintas Kemarin (7/30 hari melebihi batas playback)
  await page.getByRole('button', { name: 'Rentang tanggal' }).click()
  await expect(page.getByRole('button', { name: 'Kemarin' })).toBeVisible()
  await expect(page.getByRole('button', { name: '7 hari' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Batal' }).click()
  const legend = page.getByRole('list', { name: 'Legenda pita aktivitas' })
  await expect(legend.or(page.getByText('Belum ada jejak di rentang ini'))).toBeVisible({ timeout: 30_000 })
  if (data.points.length > 0) {
    await expect(legend.getByRole('listitem')).toHaveText([
      'Loading',
      'Antri',
      'Dumping',
      'Jalan',
      'Delay',
      'Lainnya',
    ])
  }
})
