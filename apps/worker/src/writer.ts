/**
 * Penulisan DB worker: satu antrian berurutan (urutan per unit terjaga, mis. tutup lalu buka interval status)
 * + batch untuk telemetri dan agregat BBM per jam. `flush()` dipanggil sebelum XACK (at-least-once).
 */
import type { Db } from '@fms/db'
import type { Logger } from 'pino'

type Job = { name: string; run: (sql: Db) => Promise<void> }

/**
 * Error sementara (koneksi putus, DB restart, deadlock, serialisasi, server penuh): jangan ditelan, pekerjaan
 * disimpan untuk dicoba lagi dan batch tidak di-ACK. Error data (22xxx, 23xxx, dll) dicatat lalu dilewati.
 */
export const isTransient = (err: unknown) =>
  /^(08|40001|40P01|53|57P)|^CONN|^ECONN|^ETIMEDOUT|^EPIPE|^ENOTFOUND|^EAI_AGAIN/.test(
    String((err as { code?: unknown })?.code ?? ''),
  )

type TelemetryRow = {
  unitId: string
  ts: Date
  lon: number
  lat: number
  speedKmh: number
  headingDeg: number
  ignition: boolean
  fuelInLph: number | null
  fuelOutLph: number | null
  fuelTotalL: number | null
  payload: number | null
  hm: number | null
}

type FuelAgg = {
  inL: number
  outL: number
  usedL: number
  engineS: number
  idleS: number
  idleFuelL: number
  workingS: number
  distanceM: number
}

export class DbWriter {
  private jobs: Job[] = []
  private telemetry: TelemetryRow[] = []
  private fuel = new Map<string, FuelAgg>()
  private chain: Promise<void> = Promise.resolve()
  private lastFuelFlush = 0
  /** jumlah job per jenis + waktu total (ms), untuk log progres */
  readonly stats = new Map<string, { n: number; ms: number }>()

  constructor(
    private readonly sql: Db,
    private readonly log: Logger,
  ) {}

  enqueue(name: string, run: (sql: Db) => Promise<void>) {
    this.jobs.push({ name, run })
  }

  addTelemetry(row: TelemetryRow) {
    this.telemetry.push(row)
  }

  addFuel(unitId: string, hourStart: number, d: FuelAgg) {
    const key = `${unitId}|${hourStart}`
    const cur = this.fuel.get(key)
    if (!cur) this.fuel.set(key, { ...d })
    else for (const k of Object.keys(d) as (keyof FuelAgg)[]) cur[k] += d[k]
  }

  get backlog() {
    return this.jobs.length + this.telemetry.length
  }

  /** Jalankan semua pekerjaan tertunda secara berurutan (tidak tumpang tindih). */
  flush(force = false): Promise<void> {
    // flush sebelumnya gagal (error sementara) tidak boleh mengunci antrian: yang berikutnya tetap jalan
    this.chain = this.chain.catch(() => {}).then(() => this.doFlush(force))
    return this.chain
  }

