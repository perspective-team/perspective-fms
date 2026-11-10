import postgres, { type Sql, type TransactionSql } from 'postgres'

export type Db = Sql<Record<string, unknown>>
/** Koneksi di dalam `sql.begin(...)`. */
export type DbTx = TransactionSql<Record<string, unknown>>

/** OID tipe Postgres yang di-parse jadi number. Angka produksi/BBM aman di rentang double. */
const NUMERIC_OID = 1700
const INT8_OID = 20
const DATE_OID = 1082

export type CreateDbOptions = {
  max?: number
  applicationName?: string
  debug?: boolean
  /** true = semua transaksi read-only (simulator cuma membaca) */
  readOnly?: boolean
}

/**
 * Client Postgres (porsager). Nama kolom hasil query jadi camelCase, objek di helper `sql()` dari camelCase.
 * Key di dalam kolom JSON tidak diubah (mis. `calibration.load_min`).
 * `numeric` dan `bigint` dibaca sebagai number, `date` tetap string `YYYY-MM-DD` (tanpa geser zona waktu).
 */
export function createDb(url: string, opts: CreateDbOptions = {}): Db {
  return postgres(url, {
    max: opts.max ?? 10,
    idle_timeout: 30,
    connect_timeout: 10,
    onnotice: () => {},
    // hanya nama kolom yang diubah; isi kolom JSON dibiarkan apa adanya (postgres.camel ikut mengubah key JSON)
    transform: { column: { from: postgres.toCamel, to: postgres.fromCamel }, undefined: null },
    connection: {
      application_name: opts.applicationName ?? 'fms',
      TimeZone: 'UTC',
      ...(opts.readOnly ? { default_transaction_read_only: true } : {}),
    },
    types: {
      numeric: {
        to: NUMERIC_OID,
        from: [NUMERIC_OID],
        serialize: (x: number) => String(x),
        parse: (x: string) => Number.parseFloat(x),
      },
      int8: {
        to: INT8_OID,
        from: [INT8_OID],
        serialize: (x: number) => String(x),
        parse: (x: string) => Number(x),
      },
      date: {
        to: DATE_OID,
        from: [DATE_OID],
        serialize: (x: string) => x,
        parse: (x: string) => x,
      },
    },
  }) as unknown as Db
}

let singleton: Db | null = null

/** Satu pool per proses, dari `DATABASE_URL`. */
export function getDb(opts: CreateDbOptions = {}): Db {
  if (singleton) return singleton
  const url = process.env.DATABASE_URL
  if (!url)
    throw new Error('DATABASE_URL belum di-set. Salin .env.example ke .env lalu jalankan `make infra`.')
  singleton = createDb(url, opts)
  return singleton
}

export async function closeDb(): Promise<void> {
  if (singleton) {
    const s = singleton
    singleton = null
    await s.end({ timeout: 5 })
  }
}
