import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'
import { login, PASSWORD, pickOption, s } from './helpers'

// Master material: tambah, pakai di pilihan, nonaktifkan, hapus; OB terkunci; material ketiga di layar.
// Idempoten: sisa run sebelumnya dibereskan lewat API di awal tes.
const SHOT_DIR = resolve(import.meta.dirname, '../output/screenshots/material')

type Material = {
  code: string
  name: string
  isActive: boolean
  usage: { fleets: number; geofences: number; cycles: number; targets: number }
}
type SettingsBody = {
  data: { effective: { rules: Record<string, unknown>; targets: Record<string, number> } }
}

test.use({ viewport: { width: 1280, height: 800 } })

async function materials(req: APIRequestContext): Promise<Material[]> {
  const res = await req.get(s('/api/materials'))
  expect(res.ok()).toBe(true)
  return ((await res.json()) as { data: { materials: Material[] } }).data.materials
}

async function setTarget(req: APIRequestContext, code: string, value: number) {
  const now = (await (await req.get(s('/api/settings'))).json()) as SettingsBody
  const res = await req.put(s('/api/settings'), {
    data: { rules: now.data.effective.rules, targets: { ...now.data.effective.targets, [code]: value } },
  })
  expect(res.ok()).toBe(true)
}

async function openMaterialTab(page: Page) {
  await page.goto('/master')
  await page.getByRole('tab', { name: 'Material' }).click()
  await expect(page.getByRole('heading', { name: 'Material', exact: true })).toBeVisible()
}

const materialRow = (page: Page, code: string) =>
  page.getByRole('row').filter({ has: page.getByRole('cell', { name: code, exact: true }) })

test('safety tidak boleh mengubah material', async ({ request }) => {
  const res = await request.post('/api/auth/login', { data: { username: 'safety', password: PASSWORD } })
  expect(res.ok()).toBe(true)
  const post = await request.post(s('/api/materials'), {
    data: { code: 'NOPE', name: 'Tidak boleh', kind: 'product', unit: 'TON', color: 'chart-3', sort: 9 },
  })
  expect(post.status()).toBe(403)
})

