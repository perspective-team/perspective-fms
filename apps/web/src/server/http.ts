import 'server-only'
import { AsyncLocalStorage } from 'node:async_hooks'
import { currentLocale } from '@fms/domain'
import { NextResponse } from 'next/server'
import { ZodError, z } from 'zod'
import { tr } from '@/lib/i18n'
import { requestLocale, runWithLocale } from './i18n'
import { logger } from './logger'
import { syncShiftSchedule } from './shift-schedule'
import { requestSite, runWithSite, SiteNotFoundError } from './site-context'

// pesan validasi bawaan Zod dalam Bahasa Indonesia
z.config(z.locales.id())

/** Error bisnis dengan kode & HTTP status. Pesan Bahasa Indonesia, ada saran tindakan. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** field tambahan di objek `error` (mis. `missing` untuk potongan upload yang kurang) */
    readonly extra?: Record<string, unknown>,
  ) {
    super(message)
  }
}

export const Errors = {
  unauthorized: () => new AppError(401, 'UNAUTHORIZED', tr('Sesi berakhir. Silakan masuk lagi.')),
  forbidden: () =>
    new AppError(
      403,
      'FORBIDDEN',
      tr('Akun ini tidak punya akses ke fitur tersebut. Minta admin menambah akses.'),
    ),
  passwordChangeRequired: () =>
    new AppError(403, 'PASSWORD_CHANGE_REQUIRED', tr('Password harus diganti dulu. Buka halaman utama.')),
  readOnly: () =>
    new AppError(
      403,
      'FORBIDDEN',
      tr('Role Owner hanya bisa melihat. Minta admin kalau ada data yang perlu diubah.'),
    ),
  notFound: (what: string) =>
    new AppError(404, 'NOT_FOUND', tr('{0} tidak ditemukan. Muat ulang halaman lalu coba lagi.', what)),
  badRequest: (message: string) => new AppError(400, 'BAD_REQUEST', message),
  conflict: (message: string) => new AppError(409, 'CONFLICT', message),
}

export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ data }, { status })
}

export function fail(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json({ error: { ...extra, code, message } }, { status })
}

/** Pesan buatan sendiri ada di kamus. Pesan bawaan Zod selalu Indonesia, jadi di mode Inggris dibuat ulang. */
function zodMessage(issue: z.core.$ZodIssue): string {
  const custom = tr(issue.message)
  if (custom !== issue.message || currentLocale() === 'id') return custom
  return z.locales.en().localeError(issue as never) as string
}

/** Ubah error apa pun jadi respon `{ error }` yang konsisten. */
export function toErrorResponse(err: unknown): NextResponse {
  if (err instanceof SiteNotFoundError) return toErrorResponse(Errors.notFound(tr('Site')))
  if (err instanceof AppError) return fail(err.status, err.code, err.message, err.extra)
  if (err instanceof ZodError) {
    const first = err.issues[0]
    const where = first?.path.length ? ` (${first.path.join('.')})` : ''
    return fail(
      400,
      'VALIDATION',
      tr(
        'Data yang dikirim tidak valid{0}: {1}.',
        where,
        first ? zodMessage(first).replace(/\.$/, '') : tr('cek isian'),
      ),
    )
  }
  logger.error({ err }, 'unhandled error')
  return fail(
    500,
    'INTERNAL',
    tr('Terjadi kesalahan di server. Coba lagi sebentar lagi, kalau masih gagal hubungi admin.'),
  )
}

// globalThis: Next bisa memuat modul ini lebih dari sekali dalam satu proses (sama dengan server/i18n.ts)
const holder = globalThis as typeof globalThis & { __fmsMethodStore?: AsyncLocalStorage<string | undefined> }
holder.__fmsMethodStore ??= new AsyncLocalStorage<string | undefined>()
const methodStore = holder.__fmsMethodStore

/** Request ini cuma membaca. Di luar `handle()`/`handleGlobal()` methodnya tidak diketahui: dianggap menulis. */
export function isReadRequest(): boolean {
  const method = methodStore.getStore()
  return method === 'GET' || method === 'HEAD'
}

/** Bungkus handler route tanpa site (login, merek): konteks bahasa dan method, semua error jadi respon JSON yang rapi. */
export function handleGlobal<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    // Next selalu mengirim request sebagai argumen pertama
    const method = (args[0] as Request | undefined)?.method
    return runWithLocale(await requestLocale(), () =>
      methodStore.run(method, async () => {
        try {
          return await fn(...args)
        } catch (err) {
          return toErrorResponse(err)
        }
      }),
    )
  }
}

/**
 * Seperti [handleGlobal], di dalam konteks site request ini (tanpa site yang sah: 404). Jadwal shift disinkronkan
 * dulu (`shiftAt`/`shiftByDate` di handler memakai nilai terbaru).
 */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return handleGlobal(async (...args: A) =>
    runWithSite(await requestSite(), async () => {
      await syncShiftSchedule()
      return fn(...args)
    }),
  )
}

/** Baca body JSON lalu validasi. Body rusak dianggap 400. */
export async function parseJson<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    throw Errors.badRequest(tr('Body permintaan bukan JSON yang valid.'))
  }
  return schema.parse(raw)
}

/** Seperti [parseJson], tapi body kosong dibaca sebagai `{}` (endpoint yang dulu dipanggil tanpa isi). */
export async function parseJsonOrEmpty<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  const text = await req.text()
  if (text.trim() === '') return schema.parse({})
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw Errors.badRequest(tr('Body permintaan bukan JSON yang valid.'))
  }
  return schema.parse(raw)
}
