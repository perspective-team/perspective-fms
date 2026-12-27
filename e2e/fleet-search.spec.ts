import { expect, test } from '@playwright/test'
import { login, s } from './helpers'

// Pencarian di Dispatch: Papan dan Setting fleet (filter di klien, kata cari di ?q=). Tidak mengubah data.
type Board = { fleets: { id: string; name: string }[]; trucks: { id: string; fleetId: string | null }[] }
type Setting = { fleets: { id: string; name: string; truckIds: string[] }[] }

test('cari kode truk di Papan, Setting fleet cuma data fleet', async ({ page }) => {
  test.setTimeout(90_000)
  await login(page, 'dispatcher')
  const board = ((await (await page.request.get(s('/api/dispatch/board'))).json()) as { data: Board }).data
  const truck = board.trucks.find((t) => t.fleetId)
  const other = board.trucks.find((t) => t.fleetId && t.fleetId !== truck?.fleetId)
  test.skip(!truck || !other, 'butuh truk di dua fleet berbeda')
  if (!truck || !other) return
  const fleet = board.fleets.find((f) => f.id === truck.fleetId)
  const sibling = board.trucks.find((t) => t.fleetId === truck.fleetId && t.id !== truck.id)

  await page.goto('/dispatch')
  const search = page.getByLabel('Cari fleet, truk, atau operator')
  await search.fill(truck.id.toLowerCase())
  await expect(page).toHaveURL(/[?&]q=/)
  await expect(page.getByRole('button', { name: `Perintah untuk ${truck.id}` })).toBeVisible()
  await expect(page.getByRole('button', { name: `Perintah untuk ${other.id}` })).toHaveCount(0)
  if (fleet) await expect(page.getByRole('region', { name: fleet.name })).toBeVisible()
  // fleet cuma cocok lewat truk: truk lain di fleet yang sama ikut disembunyikan
  if (sibling) await expect(page.getByRole('button', { name: `Perintah untuk ${sibling.id}` })).toHaveCount(0)

  await page.getByRole('button', { name: 'Hapus pencarian' }).click()
  await expect(page.getByRole('button', { name: `Perintah untuk ${other.id}` })).toBeVisible()

  await search.fill('zzz-tidak-ada')
  await expect(page.getByText('Tidak ada fleet atau truk yang cocok')).toBeVisible()
  await page.getByRole('button', { name: 'Hapus filter' }).click()
  await expect(page.getByRole('button', { name: `Perintah untuk ${truck.id}` })).toBeVisible()

  // Setting fleet cari data fleet saja: kode truk tidak memunculkan fleet pemiliknya
  const setting = ((await (await page.request.get(s('/api/fleets/setting'))).json()) as { data: Setting })
    .data
  const owner = setting.fleets.find((f) => f.truckIds.includes(truck.id))
  const notOwner = setting.fleets.find((f) => f.id !== owner?.id)
  await page.getByRole('tab', { name: 'Setting fleet' }).click()
  const settingSearch = page.getByLabel('Cari fleet, unit, atau operator')
  await settingSearch.fill(truck.id)
  if (owner) await expect(page.getByRole('button', { name: `Ubah ${owner.name}` })).toHaveCount(0)
  await expect(page.getByText('Tidak ada fleet yang cocok')).toBeVisible()
  if (owner) {
    await settingSearch.fill(owner.name)
    await expect(page.getByRole('button', { name: `Ubah ${owner.name}` })).toBeVisible()
    if (notOwner && !notOwner.name.includes(owner.name))
      await expect(page.getByRole('button', { name: `Ubah ${notOwner.name}` })).toHaveCount(0)
  }
})
