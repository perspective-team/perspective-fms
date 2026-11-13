import { expect, test } from '@playwright/test'
import { login } from './helpers'

// Playback: grafik speed punya pita aktivitas + legenda, API jejak ikut mengirim rentang aktivitas.
test('playback: pita aktivitas di bawah grafik speed', async ({ page }) => {
  await login(page, 'dispatcher')
  const res = await page.request.get('/api/units/DT-103/track?hours=1')
  expect(res.ok()).toBe(true)
  const { data } = await res.json()
  expect(Array.isArray(data.activity)).toBe(true)

  await page.goto('/playback?unit=DT-103')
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
