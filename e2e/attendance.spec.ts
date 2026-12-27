import { expect, type Page, test } from '@playwright/test'
import { BASE_URL, login, s } from './helpers'
import { releaseTablet, submitP2h, waitTabletMain } from './tablet-helpers'

// Kehadiran operator: layar control room (kartu, filter, cari, laci, Excel) dan alur tablet "Operator lain crew ini"
// yang langsung mengubah baris jadi Pindah unit lalu Pulang tanpa muat ulang.
// Screenshot ke output/screenshots/e2e-attendance-*.png untuk dicek mata.
const UNIT = 'DT-305'
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `output/screenshots/e2e-attendance-${name}.png` })

type Summary = {
  scheduled: number
  onTime: number
  late: number
  notYet: number
  absent: number
  offSchedule: number
}
type View = {
  shift: { date: string; code: string }
  summary: Summary
  rows: { operatorId: string; name: string }[]
}

const card = (page: Page, label: RegExp) =>
  page.getByRole('button', { name: label }).filter({ has: page.locator('.text-kpi') })

test.describe('kehadiran', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('layar: kartu, filter, cari, laci, Excel', async ({ page }) => {
    await login(page, 'dispatcher')
    const res = await page.request.get(s('/api/attendance'))
    expect(res.ok()).toBeTruthy()
    const view = (await res.json()).data as View

    await page.goto('/attendance')
    await expect(page.getByRole('heading', { name: 'Kehadiran', level: 1 })).toBeVisible()
    await expect(card(page, /^Terjadwal/).locator('.text-kpi')).toHaveText(String(view.summary.scheduled), {
      timeout: 20_000,
    })
    await expect(page.locator('tbody tr')).toHaveCount(view.summary.scheduled + view.summary.offSchedule)
    await shot(page, 'page-1280')

    // kartu menyaring tabel, chip bisa dihapus
    // kartu pertama yang angkanya > 0, dibaca dari layar (data layar bisa lebih baru dari panggilan API di atas;
    // sesudah demo reset semua operator simulasi login di tengah shift, jadi bisa saja semuanya Terlambat)
    const options = [
      { label: /^Tepat waktu/, status: /^Tepat waktu/ },
      { label: /^Terlambat/, status: /^Terlambat/ },
      { label: /^Belum\/Tidak hadir/, status: /^(Belum hadir|Tidak hadir)/ },
    ]
    let picked = options[2] as (typeof options)[number]
    for (const o of options) {
      const n = Number((await card(page, o.label).locator('.text-kpi').textContent()) ?? '0')
      if (n > 0) {
        picked = o
        break
      }
    }
    const filterCard = card(page, picked.label)
    await filterCard.click()
    await expect(filterCard).toHaveAttribute('aria-pressed', 'true')
    const chip = page.getByText(/^Filter: /)
    await expect(chip).toBeVisible()
    await expect(page.locator('tbody tr').first()).toBeVisible()
    const statuses = await page.locator('tbody tr td:nth-child(5)').allInnerTexts()
    expect(statuses.length).toBeGreaterThan(0)
    for (const s of statuses) expect(s).toMatch(picked.status)
    await shot(page, 'filter-1280')
    await page.getByRole('button', { name: /^Hapus filter / }).click()
    await expect(chip).toBeHidden()
    await expect(page.locator('tbody tr')).toHaveCount(view.summary.scheduled + view.summary.offSchedule)

    // cari nama baris pertama, buka laci
    const first = view.rows[0]
    if (!first) throw new Error('tidak ada baris kehadiran')
    await page.getByLabel('Cari nama atau NIK').fill(first.name)
    await expect(page.locator('tbody tr').first()).toContainText(first.name)
    await page.locator('tbody tr').first().click()
    const drawer = page.getByRole('dialog')
    await expect(drawer.getByRole('heading', { name: first.name })).toBeVisible({ timeout: 15_000 })
    await expect(drawer.getByText('Sesi di shift ini')).toBeVisible()
    await expect(
      drawer.getByText(/Belum login di shift ini|sampai|Masih bekerja|Pulang/).first(),
    ).toBeVisible()
    await shot(page, 'drawer-1280')
    await page.keyboard.press('Escape')

    const exp = await page.request.get(s(`/api/attendance/export?date=${view.shift.date}`))
    expect(exp.status()).toBe(200)
    expect(exp.headers()['content-disposition']).toMatch(/laporan-kehadiran-operator-\d{4}-\d{2}-\d{2}\.xlsx/)
  })

  test('tablet: operator lain crew ini pindah ke DT-305, control room ikut tanpa muat ulang', async ({
    page,
    browser,
  }) => {
    await login(page, 'dispatcher')
    const tabletCtx = await browser.newContext({ viewport: { width: 393, height: 852 }, baseURL: BASE_URL })
    const tablet = await tabletCtx.newPage()
    try {
      const roster = await tablet.request.get(s(`/api/tablet/roster?unit=${UNIT}`))
      expect(roster.ok()).toBeTruthy()
      const others = (await roster.json()).data.others as { id: string; name: string; unitId: string }[]
      // feedback 14 Nov: layar pilih operator memakai foto + NIK, jadi NIK ikut sebelum login (questions.md no. 5);
      // data simulator tetap tidak keluar
      for (const o of others) expect(Object.keys(o)).not.toContain('simProfile')
      // 60 menit sebelum ganti shift roster juga memuat crew shift berikutnya; login mereka dihitung shift itu,
      // jadi tidak muncul di Kehadiran shift sekarang. Pilih operator yang ada di tabel Kehadiran yang dibuka.
      const att = await page.request.get(s('/api/attendance'))
      expect(att.ok()).toBeTruthy()
      const inView = new Set(((await att.json()).data as View).rows.map((r) => r.operatorId))
      const target = others.find((o) => o.unitId.startsWith('DT-1') && inView.has(o.id))
      if (!target) throw new Error('tidak ada operator crew shift ini di DT-1xx')

      await page.goto('/attendance')
      // cocokkan sel Operator saja: keterangan baris lain bisa memuat nama ini ("Diganti {nama}")
      const row = page.locator('tbody tr').filter({ has: page.locator('th', { hasText: target.name }) })
      await expect(row).toBeVisible({ timeout: 20_000 })

      // tablet: pasang DT-305, cari 4 huruf pertama nama, pilih, PIN, P2H
      await tablet.goto(s('/tablet'))
      await expect(tablet.getByText('Pasang tablet ke unit')).toBeVisible({ timeout: 60_000 })
      await tablet.getByRole('button', { name: new RegExp(UNIT) }).click()
      await tablet.getByLabel('Operator lain crew ini').fill(target.name.slice(0, 4))
      const pick = tablet.getByRole('button', { name: new RegExp(target.name) })
      await expect(pick).toBeVisible()
      await expect(pick).toContainText(`Terjadwal di ${target.unitId}`)
      await shot(tablet, 'tablet-search-393')
      await pick.click()
      await expect(tablet.getByText(`Masukkan PIN ${target.name}`)).toBeVisible()
      for (const d of '1234') await tablet.getByRole('button', { name: d, exact: true }).click()
      const start = await submitP2h(tablet)

      // control room tanpa reload: Pindah unit + DT-305
      await expect(row).toContainText('Pindah unit', { timeout: 20_000 })
      await expect(row).toContainText(UNIT)
      await shot(page, 'moved-1280')

      // tablet: Shift selesai, HM akhir = HM awal
      await waitTabletMain(tablet, 'Shift selesai')
      await tablet.getByRole('button', { name: /^Shift selesai/ }).click()
      await tablet.getByRole('button', { name: 'Ya, isi HM akhir' }).click()
      const sheet = tablet.getByRole('dialog', { name: 'Shift selesai' })
      await sheet.locator('#shift-end-hm').fill(String(start))
      await sheet.getByRole('button', { name: 'Selesai shift' }).click()
      await expect(tablet.getByText(/^Terima kasih, /)).toBeVisible({ timeout: 15_000 })

      await expect(row).toContainText(/Pulang \d{2}[.:]\d{2}/, { timeout: 20_000 })
    } finally {
      await releaseTablet(tablet)
      await tabletCtx.close()
    }
  })

  test('tablet: hasil cari di 1280', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL: BASE_URL })
    const tablet = await ctx.newPage()
    try {
      const roster = await tablet.request.get(s(`/api/tablet/roster?unit=${UNIT}`))
      const others = (await roster.json()).data.others as { name: string }[]
      const name = others[0]?.name
      if (!name) throw new Error('daftar operator lain kosong')
      await tablet.goto(s('/tablet'))
      await expect(tablet.getByText('Pasang tablet ke unit')).toBeVisible({ timeout: 60_000 })
      await tablet.getByRole('button', { name: new RegExp(UNIT) }).click()
      await tablet.getByLabel('Operator lain crew ini').fill(name.slice(0, 4))
      await expect(tablet.getByRole('button', { name: new RegExp(name) })).toBeVisible()
      await shot(tablet, 'tablet-search-1280')
    } finally {
      await ctx.close()
    }
  })
})
