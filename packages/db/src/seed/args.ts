/**
 * Argumen `src/seed/run.ts`. Argumen yang tidak dikenal selalu ditolak supaya salah ketik
 * (mis. `usr`, atau opsi user tanpa subcommand) tidak jatuh ke seed penuh yang mengosongkan DB.
 */
export type SeedCommand =
  | { cmd: 'seed'; only: 'master' | null; quickLogin: boolean }
  | { cmd: 'haul' }
  | {
      cmd: 'user'
      username: string
      role: string
      name: string
      title: string | null
      site: string | null
      same: boolean
    }

export const SEED_USAGE = [
  'Cara pakai:',
  '  seed                 seed penuh (master, peta, histori)',
  '  seed --only=master   master + peta saja',
  '  seed --quick-login=on  sekaligus menyalakan Masuk cepat (akun demo); mematikan lewat Pengaturan',
  '  seed haul            isi kelompok internal/eksternal + plan bulanan yang masih kosong, data lain tetap',
  '  seed user --username=<id> --role=<role> --name="<nama>" [--title="<jabatan>"] [--site=<id>] [--same]',
  '                       buat atau perbarui satu akun, password dari env FMS_NEW_PASSWORD. --site kosong = FMS_SITE',
  '                       --same: username sudah dipakai di site lain dan orangnya memang sama',
].join('\n')

function fail(msg: string): never {
  throw new Error(`${msg}\n${SEED_USAGE}`)
}

function parseOptions(args: readonly string[], allowed: readonly string[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const a of args) {
    const m = /^--([a-z-]+)=(.*)$/s.exec(a)
    if (!m) fail(`Argumen tidak dikenal: ${a}`)
    const [, key, value] = m as unknown as [string, string, string]
    if (!allowed.includes(key)) fail(`Opsi tidak dikenal: --${key}`)
    out.set(key, value)
  }
  return out
}

export function parseSeedCommand(argv: readonly string[]): SeedCommand {
  const [first, ...rest] = argv
  if (first === 'user') {
    const o = parseOptions(
      rest.filter((a) => a !== '--same'),
      ['username', 'role', 'name', 'title', 'site'],
    )
    for (const k of ['username', 'role', 'name']) {
      if (!o.get(k)?.trim()) fail(`Opsi --${k} wajib diisi.`)
    }
    return {
      cmd: 'user',
      username: o.get('username') as string,
      role: o.get('role') as string,
      name: o.get('name') as string,
      title: o.get('title')?.trim() || null,
      site: o.get('site')?.trim() || null,
      same: rest.includes('--same'),
    }
  }
  if (first === 'haul') {
    if (rest.length > 0) fail(`Argumen tidak dikenal: ${rest[0]}`)
    return { cmd: 'haul' }
  }
  if (first !== undefined && !first.startsWith('--')) fail(`Perintah tidak dikenal: ${first}`)
  const o = parseOptions(argv, ['only', 'quick-login'])
  const only = o.get('only')
  if (only !== undefined && only !== 'master') fail(`Nilai --only tidak dikenal: ${only}`)
  const quickLogin = o.get('quick-login')
  if (quickLogin !== undefined && quickLogin !== 'on')
    fail(`Nilai --quick-login tidak dikenal: ${quickLogin}`)
  return { cmd: 'seed', only: only === 'master' ? 'master' : null, quickLogin: quickLogin === 'on' }
}
