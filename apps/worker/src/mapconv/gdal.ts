/** Jalankan CLI GDAL dengan env terkunci (tanpa jaringan, tanpa file .aux.xml) dan batas waktu per langkah. */
import { execFile } from 'node:child_process'
import type { BasemapErrorCode } from '@fms/shared'

/** Gagal konversi dengan kode yang ditampilkan ke user (pesan + saran di web). */
export class MapconvError extends Error {
  constructor(
    readonly code: BasemapErrorCode,
    message: string = code,
  ) {
    super(message)
    this.name = 'MapconvError'
  }
}

const STEP_TIMEOUT_MS = 15 * 60_000

/**
 * Env minimal (bukan process.env: rahasia DB/Redis tidak ikut ke proses yang membaca file upload). File upload bisa
 * berisi URL /vsicurl/ atau referensi ke file lain: jaringan dimatikan, driver jaringan/indireksi dilewati, VRT
 * tidak boleh membaca file mentah, dan folder file tidak dipindai.
 */
const GDAL_ENV = {
  PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
  GDAL_PAM_ENABLED: 'NO',
  GDAL_CACHEMAX: '256',
  GDAL_NUM_THREADS: 'ALL_CPUS',
  CPL_VSIL_CURL_ALLOWED_EXTENSIONS: 'none',
  GDAL_HTTP_TIMEOUT: '1',
  GDAL_SKIP: 'WMS WMTS WCS HTTP DAAS EEDA EEDAI PLMOSAIC OGCAPI STACIT STACTA NGW ESRIC',
  GDAL_VRT_ENABLE_RAWRASTERBAND: 'NO',
  GDAL_DISABLE_READDIR_ON_OPEN: 'EMPTY_DIR',
}

/** Jalankan satu perintah GDAL, kembalikan stdout. Timeout = `MapconvError('TIMEOUT')`, exit bukan 0 = Error + stderr. */
export function runGdal(
  cmd: 'gdalinfo' | 'gdalwarp' | 'gdal_translate' | 'gdaladdo',
  args: string[],
  opts: { timeoutMs?: number } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      {
        env: GDAL_ENV,
        timeout: opts.timeoutMs ?? STEP_TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (!err) return resolve(stdout)
        if (err.killed) return reject(new MapconvError('TIMEOUT', `${cmd} lewat batas waktu`))
        // sinyal (mis. SIGKILL dari OOM killer) ikut di pesan, tercatat di log processJob
        const sig = err.signal ? ` (sinyal ${err.signal})` : ''
        reject(new Error(`${cmd} gagal${sig}: ${stderr.trim() || err.message}`))
      },
    )
  })
}
