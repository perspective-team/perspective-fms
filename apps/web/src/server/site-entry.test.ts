// Penjaga: tiap pintu masuk server memasang site, dan tidak ada nilai per proses baru yang bisa tertukar antar site.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = new URL('..', import.meta.url).pathname

function files(dir: string): string[] {
  return readdirSync(join(SRC, dir), { recursive: true, encoding: 'utf8' })
    .map((f) => `${dir}/${f}`)
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
}
const read = (f: string) => readFileSync(join(SRC, f), 'utf8')

/** Modul server yang tidak membaca site. */
const NO_SITE = new Set([
  '@/server/i18n',
  '@/server/env',
  '@/server/logger',
  '@/server/modules/brand/brand.service',
])

/** Modul yang diimpor nilainya, bukan cuma tipenya. */
function valueImports(src: string): string[] {
  const statics = [...src.matchAll(/^import\s+(?!type\s)[^'"]*?from\s+'([^']+)'/gm)]
  const dynamics = [...src.matchAll(/await import\('([^']+)'\)/g)]
  return [...statics, ...dynamics].map((m) => m[1] ?? '')
}

const needsSite = (mod: string) =>
  (mod.startsWith('@/server/') && !NO_SITE.has(mod)) ||
  mod === '@fms/shared/config' ||
  mod === '@fms/shared/master'

describe('pintu masuk memasang site', () => {
  /** Route global: cuma membaca core dan merek, tidak pernah berawalan site. */
  const GLOBAL = [
    'app/api/auth/login/route.ts',
    'app/api/auth/logout/route.ts',
    'app/api/auth/me/route.ts',
    'app/api/auth/password/route.ts',
    'app/api/brand/[file]/route.ts',
    'app/api/sites/route.ts',
    'app/api/sites/tv/route.ts',
    'app/api/users/[id]/global-role/route.ts',
    'app/api/users/[id]/password/route.ts',
    'app/api/users/[id]/sites/[siteId]/route.ts',
    'app/api/users/[id]/status/route.ts',
    'app/api/users/route.ts',
  ]

  it('handleGlobal() cuma di route global', () => {
    expect(
      files('app/api')
        .filter((f) => read(f).includes('handleGlobal('))
        .sort(),
    ).toEqual(GLOBAL)
  })

  it('tiap route API lewat handle() atau runWithSite()', () => {
    const routes = files('app/api').filter(
      (f) => f.endsWith('/route.ts') && f !== 'app/api/health/route.ts' && !GLOBAL.includes(f),
    )
    expect(routes.length).toBeGreaterThan(50)
    expect(routes.filter((f) => !/= handle\(|runWithSite\(/.test(read(f)))).toEqual([])
  })

  // semua baris `export` diperiksa, bukan cuma yang menyebut method: `export * from` dan `export {` tidak menyebutnya
  it('route cuma mengekspor setelan Next dan method `= handle(` atau `= handleGlobal(`, kecuali health dan tile', () => {
    const allowed = /^export const (?:(?:dynamic|runtime) = '|[A-Z]+ = handle(?:Global)?\()/
    const bare = files('app/api').filter(
      (f) =>
        f.endsWith('/route.ts') && (read(f).match(/^export\b.*/gm) ?? []).some((line) => !allowed.test(line)),
    )
    expect(bare.sort()).toEqual(['app/api/health/route.ts', 'app/api/map/tiles/[id]/[z]/[x]/[y]/route.ts'])
  })

  /** Halaman tanpa site: cuma membaca core. Manifest tanpa site membuka alamat tablet lama. */
  const WITHOUT_SITE = [
    'app/(core)/layout.tsx',
    'app/(core)/sites/page.tsx',
    'app/(core)/users/page.tsx',
    'app/login/page.tsx',
    'app/manifest.ts',
    'app/page.tsx',
    'app/password/page.tsx',
    'app/tv/page.tsx',
  ]

  it('tiap server component yang membaca data site memanggil applyRequestSite()', () => {
    const comps = [...files('app'), ...files('components')].filter(
      (f) => !f.endsWith('/route.ts') && valueImports(read(f)).some(needsSite),
    )
    expect(comps).toContain('app/(app)/layout.tsx')
    expect(comps.filter((f) => !/(?:applyRequest|enter)Site\(/.test(read(f))).sort()).toEqual(WITHOUT_SITE)
  })

  it('di app/(app) selalu enterSite(): applyRequestSite() tidak mengecek akses akun', () => {
    expect(files('app/(app)').filter((f) => read(f).includes('applyRequestSite('))).toEqual([])
  })

  it('tiap layout dan halaman di app/(core) mengecek akunnya sendiri lewat pageAccount()', () => {
    const own = files('app/(core)').filter((f) => /\/(?:page|layout)\.tsx$/.test(f))
    expect(own).toContain('app/(core)/users/page.tsx')
    expect(own.filter((f) => !read(f).includes('await pageAccount()'))).toEqual([])
  })
})

describe('nilai per proses di server', () => {
  const ALLOWED = [
    'server/auth/access.ts',
    'server/core-db.ts',
    'server/env.ts',
    'server/http.ts',
    'server/i18n.ts',
    'server/modules/auth/auth.service.ts',
    'server/modules/site-map/basemap.controller.ts',
    'server/modules/site-map/tiles.ts',
    'server/realtime/hub.ts',
    'server/redis.ts',
    'server/site-context.ts',
  ]

  it('cuma ada di daftar izin', () => {
    const found = files('server').filter(
      (f) =>
        !/\/test-[^/]+\.ts$/.test(f) &&
        /^(?:export )?(?:let |(?:const|var) [^\n]*(?:new (?:Weak)?Map\b|globalThis))/m.test(read(f)),
    )
    expect(found.filter((f) => !ALLOWED.includes(f))).toEqual([])
  })
})