  private async doFlush(force: boolean) {
    while (this.jobs.length > 0) {
      const j = this.jobs[0] as Job
      const t0 = performance.now()
      try {
        await j.run(this.sql)
        const st = this.stats.get(j.name) ?? { n: 0, ms: 0 }
        st.n++
        st.ms += performance.now() - t0
        this.stats.set(j.name, st)
      } catch (err) {
        // urutan per unit dijaga: job yang gagal sementara tetap di depan antrian
        if (isTransient(err)) throw err
        this.log.error({ err, job: j.name }, 'gagal menulis DB')
      }
      this.jobs.shift()
    }
    if (this.telemetry.length > 0) {
      while (this.telemetry.length > 0) {
        const part = this.telemetry.slice(0, 2000)
        try {
          await this.sql`
            INSERT INTO telemetry (unit_id, ts, geom, speed_kmh, heading_deg, ignition, fuel_in_lph, fuel_out_lph,
                                   fuel_total_l, payload, hm)
            SELECT x.unit_id, x.ts, ST_SetSRID(ST_MakePoint(x.lon, x.lat), 4326), x.speed_kmh, x.heading_deg, x.ignition,
                   x.fuel_in_lph, x.fuel_out_lph, x.fuel_total_l, x.payload, x.hm
            FROM jsonb_to_recordset(${this.sql.json(
              part.map((r) => ({
                unit_id: r.unitId,
                ts: r.ts.toISOString(),
                lon: r.lon,
                lat: r.lat,
                speed_kmh: r.speedKmh,
                heading_deg: Math.round(r.headingDeg),
                ignition: r.ignition,
                fuel_in_lph: r.fuelInLph,
                fuel_out_lph: r.fuelOutLph,
                fuel_total_l: r.fuelTotalL,
                payload: r.payload,
                hm: r.hm,
              })) as never,
            )}) AS x(unit_id text, ts timestamptz, lon float8, lat float8, speed_kmh real, heading_deg smallint,
                     ignition boolean, fuel_in_lph real, fuel_out_lph real, fuel_total_l float8, payload real, hm numeric)
            ON CONFLICT (unit_id, ts) DO NOTHING`
        } catch (err) {
          if (isTransient(err)) throw err
          this.log.error({ err, rows: part.length }, 'gagal menyimpan telemetri')
        }
        this.telemetry.splice(0, part.length)
      }
    }
    if (this.fuel.size > 0 && (force || Date.now() - this.lastFuelFlush > 10_000)) {
      const entries = [...this.fuel.entries()]
      this.fuel = new Map()
      const rows = entries.map(([key, d]) => {
        const [unitId, hour] = key.split('|')
        return {
          unit_id: unitId,
          hour_start: new Date(Number(hour)).toISOString(),
          fuel_in_l: d.inL,
          fuel_out_l: d.outL,
          fuel_used_l: d.usedL,
          engine_s: Math.round(d.engineS),
          idle_s: Math.round(d.idleS),
          idle_fuel_l: d.idleFuelL,
          working_s: Math.round(d.workingS),
          distance_m: Math.round(d.distanceM),
        }
      })
      try {
        // tambah (bukan timpa) supaya aman setelah restart
        await this.sql`
          INSERT INTO fuel_hourly (unit_id, hour_start, fuel_in_l, fuel_out_l, fuel_used_l, engine_s, idle_s, idle_fuel_l,
                                   working_s, distance_m)
          SELECT * FROM jsonb_to_recordset(${this.sql.json(rows as never)}) AS x(unit_id text, hour_start timestamptz,
                 fuel_in_l numeric, fuel_out_l numeric, fuel_used_l numeric, engine_s int, idle_s int, idle_fuel_l numeric,
                 working_s int, distance_m int)
          ON CONFLICT (unit_id, hour_start) DO UPDATE SET
            fuel_in_l = fuel_hourly.fuel_in_l + EXCLUDED.fuel_in_l,
            fuel_out_l = fuel_hourly.fuel_out_l + EXCLUDED.fuel_out_l,
            fuel_used_l = fuel_hourly.fuel_used_l + EXCLUDED.fuel_used_l,
            engine_s = fuel_hourly.engine_s + EXCLUDED.engine_s,
            idle_s = fuel_hourly.idle_s + EXCLUDED.idle_s,
            idle_fuel_l = fuel_hourly.idle_fuel_l + EXCLUDED.idle_fuel_l,
            working_s = fuel_hourly.working_s + EXCLUDED.working_s,
            distance_m = fuel_hourly.distance_m + EXCLUDED.distance_m`
        this.lastFuelFlush = Date.now()
      } catch (err) {
        if (isTransient(err)) {
          // belum tersimpan: kembalikan ke antrian (digabung dengan yang masuk selama menunggu)
          for (const [k, d] of entries) {
            const [unitId, hour] = k.split('|')
            this.addFuel(unitId ?? '', Number(hour), d)
          }
          throw err
        }
        this.log.error({ err }, 'gagal menyimpan BBM per jam')
      }
    }
  }
}
