import { expect as baseExpect, type Page, test } from '@playwright/test'
import { createDb } from '../packages/db/src/client'
import { siteDbUrl } from '../packages/db/src/site-db'
import { E2E_SITE, login, pickOption, s } from './helpers'
import { pairAndLogin, releaseTablet, submitP2h } from './tablet-helpers'

// Cutover shift dari ujung ke ujung (tambah, ubah, batalkan ritase, tutup, buka lagi) dan ubah data dari Site Monitor.
// Shift yang dipakai = shift selesai paling lama di daftar, jadi laporan hari ini tidak ikut berubah.
// server dev menyiapkan tiap alamat saat pertama dipakai, bisa lewat dari 5 detik bawaan
const expect = baseExpect.configure({ timeout: 40_000 })
test.setTimeout(240_000)
test.use({ actionTimeout: 40_000 })
// tidak dipakai tes tablet: unit yang ditinggal operatornya ditolak jadi Operasi dari control room
const UNIT = 'DT-107'
const REASON = 'tes e2e'

const reason = (page: Page) => page.getByRole('textbox', { name: 'Alasan perubahan (opsional)' })
async function oldestShift(page: Page): Promise<void> {
  await page.getByRole('combobox', { name: 'Shift' }).click()
  await page.getByRole('option').last().click()
  await expect(page.getByRole('tab', { name: 'Per unit' })).toBeVisible({ timeout: 30_000 })
}

/** Operator yang tidak login di unit mana pun: memilih operator unit lain mengosongkan unit itu (termasuk `UNIT`). */
async function freeOperator(): Promise<string> {
  const sql = createDb(siteDbUrl(E2E_SITE), { max: 1, applicationName: 'e2e-read' })
  try {
    const [o] = await sql<{ fullName: string }[]>`
      SELECT full_name FROM operator o WHERE is_active AND id LIKE 'OPR-%'
        AND NOT EXISTS (SELECT 1 FROM operator_session s WHERE s.operator_id = o.id AND s.logout_at IS NULL)
      ORDER BY id DESC LIMIT 1`
    if (!o) throw new Error('semua operator sedang login')
    return o.fullName
  } finally {
    await sql.end({ timeout: 5 })
  }
}

test.afterAll(async () => {
  const sql = createDb(siteDbUrl(E2E_SITE), { max: 1, applicationName: 'e2e-cleanup' })
  try {
    await sql.begin(async (tx) => {
      const mine = await tx<{ entityId: string }[]>`
        SELECT DISTINCT entity_id FROM audit_log WHERE entity = 'shift' AND data->>'reason' = ${REASON}`
      for (const { entityId } of mine) {
        const [date = '', code = ''] = entityId.split(':')
        await tx`DELETE FROM shift_close WHERE shift_date = ${date} AND shift_code = ${code}`
        await tx`DELETE FROM cycle
          WHERE shift_date = ${date} AND shift_code = ${code} AND source = 'manual' AND unit_id = ${UNIT}`
      }
    })
  } finally {
    await sql.end({ timeout: 5 })
  }
})

