// Benchmark konversi peta besar (bukan tes otomatis): satu file, cetak waktu dan hasil. Dibundle dan dijalankan
// oleh scripts/bench-mapconv.sh di image `fms-mapconv-test`.
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { convert } from '../apps/worker/src/mapconv/convert'

const [file, kind] = process.argv.slice(2) as [string, 'pdf' | 'tiff']
const dir = mkdtempSync('/tmp/bench-')
const t0 = Date.now()
const res = await convert(file, join(dir, 'out.mbtiles'), dir, kind, (step, ms) =>
  console.log(JSON.stringify({ step, seconds: ms / 1000 })),
)
console.log(JSON.stringify({ file, kind, seconds: (Date.now() - t0) / 1000, ...res }))
