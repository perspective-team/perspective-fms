import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeAllDb, coreDbUrl, getDb, siteDb, siteDbUrl } from './site-db'

afterEach(async () => {
  vi.unstubAllEnvs()
  await closeAllDb()
})

describe('siteDbUrl', () => {
  it('memakai akun dan password site itu', () => {
    const env = { FMS_DB_PASSWORD_MBMA: 'ab12', FMS_DB_PORT: '5434' } as unknown as NodeJS.ProcessEnv
    expect(siteDbUrl('mbma', env)).toBe(
      'postgres://fms_site_mbma:ab12@localhost:5434/fms_app?sslmode=disable',
    )
  })

  it('FMS_DB_PASSWORD cuma berlaku untuk FMS_SITE', () => {
    const env = { FMS_SITE: 'mbma', FMS_DB_PASSWORD: 'x' } as unknown as NodeJS.ProcessEnv
    expect(siteDbUrl('mbma', env)).toBe('postgres://fms_site_mbma:x@localhost:5433/fms_app?sslmode=disable')
    expect(() => siteDbUrl('wbn', env)).toThrow(/FMS_DB_PASSWORD_WBN/)
  })

  it('password dengan tanda khusus di-encode', () => {
    const env = { FMS_DB_PASSWORD_WBN: 'a@b/c' } as unknown as NodeJS.ProcessEnv
    expect(siteDbUrl('wbn', env)).toContain(':a%40b%2Fc@')
  })

  it.each(['x;drop', ''])('id site tidak sah ditolak: %j', (id) => {
    expect(() => siteDbUrl(id)).toThrow(/id site/i)
  })
})

describe('coreDbUrl', () => {
  it('host, port cadangan, dan nama database dari env; tanpa password ditolak', () => {
    const env = {
      FMS_DB_PASSWORD_CORE: 'c1',
      FMS_DB_HOST: 'db',
      FMS_DB_PORT: '',
      POSTGRES_PORT: '5440',
      FMS_DB_NAME: 'lain',
    } as unknown as NodeJS.ProcessEnv
    expect(coreDbUrl(env)).toBe('postgres://fms_core:c1@db:5440/lain?sslmode=disable')
    expect(() => coreDbUrl({} as NodeJS.ProcessEnv)).toThrow(/FMS_DB_PASSWORD_CORE.*make infra/)
  })
})

describe('pool', () => {
  it('getDb tanpa FMS_SITE melempar error', () => {
    vi.stubEnv('FMS_SITE', '')
    expect(() => getDb()).toThrow(/make infra/)
  })

  it('pool sama untuk site sama, beda untuk site beda, tetap sama sesudah modul dimuat ulang', async () => {
    vi.stubEnv('FMS_DB_PASSWORD_BKA', 'x')
    vi.stubEnv('FMS_DB_PASSWORD_WBN', 'x')
    const bka = siteDb('bka')
    expect(siteDb('bka')).toBe(bka)
    expect(siteDb('wbn')).not.toBe(bka)
    vi.resetModules()
    const again = await import('./site-db')
    expect(again.siteDb).not.toBe(siteDb)
    expect(again.siteDb('bka')).toBe(bka)
    await closeAllDb()
    expect(siteDb('bka')).not.toBe(bka)
  })
})
