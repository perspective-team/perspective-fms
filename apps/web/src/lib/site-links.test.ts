import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isGlobalPath } from './site-path'

const SRC = join(import.meta.dirname, '..')

/** Kode klien tanpa komentar. `app/api` dilewati: itu route server. */
const files = ['components', 'app', 'lib'].flatMap((dir) =>
  readdirSync(join(SRC, dir), { recursive: true, encoding: 'utf8' })
    .map((f) => `${dir}/${f}`)
    .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts') && !f.startsWith('app/api/'))
    .map((file) => ({ file, code: stripComments(readFileSync(join(SRC, file), 'utf8')) })),
)

function stripComments(code: string): string {
  return code.replace(/^\s*\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}|^\s*\/\/.*$/gm, '')
}

/** Alamat `/api` yang bukan argumen langsung `api()`, `post()` (tur demo), `sitePath()`, atau `path()` (useSitePath). */
function rawApi(code: string): string[] {
  return [...code.matchAll(/(['"`])(\/api\/[^'"`]*)/g)]
    .filter((m) => !/(?<![.\w$])(?:api|post|sitePath|path)(?:<[^()]*>)?\(\s*$/.test(code.slice(0, m.index)))
    .map((m) => m[2] as string)
    .filter((url) => !isGlobalPath(url))
}

/** `sitePath()` di atribut yang dirender: di server tanpa awalan, jadi beda dengan browser. */
function unsafeAttr(code: string): string[] {
  return [...code.matchAll(/\b(?:href|src)=\{(?:[^{}]|\{[^{}]*\}|\{)*?\bsitePath\(/g)].map((m) => m[0])
}

/** Alamat disimpan dulu, awalan dipasang pemakainya: `api()`, atau OperatorAvatar untuk foto. */
const PREFIXED_LATER = [
  'components/master/master-fields.ts: /api/master/',
  'components/operators/operator-dialog.tsx: /api/operators/',
  'lib/operator-photo.ts: /api/operators/',
  'lib/operator-photo.ts: /api/tablet/photo?',
  'lib/operator-photo.ts: /api/tablet/operators/',
]

const offenders = (bad: (code: string) => boolean, allowed: (file: string) => boolean) =>
  files.filter((f) => bad(f.code) && !allowed(f.file)).map((f) => f.file)

describe('semua alamat klien lewat helper site', () => {
  it('berkas klien terbaca', () => expect(files.length).toBeGreaterThan(200))

  it('next/link cuma di site-link.tsx', () => {
    expect(
      offenders(
        (c) => /['"]next\/link['"]/.test(c),
        (f) => f === 'components/site-link.tsx',
      ),
    ).toEqual([])
  })

  it('useRouter dan usePathname cuma di site-router.ts dan app/login', () => {
    expect(
      offenders(
        (c) => /\b(?:useRouter|usePathname)\b/.test(c),
        (f) => f === 'lib/site-router.ts' || f.startsWith('app/login/'),
      ),
    ).toEqual([])
  })

  it('alamat /api memakai api(), sitePath(), atau useSitePath()', () => {
    expect(
      files
        .filter((f) => !f.file.startsWith('app/login/'))
        .flatMap((f) => rawApi(f.code).map((url) => `${f.file}: ${url}`))
        .filter((s) => !PREFIXED_LATER.some((p) => s.startsWith(p))),
    ).toEqual([])
  })

  it('href dan src yang dirender memakai useSitePath(), bukan sitePath()', () => {
    expect(files.flatMap((f) => unsafeAttr(f.code).map((s) => `${f.file}: ${s}`))).toEqual([])
  })

  it('penjaga menangkap alamat mentah', () => {
    for (const code of [
      "fetch('/api/x')",
      'new EventSource("/api/stream")',
      '<a href="/api/x" download>',
      '<a href={`/api/x`}>',
      "{ type: 'geojson', data: '/api/map/layout' }",
      'tiles: [`/api/map/tiles/1`]',
      "const url = '/api/x'",
      "() => ('/api/x')",
      "foo.post('/api/x')",
      "foo.api<{ a: string }>('/api/x')",
      "other<{ a: string }>('/api/x')",
    ])
      expect(rawApi(code), code).toHaveLength(1)
    for (const code of [
      "api('/api/x')",
      "api<{ a: string }>(\n  '/api/x',\n)",
      "fetch(sitePath('/api/x'))",
      '<a href={path(`/api/x`)}>',
      "fetch('/api/auth/me')",
    ])
      expect(rawApi(code), code).toEqual([])
    for (const code of [
      "<img src={sitePath('/api/x')} />",
      "<img\n  src={\n    photo({ a }) ?? sitePath('/api/x')\n  }\n/>",
    ])
      expect(unsafeAttr(code), code).toHaveLength(1)
    expect(unsafeAttr("<a href={path('/api/x')} onClick={() => fetch(sitePath('/api/x'))}>")).toEqual([])
  })
})