test('tambah, pakai, nonaktifkan, hapus LIMESTONE', async ({ page }) => {
  await login(page, 'admin')
  // sisa run sebelumnya
  const left = (await materials(page.request)).find((m) => m.code === 'LIMESTONE')
  if (left) {
    await setTarget(page.request, 'LIMESTONE', 0)
    const del = await page.request.delete(s('/api/materials/LIMESTONE'))
    expect(del.ok()).toBe(true)
  }

  await openMaterialTab(page)
  await page.getByRole('button', { name: 'Tambah material' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Kode').fill('limestone')
  await expect(dialog.getByLabel('Kode')).toHaveValue('LIMESTONE')
  await dialog.getByLabel('Nama').fill('Batu gamping')
  await dialog.getByRole('radio', { name: /Product/ }).check()
  await pickOption(dialog.getByRole('combobox', { name: 'Satuan' }), 'ton')
  await dialog.getByLabel('Komatsu HD785-7').fill('35,5')
  await dialog.getByRole('button', { name: 'Simpan', exact: true }).click()
  await expect(page.getByText('Material disimpan, langsung dipakai').first()).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(materialRow(page, 'LIMESTONE')).toBeVisible()
  const created = (await materials(page.request)).find((m) => m.code === 'LIMESTONE') as Material & {
    payloads: { modelId: string; payload: number }[]
  }
  expect(created.payloads).toEqual([{ modelId: 'HD785-7', payload: 35.5 }])

  // dipakai di pilihan editor geofence dan baris target Pengaturan
  await page.goto('/site/editor')
  // grup geofence default tertutup: cari dulu (grup terbuka sendiri)
  await page.getByLabel('Cari geofence').fill('Area Front EX-01')
  await page
    .getByRole('button', { name: /^Area Front EX-01/ })
    .first()
    .click()
  await page.getByRole('combobox', { name: 'Material' }).click()
  await expect(page.getByRole('option', { name: 'Batu gamping' })).toHaveCount(1)
  await page.goto('/settings?tab=targets')
  await expect(page.getByLabel('Batu gamping')).toBeVisible()

  // nonaktif: hilang dari pilihan
  await openMaterialTab(page)
  await materialRow(page, 'LIMESTONE').getByRole('switch').click()
  await expect(page.getByText('Material disimpan, langsung dipakai').first()).toBeVisible()
  await expect(materialRow(page, 'LIMESTONE').getByText('Nonaktif')).toBeVisible()
  await page.goto('/site/editor')
  // grup geofence default tertutup: cari dulu (grup terbuka sendiri)
  await page.getByLabel('Cari geofence').fill('Area Front EX-01')
  await page
    .getByRole('button', { name: /^Area Front EX-01/ })
    .first()
    .click()
  await page.getByRole('combobox', { name: 'Material' }).click()
  await expect(page.getByRole('option').first()).toBeVisible()
  await expect(page.getByRole('option', { name: 'Batu gamping' })).toHaveCount(0)
  await page.goto('/settings?tab=targets')
  await expect(page.getByRole('region', { name: 'Target produksi' })).toBeVisible()
  await expect(page.getByLabel('Batu gamping')).toHaveCount(0)

  // hapus: belum dipakai, jadi boleh
  await openMaterialTab(page)
  await materialRow(page, 'LIMESTONE').getByRole('button', { name: 'Hapus' }).click()
  const confirm = page.getByRole('dialog')
  await expect(confirm.getByText('Hapus Batu gamping?')).toBeVisible()
  await confirm.getByRole('button', { name: 'Hapus material' }).click()
  await expect(page.getByText('Material Batu gamping dihapus').first()).toBeVisible()
  await expect(materialRow(page, 'LIMESTONE')).toHaveCount(0)
  expect((await materials(page.request)).some((m) => m.code === 'LIMESTONE')).toBe(false)
})

test('OB terkunci dan tidak bisa dihapus', async ({ page }) => {
  await login(page, 'admin')
  await openMaterialTab(page)
  const row = materialRow(page, 'OB')
  await expect(row.getByText(/Dipakai di/)).toBeVisible()
  await expect(row.getByRole('button', { name: 'Hapus' })).toHaveCount(0)
  await row.getByRole('button', { name: 'Ubah' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('radio', { name: /Waste/ })).toBeDisabled()
  await expect(dialog.getByRole('radio', { name: /Product/ })).toBeDisabled()
  await expect(dialog.getByRole('combobox', { name: 'Satuan' })).toBeDisabled()
  await expect(dialog.getByText(/Sudah ada .* ritase/)).toBeVisible()
  await page.keyboard.press('Escape')

  const del = await page.request.delete(s('/api/materials/OB'))
  expect(del.status()).toBe(409)
  expect(((await del.json()) as { error: { code: string } }).error.code).toBe('MATERIAL_IN_USE')
  const patch = await page.request.patch(s('/api/materials/OB'), { data: { kind: 'product', unit: 'TON' } })
  expect(patch.status()).toBe(409)
  expect(((await patch.json()) as { error: { code: string } }).error.code).toBe('MATERIAL_LOCKED')
})

// kode beda dari fixture tes DB (`KAPUR`), karena material ini tetap tinggal (nonaktif) di DB sesudah tes
const THIRD = 'KAPUR_E2E'

test('material ketiga dengan target tidak merusak layar', async ({ page }) => {
  await login(page, 'admin')
  const kapur = (await materials(page.request)).find((m) => m.code === THIRD)
  if (!kapur) {
    const res = await page.request.post(s('/api/materials'), {
      data: { code: THIRD, name: 'Kapur', kind: 'product', unit: 'TON', color: 'chart-3', sort: 3 },
    })
    expect(res.ok()).toBe(true)
  } else if (!kapur.isActive) {
    const res = await page.request.patch(s(`/api/materials/${THIRD}`), { data: { isActive: true } })
    expect(res.ok()).toBe(true)
  }

  // sisa run gagal bisa meninggalkan target 1000: isi yang sama bikin Simpan tetap mati
  await setTarget(page.request, THIRD, 0)
  try {
    await page.goto('/settings?tab=targets')
    const field = page.getByLabel('Kapur')
    await field.fill('1000')
    await page.getByRole('button', { name: 'Simpan', exact: true }).click()
    await expect(page.getByText('Pengaturan disimpan dan langsung berlaku').first()).toBeVisible()

    await page.goto('/live')
    const strip = page.getByTestId('kpi-strip')
    await expect(strip.getByText(/^Produksi .+ \/ target$/)).toHaveCount(3, { timeout: 30_000 })
    await expect(strip.getByText('Produksi Kapur / target')).toBeVisible()
    const fits = await strip.evaluate((el) => el.scrollWidth <= el.clientWidth)
    expect(fits).toBe(true)
    // label kotak tidak terpotong (elipsis)
    const cut = await strip
      .locator('span.truncate')
      .evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))
    expect(cut).toEqual([])
    mkdirSync(SHOT_DIR, { recursive: true })
    await page.screenshot({ path: resolve(SHOT_DIR, 'live-3-materials.png') })

    await page.goto('/overview')
    await expect(page.getByRole('heading', { name: 'Produksi Kapur' })).toBeVisible({ timeout: 30_000 })
  } finally {
    await setTarget(page.request, THIRD, 0)
    const off = await page.request.patch(s(`/api/materials/${THIRD}`), { data: { isActive: false } })
    expect(off.ok()).toBe(true)
  }
})