test('Cutover shift: tambah, ubah, batalkan ritase, tutup shift, admin membuka lagi', async ({
  page,
  browser,
}) => {
  await login(page, 'dispatcher')
  await page.goto(s('/cutover'))
  await expect(page.getByRole('heading', { name: 'Koreksi & tutup shift' })).toBeVisible({ timeout: 60_000 })
  await oldestShift(page)
  const shift = await page.getByRole('combobox', { name: 'Shift' }).textContent()
  const night = /Malam/.test(shift ?? '')
  await page.getByRole('tab', { name: 'Semua ritase' }).click()

  await test.step('tambah ritase: jam di luar shift ditolak di isian, yang benar tersimpan', async () => {
    await page.getByRole('button', { name: 'Tambah ritase' }).click()
    const dialog = page.getByRole('dialog', { name: 'Tambah ritase' })
    await pickOption(dialog.getByRole('combobox', { name: 'Unit' }), UNIT)
    const time = dialog.getByRole('textbox', { name: 'Jam buang' })
    await time.fill(night ? '12:00' : '23:00')
    await expect(dialog.getByText('Di luar jam shift ini')).toBeVisible()
    await time.fill(night ? '18:01' : '06:01')
    await dialog.getByRole('combobox', { name: 'Operator' }).click()
    await page.getByRole('option').first().click()
    await dialog.getByRole('combobox', { name: 'Material' }).click()
    await page.getByRole('option').first().click()
    await dialog.getByRole('textbox', { name: 'Payload' }).fill('41,5')
    await dialog.getByRole('combobox', { name: 'Front loading' }).click()
    await page.getByRole('option').first().click()
    await dialog.getByRole('combobox', { name: 'Dumping' }).click()
    await page.getByRole('option').first().click()
    const save = dialog.getByRole('button', { name: 'Tambah ritase' })
    await save.click() // tanpa alasan: opsional
    await expect(page.getByText(`Ritase ${UNIT} ditambah`)).toBeVisible()
  })

  await page.getByRole('searchbox', { name: 'Cari unit, operator, atau lokasi' }).fill(UNIT)
  await pickOption(page.getByRole('combobox', { name: 'Status ritase' }), 'Dihitung, dikoreksi')
  const row = page.getByRole('row').filter({ hasText: UNIT })
  await expect(row).toHaveCount(1)

  await test.step('ubah payload', async () => {
    await row.getByRole('button', { name: /^Ubah ritase/ }).click()
    await page.getByRole('dialog').getByRole('textbox', { name: 'Payload' }).fill('39,2')
    await reason(page).fill(REASON)
    await page.getByRole('dialog').getByRole('button', { name: 'Simpan' }).click()
    await expect(row).toContainText('39,2')
  })

  await test.step('batalkan: hilang dari hitungan, tercatat di riwayat koreksi', async () => {
    await row.getByRole('button', { name: /^Jangan hitung ritase/ }).click()
    await reason(page).fill(REASON)
    await page.getByRole('dialog').getByRole('button', { name: 'Jangan hitung' }).click()
    await expect(page.getByText('Ritase tidak dihitung lagi')).toBeVisible()
    await page.getByRole('tab', { name: 'Riwayat koreksi' }).click()
    const change = page.getByRole('row').filter({ hasText: 'Ubah ritase' }).first()
    await expect(change).toContainText('Payload 41,5')
    await expect(change).toContainText('Payload 39,2')
    await expect(change).toContainText(REASON)
  })

  await test.step('tutup shift: semua tombol ubah hilang, dispatcher tidak bisa membuka lagi', async () => {
    await page.getByRole('button', { name: 'Tutup shift' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Tutup shift' }).click()
    await expect(page.getByText(/^Ditutup .+ oleh/)).toBeVisible()
    await expect(page.getByText('Minta admin untuk membukanya lagi')).toBeVisible()
    await page.getByRole('tab', { name: 'Semua ritase' }).click()
    await expect(page.getByRole('button', { name: 'Tambah ritase' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Ubah ritase/ })).toHaveCount(0)
  })

  await test.step('admin membuka lagi', async () => {
    const ctx = await browser.newContext()
    const admin = await ctx.newPage()
    await login(admin, 'admin')
    await admin.goto(s('/cutover'))
    await expect(admin.getByRole('heading', { name: 'Koreksi & tutup shift' })).toBeVisible({
      timeout: 60_000,
    })
    await oldestShift(admin)
    await admin.getByRole('button', { name: 'Buka lagi' }).click()
    await reason(admin).fill(REASON)
    await admin.getByRole('dialog').getByRole('button', { name: 'Buka lagi' }).click()
    await expect(admin.getByText('Selesai, belum ditutup')).toBeVisible()
    await ctx.close()
    // layar dispatcher ikut berubah tanpa dimuat ulang
    await expect(page.getByText('Selesai, belum ditutup')).toBeVisible()
  })
})

test('Site Monitor: ubah status dan HM dari panel unit', async ({ page }) => {
  await login(page, 'dispatcher')
  await page.goto(s(`/live?unit=${UNIT}`))
  const panel = page.getByRole('region', { name: `Detail ${UNIT}` })
  await expect(panel.getByRole('button', { name: 'Ubah HM' })).toBeVisible({ timeout: 90_000 })

  await test.step('Standby wajib pilih alasan dari daftar dan langsung tampil, lalu kembali Operasi', async () => {
    const dialog = page.getByRole('dialog', { name: `Ubah status ${UNIT}` })
    const toOperating = async () => {
      await panel.getByRole('button', { name: 'Ubah Status' }).click()
      await pickOption(dialog.getByRole('combobox', { name: 'Status' }), 'Operasi')
      await dialog.getByRole('button', { name: 'Ubah status' }).click()
      await expect(panel.getByText('Operasi').first()).toBeVisible()
    }
    // sisa tes yang terputus di tengah
    if (await panel.getByText('Standby').first().isVisible()) await toOperating()
    await panel.getByRole('button', { name: 'Ubah Status' }).click()
    await pickOption(dialog.getByRole('combobox', { name: 'Status' }), 'Standby')
    await expect(dialog.getByRole('button', { name: 'Ubah status' })).toBeDisabled()
    await dialog.getByRole('combobox', { name: 'Alasan Standby' }).click()
    await page.getByRole('option').first().click()
    await dialog.getByRole('button', { name: 'Ubah status' }).click()
    await expect(panel.getByText('Standby').first()).toBeVisible()
    // Esc di dialog tidak menutup panel unit
    await panel.getByRole('button', { name: 'Ubah Status' }).click()
    await page.keyboard.press('Escape')
    await expect(panel).toBeVisible()
    await toOperating()
  })

  await test.step('pensil Front loading dan Dumping membuka jenis penugasan yang sesuai', async () => {
    for (const [row, kind] of [
      ['Front loading', 'Next to load'],
      ['Dumping', 'Next to dump'],
    ] as const) {
      await panel.getByRole('button', { name: `Ubah ${row}`, exact: true }).click()
      await expect(page.getByRole('radio', { name: kind })).toBeChecked()
      await page.keyboard.press('Escape')
    }
  })

  await test.step('HM: angka baru muncul di data live berikutnya', async () => {
    const dialog = page.getByRole('dialog', { name: `Ubah HM ${UNIT}` })
    const input = dialog.getByRole('textbox', { name: 'HM sekarang' })
    const num = (v: string) => Number(v.replaceAll('.', '').replace(',', '.'))
    const shown = async () =>
      num(
        (await panel
          .getByText(/^\d{1,3}(\.\d{3})*,\d$/)
          .last()
          .textContent()) ?? '',
      )
    // relatif ke HM sekarang: sisa tes yang terputus tidak mengganggu, dan HM unit kembali ke angka semula
    const shift = async (delta: number) => {
      await panel.getByRole('button', { name: 'Ubah HM' }).click()
      const target = Number((await input.inputValue()).replace(',', '.')) + delta
      await input.fill(target.toFixed(1).replace('.', ','))
      await reason(page).fill(REASON)
      await dialog.getByRole('button', { name: 'Simpan' }).click()
      await expect(dialog).toBeHidden()
      // mesin tetap jalan selama menunggu: beda sampai 1 jam kerja masih angka yang sama
      await expect.poll(async () => Math.abs((await shown()) - target), { timeout: 40_000 }).toBeLessThan(1)
    }
    await shift(100)
    await shift(-100)
  })
})

test('Ganti operator dari control room: tablet pindah ke login, operator pilihan tetap PIN dan P2H', async ({
  page,
  browser,
}) => {
  const unit = 'DT-103'
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const tablet = await ctx.newPage()
  try {
    await pairAndLogin(tablet, unit)
    await submitP2h(tablet)
    await login(page, 'dispatcher')
    await page.goto(s(`/live?unit=${unit}`))
    const panel = page.getByRole('region', { name: `Detail ${unit}` })
    await panel.getByRole('button', { name: 'Ubah Operator' }).click()
    const dialog = page.getByRole('dialog', { name: `Ganti operator ${unit}` })
    const name = await freeOperator()
    await pickOption(dialog.getByRole('combobox', { name: 'Operator baru' }), name)
    await reason(page).fill(REASON)
    await dialog.getByRole('button', { name: 'Ganti operator' }).click()
    await expect(panel.getByText(`Menunggu login: ${name}`)).toBeVisible()

    // operator lama langsung keluar, nama pilihan control room sudah terpilih
    const chosen = tablet.locator('button[aria-pressed="true"]').filter({ hasText: 'Dipilih control room' })
    await expect(chosen).toContainText(name)
    for (const d of '1234') await tablet.getByRole('button', { name: d, exact: true }).click()
    // formulir P2H sesi baru, bukan sisa sesi sebelumnya yang sudah selesai
    await submitP2h(tablet)
    await expect(panel.getByText(`Menunggu login: ${name}`)).toBeHidden()
    await expect(panel.getByText(name)).toBeVisible()
  } finally {
    await releaseTablet(tablet)
    await ctx.close()
  }
})
