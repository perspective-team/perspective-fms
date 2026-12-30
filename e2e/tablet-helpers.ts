import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { type APIRequestContext, expect, type Locator, type Page, request } from '@playwright/test'
import { BASE_URL, E2E_SITE, s } from './helpers'

// Helper bersama spec tablet: pairing unit, masuk dengan PIN, kirim P2H, baca state tablet.
const { password_demo } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../data/master/users.json'), 'utf8'),
) as { password_demo: string }

export const PASSWORD = password_demo

export type Lang = 'id' | 'en'

const TEXT = {
  id: {
    pairTitle: 'Pasang tablet ke unit',
    allSafe: 'Semua aman',
    sendP2h: 'Kirim P2H',
    yes: 'Ya',
    no: 'Tidak',
    honest: 'Saya menjawab dengan jujur',
    send: 'Kirim',
    close: 'Tutup',
    qr: 'QR P2H',
    fit: [
      'Apakah anda tidur 6 jam atau lebih?',
      'Apakah anda sedang minum obat?',
      'Apakah anda sedang ada permasalahan?',
      'Apakah anda siap bekerja?',
    ],
  },
  en: {
    pairTitle: 'Pair tablet with unit',
    allSafe: 'All safe',
    sendP2h: 'Send P2H',
    yes: 'Yes',
    no: 'No',
    honest: 'I answered honestly',
    send: 'Send',
    close: 'Close',
    qr: 'P2H QR',
    fit: [
      'Did you sleep 6 hours or more?',
      'Are you taking any medication?',
      'Are you dealing with any personal problem?',
      'Are you ready to work?',
    ],
  },
} as const

/** Form bugar selamat setelah P2H lolos: semua jawaban aman (tanpa alert), centang jujur, kirim. */
export async function submitFitCheck(page: Page, lang: Lang = 'id'): Promise<void> {
  const t = TEXT[lang]
  // urutan form: tidur Ya, obat Tidak, masalah Tidak, siap Ya
  const safe = [t.yes, t.no, t.no, t.yes]
  for (const [i, q] of t.fit.entries()) {
    await page
      .getByRole('group', { name: q })
      .getByRole('button', { name: safe[i], exact: true })
      .click({ timeout: 30_000 })
  }
  await page.getByLabel(t.honest).check()
  await page.getByRole('button', { name: t.send, exact: true }).click()
}

/** Buka /tablet, pilih unit, masuk sebagai operator pertama (PIN 1234). Berhenti di layar P2H. */
export async function pairAndLogin(
  page: Page,
  unit: string,
  lang: Lang = 'id',
  site = E2E_SITE,
): Promise<void> {
  const t = TEXT[lang]
  if (lang === 'en') await page.context().addCookies([{ name: 'fms_lang', value: 'en', url: BASE_URL }])
  await page.goto(s('/tablet', site))
  await expect(page.getByText(t.pairTitle)).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: new RegExp(unit) }).click()
  await page
    .locator('button[aria-pressed]')
    .filter({ hasText: /operator/i })
    .first()
    .click()
  for (const d of '1234') await page.getByRole('button', { name: d, exact: true }).click()
}

let approver: Promise<APIRequestContext> | null = null
/** Control room (admin) lewat API, dengan cookie sendiri supaya sesi halaman tes tidak berubah. */
export function controlRoom(): Promise<APIRequestContext> {
  approver ??= request.newContext({ baseURL: BASE_URL }).then(async (api) => {
    const res = await api.post('/api/auth/login', { data: { username: 'admin', password: PASSWORD } })
    expect(res.ok(), `login admin ${res.status()}`).toBeTruthy()
    return api
  })
  return approver
}

/** Tutup lembar QR. Popup broadcast bisa muncul kapan saja di atasnya, jadi diakui dulu lalu dicoba lagi. */
export async function closeQr(page: Page, button: Locator): Promise<void> {
  await expect(async () => {
    await dismissBanners(page)
    await button.click({ timeout: 2_000 })
  }).toPass({ timeout: 30_000 })
}

