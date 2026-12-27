/**
 * Aktivitas manusia contoh untuk histori demo (docs/05-data-model.md bagian 4): chat unit + broadcast 2 hari
 * terakhir, perintah dispatch yang sudah selesai, dan alert jenis lain (idle, sinyal hilang, zona terlarang,
 * HM akhir kosong, bugar selamat) dengan status beragam. Semua sebelum shift berjalan, deterministik.
 */

import { INITIAL_SCHEDULE, shiftAtIn } from '@fms/domain'
import { isHauler } from '@fms/shared'
import { masterFiles, siteFiles } from '@fms/shared/master'
import type { Db } from '../client'
import { Rng } from './history'

const MIN = 60_000
const H = 3_600_000
const DAY = 86_400_000

type Alert = {
  type: string
  severity: 'info' | 'warning' | 'critical'
  unitId: string
  title: string
  message: string
  location: string | null
  roles: string[]
  status: 'open' | 'acknowledged' | 'in_progress' | 'resolved' | 'dismissed'
  at: number
  acts: { ts: number; actor: string; action: string; note: string | null }[]
  payload: Record<string, unknown>
}

export async function seedActivity(
  sql: Db,
  opts: { days: number; seed: number; now?: Date },
): Promise<Record<string, number>> {
  const rng = new Rng(opts.seed * 7919 + 503)
  const cutoff = shiftAtIn(INITIAL_SCHEDULE, opts.now ?? new Date()).start.getTime()
  const units = masterFiles.units()
  const trucks = units.filter((u) => isHauler(u.class) && u.operators.A)
  const ops = new Map(masterFiles.operators().operators.map((o) => [o.id, o]))
  const opOf = (unitId: string, at: number) => {
    const u = units.find((x) => x.id === unitId)
    return u?.operators[shiftAtIn(INITIAL_SCHEDULE, new Date(at)).code === 'DS' ? 'A' : 'B'] ?? null
  }
  const counts: Record<string, number> = {}
  // nama tempat & unit dari profil site aktif, supaya histori cocok dengan peta (bka atau wbn)
  type Gf = { properties: { type: string; name: string; active?: boolean } }
  const gfs = siteFiles.geofences().features as Gf[]
  const gfNames = (...types: string[]) =>
    gfs.filter((g) => types.includes(g.properties.type)).map((g) => g.properties.name)
  const LOCATIONS = [...gfNames('checkpoint', 'speed_zone'), 'Parkir Unit']
  const restricted = gfs
    .filter((g) => g.properties.type === 'restricted' && g.properties.active !== false)
    .map((g) => g.properties.name)
  // excavator tidak dipantau: arahan antri menyebut area front kedua (bka: Area Front EX-02)
  const front = gfNames('loading')[1] ?? gfNames('loading')[0] ?? 'front lain'
  // wbn tidak memantau grader/dozer (GPS cuma ADT + EXC): sebut jenisnya saja, tanpa id palsu
  const grader = ['Grader', units.find((u) => u.class === 'grader')?.id].filter(Boolean).join(' ')
  const dozer = units.find((u) => u.class === 'dozer')?.id ?? 'Dozer'

  // ------------------------------------------------------------ chat 2 hari
  type Msg = {
    conv: string
    kind: string
    user: string | null
    unit: string | null
    body: string
    quick: string | null
    at: number
    op: string | null
  }
  const msgs: Msg[] = []
  const threads: [string, string | null, string, string | null][][] = [
    // [pengirim, kode cepat, isi, null] berurutan; 'op' = operator, 'dsp' = dispatcher
    [
      ['op', 'Q02', 'Antre lama di loading', null],
      ['dsp', null, `Oke, 2 unit berikutnya saya arahkan ke ${front} dulu.`, null],
      ['op', 'Q01', 'Siap, laksanakan', null],
    ],
    [
      ['op', 'Q05', 'Minta izin isi fuel', null],
      ['dsp', 'C03', 'Isi fuel sekarang di Fuel Station', null],
      ['op', 'Q09', 'Selesai, siap kerja lagi', null],
    ],
    [
      ['dsp', 'C02', 'Kurangi kecepatan, perhatikan batas kecepatan', null],
      ['op', 'Q01', 'Siap, laksanakan', null],
    ],
    [
      ['op', 'Q03', 'Jalan licin, mohon dicek', null],
      ['dsp', null, `${grader} menuju lokasi, pelan-pelan dulu ya.`, null],
    ],
    [
      ['op', 'Q04', 'Ada material tumpah di jalan', null],
      ['dsp', null, 'Terima kasih, sudah diteruskan ke tim perawatan jalan.', null],
    ],
    [
      ['op', 'Q06', 'Unit kurang enak, minta dicek mekanik', null],
      ['dsp', 'C04', 'Merapat ke Workshop', null],
      ['op', 'Q01', 'Siap, laksanakan', null],
    ],
    [
      ['op', 'Q07', 'Disposal penuh, butuh dozer', null],
      ['dsp', null, `${dozer} sudah diarahkan ke disposal, 10 menit lagi sampai.`, null],
    ],
    [
      ['dsp', 'C06', 'Lanjut kerja, kondisi aman', null],
      ['op', 'Q01', 'Siap, laksanakan', null],
    ],
    [
      ['op', null, 'Izin ke toilet 5 menit di pos checkpoint', null],
      ['dsp', null, 'Silakan, kabari kalau sudah jalan lagi.', null],
    ],
  ]
  for (let i = 0; i < 26; i++) {
    const u = rng.pick(trucks)
    let t = cutoff - rng.range(0.3, 47) * H
    const op = opOf(u.id, t)
    for (const [who, quick, body] of rng.pick(threads)) {
      msgs.push({
        conv: `unit:${u.id}`,
        kind: who === 'op' ? 'operator' : 'dispatcher',
        user: who === 'op' ? null : 'dispatcher',
        unit: who === 'op' ? u.id : null,
        body,
        quick,
        at: t,
        op: who === 'op' ? op : null,
      })
      t += rng.range(0.5, 4) * MIN
    }
  }
  // broadcast: tiap pergantian shift 2 hari terakhir + satu hujan
  for (let s = cutoff - 2 * DAY; s < cutoff; s += 12 * H) {
    msgs.push({
      conv: 'broadcast:all',
      kind: 'dispatcher',
      user: 'dispatcher',
      unit: null,
      body: 'Ganti shift 15 menit lagi. Siapkan P2H.',
      quick: 'BC04',
      at: s - 15 * MIN,
      op: null,
    })
  }
  const rainAt = cutoff - rng.range(14, 20) * H
  msgs.push(
    {
      conv: 'broadcast:all',
      kind: 'dispatcher',
      user: 'dispatcher',
      unit: null,
      body: 'Hujan. Semua unit standby di tempat aman sampai ada info lanjut.',
      quick: 'BC01',
      at: rainAt,
      op: null,
    },
    {
      conv: 'broadcast:all',
      kind: 'dispatcher',
      user: 'dispatcher',
      unit: null,
      body: 'Jalan licin. Batas kecepatan HR-01 sementara 20 km/jam.',
      quick: 'BC02',
      at: rainAt + 70 * MIN,
      op: null,
    },
    {
      conv: 'broadcast:all',
      kind: 'dispatcher',
      user: 'dispatcher',
      unit: null,
      body: 'Kondisi aman. Semua unit lanjut kerja.',
      quick: 'BC06',
      at: rainAt + 95 * MIN,
      op: null,
    },
  )
  msgs.sort((a, b) => a.at - b.at)
  for (const m of msgs) {
    await sql`INSERT INTO message (conversation_id, sender_kind, sender_user_id, sender_unit_id, body, quick_code, created_at, read_at, meta)
              VALUES (${m.conv}, ${m.kind}, ${m.user}, ${m.unit}, ${m.body}, ${m.quick}, ${new Date(m.at)}, ${new Date(m.at + 2 * MIN)},
                      ${sql.json({ operatorId: m.op } as never)})`
  }
  await sql`UPDATE conversation c SET last_message_at = m.at FROM (SELECT conversation_id, max(created_at) at FROM message GROUP BY 1) m
            WHERE m.conversation_id = c.id`
  counts.message = msgs.length

  // --------------------------------------------------- perintah dispatch 3 hari (sudah selesai)
  const kinds: [string, string | null][] = [
    ['standby', 'Standby, tunggu jalan dibersihkan grader'],
    ['resume', null],
    ['refuel', 'Isi fuel sebelum ISHOMA'],
    ['go_to_workshop', 'Cek rem, keluhan operator'],
    ['standby', 'Standby di tempat aman, hujan'],
    ['resume', 'Hujan reda, lanjut kerja'],
  ]
  const orders = Array.from({ length: 22 }, () => {
    const [kind, note] = rng.pick(kinds)
    const at = cutoff - rng.range(0.5, 72) * H
    const r = rng.next()
    const status = r < 0.82 ? 'completed' : r < 0.93 ? 'cancelled' : 'expired'
    const ack = status === 'expired' ? null : at + rng.range(0.3, 3) * MIN
    return {
      unitId: rng.pick(trucks).id,
      kind,
      note,
      status,
      createdBy: 'dispatcher',
      createdAt: new Date(at),
      acknowledgedAt: ack ? new Date(ack) : null,
      completedAt: status === 'completed' && ack ? new Date(ack + rng.range(3, 40) * MIN) : null,
    }
  })
  await sql`INSERT INTO dispatch_order ${sql(orders)}`
  counts.dispatch_order = orders.length

  // ---------------------------------------------------- alert jenis lain
  const alerts: Alert[] = []
  const done = (at: number, actor: string, note: string | null, dismiss = false) => [
    { ts: at, actor: 'system', action: 'created', note: null },
    { ts: at + rng.range(2, 15) * MIN, actor, action: 'acknowledged', note: null },
    { ts: at + rng.range(20, 120) * MIN, actor, action: dismiss ? 'dismissed' : 'resolved', note },
  ]
  for (let d = 0; d < opts.days; d++) {
    const dayStart = cutoff - (d + 1) * DAY
    const recent = d < 1
    // idle: 1 sampai 3 per hari
    for (let i = rng.int(1, 3); i > 0; i--) {
      const u = rng.pick(units.filter((x) => x.class !== 'excavator'))
      const at = dayStart + rng.range(0, 24) * H
      const st = recent && i === 1 ? 'acknowledged' : rng.chance(0.3) ? 'dismissed' : 'resolved'
      const acts = done(
        at,
        'dispatcher',
        st === 'dismissed' ? 'Menunggu antrean, wajar.' : 'Operator sudah diingatkan matikan mesin.',
        st === 'dismissed',
      )
      alerts.push({
        type: 'idle',
        severity: 'info',
        unitId: u.id,
        title: `${u.id} idle lebih dari 5 menit`,
        message:
          'Mesin hidup tanpa bergerak di luar area kerja. Fuel terbuang selama idle tercatat di laporan Fuel.',
        location: rng.pick(LOCATIONS),
        roles: ['dispatcher'],
        status: st,
        at,
        acts: st === 'acknowledged' ? acts.slice(0, 2) : acts,
        payload: {},
      })
    }
    // sinyal hilang: tiap 3 hari
    if (d % 3 === 1) {
      const u = rng.pick(trucks)
      const at = dayStart + rng.range(0, 24) * H
      const back = at + rng.range(2, 18) * MIN
      alerts.push({
        type: 'offline',
        severity: 'warning',
        unitId: u.id,
        title: `Sinyal ${u.id} hilang`,
        message:
          'Tidak ada data lebih dari 120 detik. Data yang tertahan di perangkat akan masuk otomatis saat sinyal pulih.',
        location: rng.pick([...LOCATIONS.slice(0, 3), ...gfNames('loading').slice(0, 3)]),
        roles: ['dispatcher'],
        status: 'resolved',
        at,
        acts: [
          { ts: at, actor: 'system', action: 'created', note: null },
          { ts: back, actor: 'system', action: 'resolved', note: 'Data kembali masuk' },
        ],
        payload: {},
      })
    }
    // HM akhir belum diisi: tiap 2 hari, terbaru masih terbuka
    if (d % 2 === 0) {
      const u = rng.pick(trucks)
      const at = dayStart + 12 * H + rng.range(0, 2) * H
      const opId = opOf(u.id, at - H)
      const st = d === 0 ? 'open' : 'resolved'
      alerts.push({
        type: 'hm_missing',
        severity: 'info',
        unitId: u.id,
        title: `HM akhir ${u.id} belum diisi`,
        message: `${ops.get(opId ?? '')?.name ?? opId}, shift sebelumnya`,
        location: 'Parkir Unit',
        roles: ['dispatcher'],
        status: st,
        at,
        acts:
          st === 'open'
            ? [{ ts: at, actor: 'system', action: 'created', note: null }]
            : [
                { ts: at, actor: 'system', action: 'created', note: null },
                {
                  ts: at + rng.range(1, 6) * H,
                  actor: 'system',
                  action: 'resolved',
                  note: 'HM akhir diisi susulan',
                },
              ],
        payload: { operatorId: opId },
      })
    }
  }
  // zona terlarang (3x) dan operator belum fit (5x)
  // mbma tidak punya area terlarang: tanpa alert, bukan "masuk undefined"
  for (const d of restricted.length > 0 ? [3, 11, 22] : []) {
    const u = rng.pick(trucks)
    const zone = rng.pick(restricted)
    const at = cutoff - d * DAY + rng.range(1, 10) * H
    alerts.push({
      type: 'geofence_violation',
      severity: 'critical',
      unitId: u.id,
      title: `${u.id} masuk ${zone}`,
      message: 'Unit masuk area terlarang. Hubungi operator dan arahkan keluar dari area.',
      location: zone,
      roles: ['dispatcher', 'safety'],
      status: 'resolved',
      at,
      acts: done(at, 'safety', 'Operator salah ambil jalur saat kabut, sudah dibina dan rambu ditambah.'),
      payload: {},
    })
  }
  const risks = ['tidur kurang dari 6 jam', 'sedang minum obat', 'sedang ada masalah']
  for (const d of [0, 2, 6, 13, 19]) {
    const u = rng.pick(trucks)
    const at = cutoff - d * DAY - rng.range(0.2, 1) * H
    const opId = opOf(u.id, at)
    const risk = rng.pick(risks)
    const st = d === 0 ? 'in_progress' : 'resolved'
    const acts = [
      { ts: at, actor: opId ?? 'system', action: 'created', note: null },
      { ts: at + rng.range(3, 10) * MIN, actor: 'safety', action: 'acknowledged', note: null },
      {
        ts: at + rng.range(10, 20) * MIN,
        actor: 'safety',
        action: 'assigned',
        note: 'Ditugaskan ke Pengawas lapangan: cek kondisi operator',
      },
    ]
    if (st === 'resolved')
      acts.push({
        ts: at + rng.range(30, 60) * MIN,
        actor: 'safety',
        action: 'resolved',
        note: 'Sudah dicek pengawas, operator istirahat 30 menit lalu lanjut.',
      })
    alerts.push({
      type: 'fit_to_work',
      severity: 'warning',
      unitId: u.id,
      title: `${u.id}: operator belum fit (${risk})`,
      message: ops.get(opId ?? '')?.name ?? opId ?? '',
      location: 'Parkir Unit',
      roles: ['dispatcher', 'safety'],
      status: st,
      at,
      acts,
      payload: { operatorId: opId, risks: [risk] },
    })
  }
  for (const a of alerts) {
    const ack = a.acts.find((x) => x.action === 'acknowledged')
    const end = a.acts.find((x) => x.action === 'resolved' || x.action === 'dismissed')
    const [row] = await sql<{ id: number }[]>`
      INSERT INTO alert (type, severity, unit_id, title, message, location_label, target_roles, status, created_at,
                         acknowledged_at, acknowledged_by, resolved_at, resolved_by, payload)
      VALUES (${a.type}, ${a.severity}, ${a.unitId}, ${a.title}, ${a.message}, ${a.location}, ${a.roles}::text[], ${a.status},
              ${new Date(a.at)}, ${ack ? new Date(ack.ts) : null}, ${ack?.actor ?? null},
              ${end ? new Date(end.ts) : null}, ${end && end.actor !== 'system' ? end.actor : null}, ${sql.json(a.payload as never)})
      RETURNING id`
    if (!row) continue
    await sql`INSERT INTO alert_activity ${sql(a.acts.map((x) => ({ alertId: row.id, ts: new Date(x.ts), actor: x.actor, action: x.action, note: x.note })))}`
  }
  counts.alert_extra = alerts.length
  return counts
}
