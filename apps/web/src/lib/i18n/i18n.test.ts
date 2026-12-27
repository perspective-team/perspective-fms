import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SHIFT_PLAN_MESSAGES, setLocaleResolver } from '@fms/domain'
import { ACCESS_CATALOG, MATERIAL_MSG, ROLE_NAMES } from '@fms/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { P2H_SECTIONS } from '../p2h'
import { EN, EN_DATA } from './en'
import {
  localeFromCookieHeader,
  localizeData,
  localized,
  parseLocale,
  tr,
  translate,
  translateData,
} from './index'

const SRC = join(import.meta.dirname, '../..')

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) sources(p, out)
    else if (/\.tsx?$/.test(e.name) && !e.name.includes('.test.')) out.push(p)
  }
  return out
}

describe('kamus', () => {
  afterEach(() => setLocaleResolver(() => 'id'))

  it('default Indonesia, Inggris dari kamus, argumen terisi', () => {
    expect(parseLocale(undefined)).toBe('id')
    expect(parseLocale('fr')).toBe('id')
    expect(localeFromCookieHeader('a=1; fms_lang=en')).toBe('en')
    expect(translate('id', 'Perintah terkirim ke {0}', 'DT-208')).toBe('Perintah terkirim ke DT-208')
    expect(translate('en', 'Perintah terkirim ke {0}', 'DT-208')).toBe('Order sent to DT-208')
    expect(translate('en', 'Teks baru')).toBe('Teks baru')
  })

  it('kunci berkonteks: Indonesia tanpa akhiran, Inggris beda dari homonimnya', () => {
    expect(translate('id', 'Kembali|nav')).toBe('Kembali')
    expect(translate('en', 'Kembali|nav')).toBe('Back')
    expect(translate('en', 'Kembali')).toBe('Returning')
    expect(translate('id', 'Teks|baru')).toBe('Teks')
    expect(translate('en', '{0} rit|one', 1)).toBe('1 trip')
    expect(translate('id', '{0} rit|one', 1)).toBe('1 rit')
  })

  it('localized membaca bahasa saat diakses, bukan saat dimuat', () => {
    const map = localized({ a: 'Simpan', nested: [{ label: 'Batal', key: 'x' }] })
    expect(map.a).toBe('Simpan')
    setLocaleResolver(() => 'en')
    expect(map.a).toBe('Save')
    expect(map.nested[0]?.label).toBe('Cancel')
    expect(map.nested[0]?.key).toBe('x')
    expect(tr('Simpan')).toBe('Save')
  })

  it('data worker & lokasi diterjemahkan, nama tempat dan teks bebas tetap', () => {
    expect(translateData('Overspeed DT-103: 52 km/jam di batas 40')).toBe(
      'Overspeed DT-103: 52 km/h at limit 40',
    )
    expect(translateData('HR-01 KM 5,0 (dekat J2)')).toBe('HR-01 KM 5.0 (near J2)')
    expect(translateData('1,2 km dari Pit Utara')).toBe('1.2 km from Pit Utara')
    expect(translateData('Selisih BBM DT-106: 18,8%')).toBe('Fuel difference DT-106: 18.8%')
    expect(translateData('Selisih fuel DT-106: 18,8%')).toBe('Fuel difference DT-106: 18.8%')
    expect(translateData('Ban pecah / bocor')).toBe(EN_DATA['Ban pecah / bocor'])
    expect(translateData('Pit Utara')).toBe('Pit Utara')
    expect(
      translateData('P2H tidak lolos (1 poin): Tidak ada kebocoran angin saat mesin hidup (rusak)'),
    ).toBe('P2H failed (1 item): No air leaks with the engine running (rusak)')
    expect(
      translateData(
        'P2H tidak lolos (2 poin): Drain compressor tank (tangki udara) (macet); Fungsi AC (tidak dingin)',
      ),
    ).toBe(
      `P2H failed (2 items): ${EN['Drain compressor tank (tangki udara)']} (macet); ${EN['Fungsi AC']} (tidak dingin)`,
    )
    expect(translateData('tolong cek ban')).toBe('tolong cek ban')
    expect(
      translateData('Status unit diubah control room menjadi Standby, Hujan. Catatan: tunggu info'),
    ).toBe('The control room changed the unit status to Standby, Rain. Note: tunggu info')
    expect(translateData('Status unit diubah control room menjadi Operasi.')).toBe(
      'The control room changed the unit status to Operating.',
    )
    expect(
      translateData('Control room memilih Budi Santoso untuk unit ini. Masuk dengan PIN lalu isi P2H.'),
    ).toBe('The control room chose Budi Santoso for this unit. Log in with your PIN, then fill in the P2H.')
    expect(translateData('DT-103 bergerak saat Standby')).toBe('DT-103 is moving while on Standby')
    expect(
      translateData(
        'Pindahkan DT-208 & DT-209 dari Fleet EX-02 ke Fleet EX-04. Antri Fleet EX-02 6,5 jadi 0,9 mnt/rit, produksi naik ~99 BCM/jam.',
      ),
    ).toBe(
      'Move DT-208 & DT-209 from Fleet EX-02 to Fleet EX-04. Queue at Fleet EX-02 6.5 to 0.9 min/trip, production up about 99 BCM/h.',
    )
  })

  it('keterangan P2H tidak lolos tidak pernah mencetak "undefined", semua label punya terjemahan', () => {
    for (const s of P2H_SECTIONS)
      for (const i of s.items) {
        const out = translateData(`P2H tidak lolos (1 poin): ${i.label} (rusak)`)
        expect(out).not.toContain('undefined')
        expect(out).toBe(`P2H failed (1 item): ${EN[i.label]} (rusak)`)
      }
    // bagian yang bukan label P2H (ketikan operator) dibiarkan apa adanya
    expect(translateData('P2H tidak lolos (1 poin): Poin baru tanpa terjemahan (rusak)')).toBe(
      'P2H failed (1 item): Poin baru tanpa terjemahan (rusak)',
    )
  })

  it('localizeData menelusuri payload hanya di mode Inggris', () => {
    const payload = { alerts: [{ title: 'Sinyal DT-302 hilang', at: 5 }] }
    expect(localizeData(payload)).toBe(payload)
    setLocaleResolver(() => 'en')
    expect(localizeData(payload).alerts[0]?.title).toBe('Signal lost on DT-302')
  })

  it('teks skenario Demo Panel punya terjemahan', () => {
    const file = join(SRC, '../../../data/master/demo-scenarios.json')
    const { scenarios } = JSON.parse(readFileSync(file, 'utf8')) as { scenarios: Record<string, unknown>[] }
    const missing = scenarios
      .flatMap((s) => [s.title, s.summary, s.talking_point])
      .filter((t): t is string => typeof t === 'string' && !(t in EN_DATA))
    expect(missing).toEqual([])
  })

  it('katalog hak akses dan nama role punya terjemahan', () => {
    const texts = [...ACCESS_CATALOG.flatMap((c) => [c.label, c.description]), ...Object.values(ROLE_NAMES)]
    expect(texts.filter((t) => !(t in EN))).toEqual([])
  })

  it('pesan rencana jam shift ada di kamus', () => {
    expect(Object.values(SHIFT_PLAN_MESSAGES).filter((m) => !(m in EN))).toEqual([])
  })

  it('pesan validasi material ada di kamus', () => {
    expect(Object.values(MATERIAL_MSG).filter((m) => !(m in EN))).toEqual([])
  })

  it('semua kunci kamus tanpa dash terlarang dan placeholder cocok', () => {
    for (const [id, en] of Object.entries(EN)) {
      expect(en, id).not.toMatch(/[–—]/)
      const holes = (s: string) => (s.match(/\{[^}]+\}/g) ?? []).sort().join()
      expect(holes(en), id).toBe(holes(id))
    }
  })

  it('setiap tr() literal ada di kamus', () => {
    const missing = new Set<string>()
    for (const f of sources(SRC)) {
      if (f.includes('/i18n/')) continue
      const code = readFileSync(f, 'utf8')
      for (const m of code.matchAll(/\btr\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        const key = (m[1] as string).replace(/\\'/g, "'")
        if (!(key in EN)) missing.add(key)
      }
    }
    expect([...missing]).toEqual([])
  })

  it('teks JSX Indonesia tidak tertinggal tanpa tr()', () => {
    const left: string[] = []
    const words = /\b(yang|dan|Belum|Tidak|Simpan|Pilih|Kirim|Hapus|Semua|Gagal|Memuat|Tutup|Cari)\b/
    for (const f of sources(SRC)) {
      if (!f.endsWith('.tsx')) continue
      for (const m of readFileSync(f, 'utf8').matchAll(/>\s*([^<>{}\n=]*[A-Za-z]{3}[^<>{}\n=]*)\s*</g)) {
        if (words.test(m[1] as string)) left.push(`${f.replace(SRC, '')}: ${m[1]}`)
      }
    }
    expect(left).toEqual([])
  })
})