/** Setujui P2H yang menunggu dari tablet ini, lalu tutup QR yang terbuka sendiri. */
export async function approveP2h(page: Page, lang: Lang = 'id', site = E2E_SITE): Promise<void> {
  const t = TEXT[lang]
  // form bugar yang baru dikirim harus sudah tersimpan
  await expect(async () => {
    const state = await (await page.context().request.get(s('/api/tablet/state', site))).json()
    const res = await (await controlRoom()).post(s('/api/p2h/approve', site), {
      data: { ids: [state.data.p2h.approval.id] },
    })
    expect(res.ok(), await res.text()).toBeTruthy()
  }).toPass({ timeout: 20_000 })
  const qr = page.getByRole('dialog', { name: t.qr })
  await expect(qr).toBeVisible({ timeout: 30_000 })
  await closeQr(page, qr.getByRole('button', { name: t.close }))
}

/**
 * P2H semua aman, HM awal = HM terakhir unit dibulatkan ke atas, kirim, lalu form bugar selamat aman, lalu disetujui.
 * Mengembalikan HM awal.
 */
export async function submitP2h(page: Page, lang: Lang = 'id', site = E2E_SITE): Promise<number> {
  const t = TEXT[lang]
  await page.getByRole('button', { name: t.allSafe }).click()
  // HM awal wajib dan tidak boleh di bawah HM terakhir unit: pakai petunjuk dari state tablet
  const lastHm = await page.evaluate(
    async (url) => {
      const r = await fetch(url)
      return r.ok ? ((await r.json()).data?.p2h?.lastHm ?? 0) : 0
    },
    s('/api/tablet/state', site),
  )
  const start = Math.ceil(lastHm)
  await page.locator('#p2h-hm').fill(String(start))
  await page.getByRole('button', { name: t.sendP2h, exact: true }).click()
  await submitFitCheck(page, lang)
  await approveP2h(page, lang, site)
  return start
}

/** Login + P2H aman dan disetujui (unit jadi Standby S06, kartu Arahan penugasan tampil). Mengembalikan HM awal. */
export async function startTabletShift(page: Page, unit: string, lang: Lang = 'id'): Promise<number> {
  await pairAndLogin(page, unit, lang)
  return submitP2h(page, lang)
}

// biome-ignore lint/suspicious/noExplicitAny: isi state tablet dibaca bebas di tes
export type TabletStateJson = any

/** State tablet sesi halaman ini (`/api/tablet/state`). */
export async function tabletState(page: Page): Promise<TabletStateJson> {
  const res = await page.context().request.get(s('/api/tablet/state'))
  expect(res.ok(), `state tablet ${res.status()}`).toBeTruthy()
  return (await res.json()).data
}

/** Tunggu status live unit (dan alasannya kalau diberikan), maksimal 30 detik. */
export async function waitLive(page: Page, st: string, rs?: string | null): Promise<TabletStateJson> {
  let last: TabletStateJson = null
  await expect
    .poll(
      async () => {
        last = await tabletState(page)
        const ok = last.live?.st === st && (rs === undefined || (last.live?.rs ?? null) === rs)
        return ok ? 'ok' : `${last.live?.st}/${last.live?.rs}`
      },
      { timeout: 30_000, intervals: [500, 1000] },
    )
    .toBe('ok')
  return last
}

/** Tunggu layar utama tablet (tombol Shift selesai di bar atas ada) lalu akui banner broadcast lama (isinya teks bebas dispatcher). */
export async function waitTabletMain(page: Page, endShiftLabel: string) {
  await expect(page.getByRole('button', { name: new RegExp(`^${endShiftLabel}`) })).toBeVisible({
    timeout: 30_000,
  })
  await dismissBanners(page)
}

/** Akui semua banner/pesan "Mengerti" yang sedang tampil (bisa datang kapan saja dari data live). */
export async function dismissBanners(page: Page) {
  const ack = page.getByRole('button', { name: /^(Mengerti|Understood)$/ }).first()
  for (let i = 0; i < 10 && (await ack.isVisible()); i++) {
    await ack.click().catch(() => {})
    await page.waitForTimeout(250)
  }
}

/** Tutup sesi tablet lewat jalur teknis (tahan unit). Aman dipanggil walau sesi sudah tutup. */
export async function releaseTablet(page: Page) {
  await page
    .context()
    .request.post(s('/api/tablet/logout'))
    .catch(() => {})
}
