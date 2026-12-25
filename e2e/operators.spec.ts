import { expect, type Page, test } from '@playwright/test'
import { BASE_URL, login, PASSWORD, s } from './helpers'
import { releaseTablet, startTabletShift, tabletState, waitTabletMain } from './tablet-helpers'

// Menu Operator: kartu foto + nama + NIK, ubah foto/NIK (hak Master Data), foto disimpan di DB.
// Foto OPR-1001 dihapus di akhir tes (data seed tanpa foto). Screenshot ke output/screenshots/e2e-operators-*.png.
const OP = 'OPR-1001'
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `output/screenshots/e2e-operators-${name}.png` })

// PNG 1x1 piksel
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

type Card = { id: string; name: string; employeeNo: string | null; photoUpdatedAt: string | null }

test.describe('operator', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('daftar, unggah foto, NIK unik, kembalikan', async ({ page }) => {
    await login(page, 'dispatcher')
    const list = await page.request.get(s('/api/operators'))
    expect(list.ok()).toBeTruthy()
    const rows = (await list.json()).data as Card[]
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) {
      expect(Object.keys(r)).not.toContain('simProfile')
      expect(Object.keys(r)).not.toContain('pinHash')
      expect(Object.keys(r)).not.toContain('photo')
    }
    const before = rows.find((r) => r.id === OP) as Card
    const other = rows.find((r) => r.id !== OP && r.employeeNo) as Card

    await page.goto('/operators')
    await expect(page.getByRole('heading', { name: 'Operator', level: 1 })).toBeVisible()
    // layar cuma memuat 50 kartu pertama
    if (rows.length > 50) {
      await expect(page.getByRole('list', { name: 'Daftar operator' }).getByRole('listitem')).toHaveCount(50)
      await page.getByRole('button', { name: /^Tampilkan semua/ }).click()
    }
    await expect(page.getByRole('list', { name: 'Daftar operator' }).getByRole('listitem')).toHaveCount(
      rows.length,
    )
    await shot(page, 'page-1280')

    // foto: jenis salah ditolak, PNG kecil diterima lalu bisa diambil sebagai gambar
    const bad = await page.request.put(s(`/api/operators/${OP}/photo`), {
      data: 'bukan gambar',
      headers: { 'Content-Type': 'text/plain' },
    })
    expect(bad.status()).toBe(400)
    const put = await page.request.put(s(`/api/operators/${OP}/photo`), {
      data: PNG,
      headers: { 'Content-Type': 'image/png' },
    })
    expect(put.ok()).toBeTruthy()
    const { photoUpdatedAt } = (await put.json()).data as { photoUpdatedAt: string }
    const img = await page.request.get(
      s(`/api/operators/${OP}/photo?v=${encodeURIComponent(photoUpdatedAt)}`),
    )
    expect(img.headers()['content-type']).toBe('image/png')
    expect((await img.body()).length).toBe(PNG.length)

    // NIK: format salah 400, NIK operator lain 409
    const invalid = await page.request.patch(s(`/api/operators/${OP}`), {
      data: { name: before.name, employeeNo: 'BKA 1' },
    })
    expect(invalid.status()).toBe(400)
    const taken = await page.request.patch(s(`/api/operators/${OP}`), {
      data: { name: before.name, employeeNo: other.employeeNo },
    })
    expect(taken.status()).toBe(409)

    // dialog terbuka dari kartu, isian nama bertanda wajib
    await page.reload()
    await page
      .getByRole('button', { name: new RegExp(before.name) })
      .first()
      .click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: `Ubah operator ${OP}` })).toBeVisible()
    await expect(dialog.getByLabel('Nama')).toHaveValue(before.name)
    await expect(dialog.getByRole('button', { name: 'Hapus foto' })).toBeVisible()
    await shot(page, 'dialog')
    await dialog.getByRole('button', { name: 'Batal' }).click()

    // kembalikan
    const del = await page.request.delete(s(`/api/operators/${OP}/photo`))
    expect(del.ok()).toBeTruthy()
    expect((await page.request.get(s(`/api/operators/${OP}/photo`))).status()).toBe(404)
  })

  test('bar atas tablet: inisial tanpa foto, foto operator sesi ini', async ({ page, playwright }) => {
    test.setTimeout(180_000)
    const dispatcher = await playwright.request.newContext({ baseURL: BASE_URL })
    let opId: string | null = null
    try {
      expect(
        (
          await dispatcher.post('/api/auth/login', { data: { username: 'dispatcher', password: PASSWORD } })
        ).ok(),
      ).toBeTruthy()
      await startTabletShift(page, 'DT-106')
      await waitTabletMain(page, 'Shift selesai')
      const op = (await tabletState(page)).operator as {
        id: string
        name: string
        photoUpdatedAt: string | null
      }
      // foto asli operator ini tidak boleh tertimpa tes
      test.skip(op.photoUpdatedAt !== null, `${op.id} sudah punya foto`)
      opId = op.id
      // tanpa foto: inisial, tanpa gambar, endpoint 404
      const head = page.getByTestId('tablet-operator')
      await expect(head).toContainText(op.name)
      await expect(head.locator('img')).toHaveCount(0)
      expect((await page.request.get(s('/api/tablet/photo'))).status()).toBe(404)

      const put = await dispatcher.put(s(`/api/operators/${op.id}/photo`), {
        data: PNG,
        headers: { 'Content-Type': 'image/png' },
      })
      expect(put.ok()).toBeTruthy()
      const state = await tabletState(page)
      expect(state.operator.photoUpdatedAt).toBeTruthy()
      expect(Object.keys(state.operator)).not.toContain('simProfile')
      const img = await page.request.get(
        s(`/api/tablet/photo?v=${encodeURIComponent(state.operator.photoUpdatedAt)}`),
      )
      expect(img.headers()['content-type']).toBe('image/png')
      await page.reload()
      await waitTabletMain(page, 'Shift selesai')
      await expect(head.locator('img')).toBeVisible()
      await page.screenshot({ path: 'output/screenshots/e2e-operators-tablet-header.png' })
      // tanpa sesi tablet: ditolak
      await releaseTablet(page)
      expect((await page.request.get(s('/api/tablet/photo'))).status()).toBe(401)
    } finally {
      if (opId) await dispatcher.delete(s(`/api/operators/${opId}/photo`))
      await releaseTablet(page)
      await dispatcher.dispose()
    }
  })

  test('role tanpa Master Data: lihat saja, ubah ditolak', async ({ page }) => {
    await login(page, 'safety')
    await page.goto('/operators')
    await expect(page.getByRole('heading', { name: 'Operator', level: 1 })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Daftar operator' }).getByRole('button')).toHaveCount(0)
    const res = await page.request.patch(s(`/api/operators/${OP}`), {
      data: { name: 'X Y', employeeNo: null },
    })
    expect(res.status()).toBe(403)
  })
})
