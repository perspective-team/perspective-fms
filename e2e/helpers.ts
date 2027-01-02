import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'

// `.env` root dimuat tanpa menimpa variabel yang sudah ada (cara sama dengan `loadRootEnv`).
const ENV_PATH = resolve(import.meta.dirname, '../.env')
if (existsSync(ENV_PATH)) {
  const before = { ...process.env }
  process.loadEnvFile(ENV_PATH)
  for (const [k, v] of Object.entries(before)) process.env[k] = v
}

export const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3200'

/** Site yang dites: `FMS_SITE` dari shell, bawaan bka. */
export const E2E_SITE = process.env.FMS_SITE || 'bka'

/** Alamat di site yang dites: `/api/units` jadi `/bka/api/units`. */
export const s = (path: string, site = E2E_SITE): string => `/${site}${path}`

export const { password_demo: PASSWORD } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../data/master/users.json'), 'utf8'),
) as { password_demo: string }

/** Password akun developer (tidak memakai password demo). Kosong = tes developer dilewati. */
export const DEVELOPER_PASSWORD = process.env.DEVELOPER_PASSWORD ?? ''

// Kata Indonesia yang tidak mungkin muncul di mode Inggris, kecuali nama tempat (Pit Utara dkk).
export const INDONESIAN =
  /\b(yang|dan|dari|untuk|Belum|Tidak|Simpan|Pilih|Kirim|Hapus|Semua|Gagal|Memuat|Tutup|Cari|Selesai|Terima|Laporan|Ringkasan|Pengaturan|Peta|Batubara|Ritase|Lokasi|Waktu|jam|mnt|dtk|hari|Buang|Antri|Bahasa)\b/

/**
 * Pilih opsi di `SearchSelect` (pengganti `selectOption` untuk `<select>` native): buka, ketik di kolom Cari, klik opsi.
 * `combobox` = tombol pemicu, misal `page.getByRole('combobox', { name: 'Unit' })`.
 */
export async function pickOption(combobox: Locator, label: string | RegExp): Promise<void> {
  const page = combobox.page()
  if (typeof label === 'string') {
    const search = page.getByRole('textbox', { name: /^(Cari|Search)$/ })
    // klik sebelum halaman selesai disiapkan React tidak membuka apa pun, jadi diulang sampai daftarnya terbuka
    await expect(async () => {
      if (!(await search.isVisible())) await combobox.click({ timeout: 5_000 })
      await expect(search).toBeVisible({ timeout: 2_000 })
    }).toPass()
    await search.fill(label)
  } else await combobox.click()
  await page.getByRole('option', { name: label, exact: typeof label === 'string' }).click()
  // daftar yang masih menutup (animasi) dikira daftar baru oleh pilihan berikutnya
  await expect(page.getByRole('textbox', { name: /^(Cari|Search)$/ })).toHaveCount(0)
}

/** Masuk lewat form login (bahasa Indonesia), tunggu sampai keluar dari `/login`. */
export async function login(page: Page, username: string, password: string = PASSWORD): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: /^(Masuk|Log in)$/ }).click()
  await expect(page).not.toHaveURL(/\/login/, { timeout: 60_000 })
}
