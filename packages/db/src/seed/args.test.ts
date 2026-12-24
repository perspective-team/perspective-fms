import { describe, expect, it } from 'vitest'
import { parseSeedCommand } from './args'

const USER = ['user', '--username=dev', '--role=developer', '--name=Developer']

describe('parseSeedCommand', () => {
  it('tanpa argumen: seed penuh', () => {
    expect(parseSeedCommand([])).toEqual({ cmd: 'seed', only: null })
  })

  it('--only=master', () => {
    expect(parseSeedCommand(['--only=master'])).toEqual({ cmd: 'seed', only: 'master' })
  })

  it('--only tidak dikenal ditolak', () => {
    expect(() => parseSeedCommand(['--only=xyz'])).toThrow()
  })

  it('user lengkap', () => {
    expect(parseSeedCommand(USER)).toEqual({
      cmd: 'user',
      username: 'dev',
      role: 'developer',
      name: 'Developer',
      title: null,
      site: null,
      same: false,
    })
  })

  it('--same cuma tanpa nilai, dan cuma untuk user', () => {
    expect(parseSeedCommand([...USER, '--same'])).toMatchObject({ same: true })
    expect(() => parseSeedCommand([...USER, '--same=0'])).toThrow(/--same/)
    expect(() => parseSeedCommand(['--same'])).toThrow(/--same/)
  })

  it('user dengan --site; kosong sama dengan tidak diisi', () => {
    expect(parseSeedCommand([...USER, '--site=wbn'])).toMatchObject({ site: 'wbn' })
    expect(parseSeedCommand([...USER, '--site='])).toMatchObject({ site: null })
  })

  it('--site tanpa subcommand user ditolak', () => {
    expect(() => parseSeedCommand(['--site=wbn'])).toThrow(/--site/)
  })

  it('user dengan title berspasi', () => {
    const c = parseSeedCommand([...USER, '--title=Developer sistem'])
    expect(c).toMatchObject({ cmd: 'user', title: 'Developer sistem' })
  })

  it('user tanpa role ditolak', () => {
    expect(() => parseSeedCommand(['user', '--username=dev'])).toThrow(/--role/)
  })

  it('subcommand salah ketik ditolak', () => {
    expect(() => parseSeedCommand(['usr'])).toThrow(/Perintah tidak dikenal: usr/)
  })

  it('opsi user tanpa subcommand tidak jatuh ke seed penuh', () => {
    expect(() => parseSeedCommand(['--username=dev'])).toThrow()
  })

  it('opsi tidak dikenal di user ditolak', () => {
    expect(() => parseSeedCommand([...USER, '--bogus=1'])).toThrow()
  })
})
