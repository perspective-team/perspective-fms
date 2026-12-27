import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RESERVED_SITE_IDS, SITE_ID_RE } from './site-id'
import { SITE_PROFILES } from './site-profile'

const WEB = join(import.meta.dirname, '../../../apps/web')

describe('id site', () => {
  it('semua profil site punya id yang sah dan tidak terlarang', () => {
    for (const id of SITE_PROFILES) {
      expect(id).toMatch(SITE_ID_RE)
      expect(RESERVED_SITE_IDS).not.toContain(id)
    }
  })

  it('semua folder halaman masuk daftar terlarang', () => {
    const folders = ['src/app', 'src/app/(app)', 'public'].flatMap((dir) =>
      readdirSync(join(WEB, dir), { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith('('))
        .map((e) => e.name),
    )
    expect(folders).toContain('live')
    expect(folders.filter((f) => !RESERVED_SITE_IDS.includes(f))).toEqual([])
  })

  it('bentuk berkas terbaca bash: satu id per baris', () => {
    const source = readFileSync(join(import.meta.dirname, 'site-id.ts'), 'utf8')
    for (const id of RESERVED_SITE_IDS) expect(source).toContain(`\n  '${id}',\n`)
    expect(source).toMatch(/^export const SITE_ID_RE = \/.+\/$/m)
  })
})
