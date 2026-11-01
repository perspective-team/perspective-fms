// Bundle worker/simulator jadi satu file JS untuk image produksi (docs/04-architecture.md bagian 10).
// Paket internal @fms/* (sumber TS) ikut di-bundle; dependency pihak ketiga langsung milik app tetap external
// dan dipasang lewat `pnpm deploy --prod`.
// pemakaian: node scripts/bundle-app.mjs apps/worker [entry.ts] [dist/out.js]
// (entry & output relatif terhadap folder app, default src/main.ts -> dist/main.js)
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'esbuild'

const appDir = resolve(process.argv[2] ?? '.')
const entry = process.argv[3] ?? 'src/main.ts'
const outfile = process.argv[4] ?? 'dist/main.js'
const pkg = JSON.parse(readFileSync(resolve(appDir, 'package.json'), 'utf8'))
const external = Object.keys(pkg.dependencies ?? {}).filter((d) => !d.startsWith('@fms/'))

await build({
  entryPoints: [resolve(appDir, entry)],
  outfile: resolve(appDir, outfile),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  sourcemap: true,
  external,
  // dependency CJS yang ikut di-bundle masih memanggil require()
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  logLevel: 'info',
})
