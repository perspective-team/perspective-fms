import 'server-only'
import { NextResponse } from 'next/server'
import { ZodError, z } from 'zod'
import { logger } from './logger'

// pesan validasi bawaan Zod dalam Bahasa Indonesia
z.config(z.locales.id())

/** Error bisnis dengan kode & HTTP status. Pesan Bahasa Indonesia, ada saran tindakan. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export const Errors = {
  unauthorized: () => new AppError(401, 'UNAUTHORIZED', 'Sesi berakhir. Silakan masuk lagi.'),
  forbidden: () =>
    new AppError(
      403,
      'FORBIDDEN',
      'Akun ini tidak punya akses ke fitur tersebut. Minta admin menambah akses.',
    ),
  notFound: (what: string) =>
    new AppError(404, 'NOT_FOUND', `${what} tidak ditemukan. Muat ulang halaman lalu coba lagi.`),
  badRequest: (message: string) => new AppError(400, 'BAD_REQUEST', message),
  conflict: (message: string) => new AppError(409, 'CONFLICT', message),
}

export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ data }, { status })
}

export function fail(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status })
}

/** Ubah error apa pun jadi respon `{ error }` yang konsisten. */
export function toErrorResponse(err: unknown): NextResponse {
  if (err instanceof AppError) return fail(err.status, err.code, err.message)
  if (err instanceof ZodError) {
    const first = err.issues[0]
    const where = first?.path.length ? ` (${first.path.join('.')})` : ''
    return fail(400, 'VALIDATION', `Data yang dikirim tidak valid${where}: ${first?.message ?? 'cek isian'}.`)
  }
  logger.error({ err }, 'unhandled error')
  return fail(
    500,
    'INTERNAL',
    'Terjadi kesalahan di server. Coba lagi sebentar lagi, kalau masih gagal hubungi admin.',
  )
}

/** Bungkus handler route: semua error jadi respon JSON yang rapi. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<NextResponse>) {
  return async (...args: A): Promise<NextResponse> => {
    try {
      return await fn(...args)
    } catch (err) {
      return toErrorResponse(err)
    }
  }
}

/** Baca body JSON lalu validasi. Body rusak dianggap 400. */
export async function parseJson<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    throw Errors.badRequest('Body permintaan bukan JSON yang valid.')
  }
  return schema.parse(raw)
}
