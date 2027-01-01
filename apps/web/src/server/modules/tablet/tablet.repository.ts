import 'server-only'
import { type Db, unitMaxHm } from '@fms/db'
import type { Crew, EdgeRef } from '@fms/domain'
import type { ShiftCode } from '@fms/shared'
import type { FitAnswers } from '@/lib/fit-check'
import type { P2hForm, P2hTabletApproval } from '@/lib/p2h-approval'
import { db } from '../../db'

/**
 * Kunci unit lalu operator sampai transaksi login selesai: login bersamaan di unit atau operator yang sama
 * antre, jadi tidak ada dua sesi terbuka. Urutan selalu unit dulu supaya tidak saling tunggu.
 */
export async function lockLogin(sql: Db, unitId: string, operatorId: string): Promise<void> {
  await sql`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${`tablet_unit:${unitId}`}))) AS l`
  await sql`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${`tablet_operator:${operatorId}`}))) AS l`
}

export async function tabletUnits() {
  return db()<{ id: string; cls: string; model: string; fleetId: string | null }[]>`
    SELECT u.id, u.class AS cls, m.model,
           (SELECT fa.fleet_id FROM fleet_assignment fa WHERE fa.unit_id = u.id AND fa.ended_at IS NULL LIMIT 1) AS fleet_id
    FROM unit u JOIN equipment_model m ON m.id = u.model_id
    WHERE u.is_active AND u.devices->>'tablet' IS NOT NULL
    ORDER BY u.id`
}

export async function unitHasTablet(id: string): Promise<boolean> {
  const [r] = await db()<
    { id: string }[]
  >`SELECT id FROM unit WHERE id = ${id} AND devices->>'tablet' IS NOT NULL`
  return !!r
}

/** Satu operator dalam bentuk baris `roster` (operator yang dipilih control room, boleh dari crew mana pun). */
export async function rosterOperator(operatorId: string) {
  const [r] = await db()<Awaited<ReturnType<typeof roster>>>`
    SELECT id, full_name AS name, employee_no, photo_updated_at, false AS is_roster
    FROM operator WHERE id = ${operatorId} AND is_active`
  return r ?? null
}

/** Operator crew yang boleh login (satu crew, atau dua crew di jendela login lebih awal): roster unit dulu, lalu cadangan. */
export async function roster(unitId: string, crews: readonly Crew[]) {
  return db()<
    { id: string; name: string; employeeNo: string | null; photoUpdatedAt: Date | null; isRoster: boolean }[]
  >`
    SELECT o.id, o.full_name AS name, o.employee_no, o.photo_updated_at, (r.operator_id IS NOT NULL) AS is_roster
    FROM operator o
    LEFT JOIN unit_roster r ON r.operator_id = o.id AND r.unit_id = ${unitId}
    WHERE o.is_active AND o.crew IN ${db()(crews)} AND (r.operator_id IS NOT NULL OR o.role = 'operator_spare')
    ORDER BY is_roster DESC, o.full_name`
}

/**
 * Operator crew ini yang terjadwal di unit aktif lain (kotak cari "Operator lain crew ini"), urut nama.
 * Dipanggil sebelum login (tanpa sesi): NIK ikut dikirim supaya operator yakin memilih nama sendiri
 * (feedback 14 Nov), foto lewat GET /api/tablet/operators/:id/photo.
 */
export async function crewOperatorsElsewhere(unitId: string, crews: readonly Crew[]) {
  return db()<
    { id: string; name: string; employeeNo: string | null; photoUpdatedAt: Date | null; unitId: string }[]
  >`
    SELECT o.id, o.full_name AS name, o.employee_no, o.photo_updated_at, r.unit_id
    FROM unit_roster r
    JOIN unit u ON u.id = r.unit_id
    JOIN operator o ON o.id = r.operator_id
    WHERE r.crew IN ${db()(crews)} AND r.unit_id <> ${unitId} AND u.is_active
      AND o.is_active AND o.role = 'operator'
    ORDER BY o.full_name, o.id`
}

export async function operatorForLogin(id: string) {
  const [r] = await db()<
    { id: string; name: string; pinHash: string | null; crew: 'A' | 'B'; isActive: boolean }[]
  >`
    SELECT id, full_name AS name, pin_hash, crew, is_active FROM operator WHERE id = ${id}`
  return r ?? null
}

/**
 * Buka sesi baru. Sesi lama unit/operator yang sama harus sudah ditutup service (dengan ringkasan) sebelum ini.
 * `hm_login` kosong: diisi P2H (tidak ada sensor HM).
 */
export async function openSession(
  p: { unitId: string; operatorId: string; shiftDate: string; shiftCode: string; at: Date },
  sql: Db = db(),
) {
  const [row] = await sql<{ id: number }[]>`
    INSERT INTO operator_session (unit_id, operator_id, shift_date, shift_code, login_at)
    VALUES (${p.unitId}, ${p.operatorId}, ${p.shiftDate}, ${p.shiftCode}, ${p.at}) RETURNING id`
  return row?.id ?? 0
}

/** Data sesi untuk layar tablet: shift pemilik sesi, jam login, HM awal. */
export async function sessionInfo(id: number, sql: Db = db()) {
  const [r] = await sql<
    { shiftDate: string; shiftCode: ShiftCode; loginAt: Date; hmLogin: number | null; workStarted: boolean }[]
    // Operasi di detik login = sisa sebelum operator ini (Reset demo), kecuali P2H sesi ini sudah terkirim: jam demo
    // yang dijeda membuat login dan Mulai kerja jatuh di detik yang sama
  >`SELECT s.shift_date, s.shift_code, s.login_at, s.hm_login,
      EXISTS (SELECT 1 FROM unit_state_log l
              WHERE l.unit_id = s.unit_id AND l.status = 'operating'
                AND (l.started_at > s.login_at OR (l.started_at = s.login_at AND s.p2h IS NOT NULL))) AS work_started
    FROM operator_session s WHERE s.id = ${id}`
  return r ?? null
}

/** Sesi yang belum ditutup: shift-nya (dasar umur maksimal login) dan apakah operatornya masih aktif. */
export async function openSessionInfo(id: number) {
  const [r] = await db()<{ shiftDate: string; shiftCode: ShiftCode; operatorActive: boolean }[]>`
    SELECT s.shift_date, s.shift_code, o.is_active AS operator_active
    FROM operator_session s JOIN operator o ON o.id = s.operator_id
    WHERE s.id = ${id} AND s.logout_at IS NULL`
  return r ?? null
}

/**
 * Simpan P2H. HM awal dari sistem (`systemHm`) menggantikan HM sensor yang dicatat saat login; null = tetap
 * HM login. false = sesi ini sudah P2H (kirim ulang / ketuk dua kali): cuma satu request yang menang.
 */
export async function saveP2h(
  id: number,
  p2h: unknown,
  hm: number | null,
  /** null = unit tanpa formulir (alat diam): tidak ada yang perlu disetujui */
  submission: { status: 'pending' | 'failed'; form: P2hForm; at: Date } | null,
): Promise<boolean> {
  const sql = db()
  // satu perintah: P2H tidak pernah tersimpan tanpa baris approval-nya (itu berarti lolos tanpa disetujui)
  const rows = await sql`
    WITH s AS (
      UPDATE operator_session SET p2h = ${sql.json(p2h as never)}, hm_login = coalesce(${hm}::numeric, hm_login)
      WHERE id = ${id} AND p2h IS NULL RETURNING id, operator_id
    ), sub AS (
      ${
        submission
          ? sql`INSERT INTO p2h_submission (session_id, status, operator_name, form, submitted_at)
                SELECT s.id, ${submission.status}, o.full_name, ${sql.json(submission.form as never)}, ${submission.at}
                FROM s JOIN operator o ON o.id = s.operator_id`
          : sql`SELECT 1`
      }
    )
    SELECT id FROM s`
  return rows.length > 0
}

/**
 * Sudah P2H di sesi ini, dan HM terakhir unit dari sesi lain. HM tidak pernah turun, jadi ambil yang
 * terbesar dari HM awal dan HM akhir semua sesi lain (sesi tanpa HM tidak menyembunyikan sesi lama).
 */
export async function p2hInfo(sessionId: number, unitId: string) {
  const sql = db()
  const [cur] = await sql<
    { done: boolean; failed: string[]; warnings: string[]; approval: P2hTabletApproval | null }[]
  >`
    SELECT s.p2h IS NOT NULL AS done, coalesce(s.p2h->'failed', '[]'::jsonb) AS failed,
           coalesce(s.p2h->'warnings', '[]'::jsonb) AS warnings,
           (SELECT jsonb_build_object('id', a.id, 'status', a.status, 'submittedAt', a.submitted_at,
                     'decidedByName', a.decided_by_name, 'decidedAt', a.decided_at, 'rejectReason', a.reject_reason)
            FROM p2h_submission a WHERE a.session_id = s.id ORDER BY a.id DESC LIMIT 1) AS approval
    FROM operator_session s WHERE s.id = ${sessionId}`
  return {
    done: cur?.done ?? false,
    failed: cur?.failed ?? [],
    /** poin X kode non-stop: unit boleh jalan, perbaiki sesuai tenggat */
    warnings: cur?.warnings ?? [],
    /** kiriman P2H terakhir sesi ini; null = belum kirim, sesi lama, atau unit tanpa formulir */
    approval: cur?.approval ?? null,
    /** kiriman yang belum disetujui: unit tidak boleh Operasi. Cuma `approved` atau tanpa kiriman yang lolos */
    blocked:
      !cur?.approval || cur.approval.status === 'approved'
        ? null
        : cur.approval.status === 'failed'
          ? ('failed' as const)
          : ('waiting' as const),
    prevHm: await unitMaxHm(sql, { unitId, excludeSessionId: sessionId }),
  }
}

/** Sudah isi form bugar selamat di sesi ini. */
export async function fitCheckDone(sessionId: number): Promise<boolean> {
  const [r] = await db()<
    { id: number }[]
  >`SELECT session_id AS id FROM fit_check WHERE session_id = ${sessionId}`
  return !!r
}

/** Simpan form bugar selamat. false = sesi ini sudah mengisi (dikirim dua kali). */
export async function saveFitCheck(p: {
  sessionId: number
  operatorId: string
  unitId: string
  answers: FitAnswers
  risks: string[]
  at: Date
}): Promise<boolean> {
  const a = p.answers
  const rows = await db()`
    INSERT INTO fit_check (session_id, operator_id, unit_id, slept_6h, on_medication, has_problem, ready, risks, submitted_at)
    VALUES (${p.sessionId}, ${p.operatorId}, ${p.unitId}, ${a.slept6h}, ${a.medication}, ${a.problem}, ${a.ready},
            ${p.risks}::text[], ${p.at})
    ON CONFLICT (session_id) DO NOTHING
    RETURNING session_id`
  return rows.length > 0
}

export async function tabletContext(unitId: string, operatorId: string) {
  const sql = db()
  const [unit] = await sql<
    {
      id: string
      cls: string
      brand: string
      model: string
      icon: string
      fleetId: string | null
      payload: Record<string, number> | null
    }[]
  >`SELECT u.id, u.class AS cls, m.brand, m.model, m.icon,
           (SELECT jsonb_object_agg(mp.material_code, mp.payload::float8) FROM model_payload mp
            WHERE mp.model_id = m.id) AS payload,
           (SELECT fa.fleet_id FROM fleet_assignment fa WHERE fa.unit_id = u.id AND fa.ended_at IS NULL LIMIT 1) AS fleet_id
    FROM unit u JOIN equipment_model m ON m.id = u.model_id WHERE u.id = ${unitId}`
  const [op] = await sql<
    { id: string; name: string; employeeNo: string | null; crew: string; photoUpdatedAt: Date | null }[]
  >`
    SELECT id, full_name AS name, employee_no, crew, photo_updated_at FROM operator WHERE id = ${operatorId}`
  const fleet = unit?.fleetId
    ? (
        await sql<
          {
            id: string
            name: string
            loaderUnitId: string
            materialCode: string
            materialUnit: string
            loadName: string | null
            dumpName: string | null
            haul: unknown
            ret: unknown
            /** ruas + simpul awal rute: bahan langkah pemandu arah (tidak dikirim ke tablet) */
            haulEdges: EdgeRef[] | null
            haulFrom: string | null
            retEdges: EdgeRef[] | null
            retFrom: string | null
            calibration: { ritase_per_truck_per_shift?: number }
            /** titik buang khusus truk ini (Assign): nama + simpul, rute dihitung ulang di service */
            overrideDumpName: string | null
            overrideDumpNode: string | null
          }[]
        >`SELECT f.id, f.name, f.loader_unit_id, f.material_code, m.unit AS material_unit,
                 lg.name AS load_name, dg.name AS dump_name,
                 ST_AsGeoJSON(h.geom)::jsonb AS haul, ST_AsGeoJSON(r.geom)::jsonb AS ret,
                 h.edges AS haul_edges, h.from_node AS haul_from, r.edges AS ret_edges, r.from_node AS ret_from,
                 f.calibration, og.name AS override_dump_name, og.node_id AS override_dump_node
          FROM fleet f JOIN material m ON m.code = f.material_code
          LEFT JOIN geofence lg ON lg.id = f.load_geofence_id
          LEFT JOIN geofence dg ON dg.id = f.dump_geofence_id
          LEFT JOIN route h ON h.id = f.haul_route_id
          LEFT JOIN route r ON r.id = f.return_route_id
          LEFT JOIN fleet_assignment fa ON fa.unit_id = ${unitId} AND fa.ended_at IS NULL
          LEFT JOIN geofence og ON og.id = fa.dump_geofence_id
          WHERE f.id = ${unit.fleetId}`
      )[0]
    : null
  return { unit: unit ?? null, operator: op ?? null, fleet: fleet ?? null }
}

/**
 * Kode aktif untuk lembar Laporan Event, dengan `uses` = berapa kali alasan itu tercatat di unit ini sejak `since`
 * (dasar urutan "paling sering dipakai"; `pinned` selalu di atas).
 * shortcut: menghitung baris unit_state_log, interval yang terpotong ganti aktivitas/shift terhitung lebih dari
 * sekali; cukup untuk urutan, ganti ke hitung episode kalau angkanya mau ditampilkan.
 */
export async function delayCodesForTablet(unitId: string, since: Date, until: Date) {
  return db()<{ code: string; category: string; name: string; pinned: boolean; uses: number }[]>`
    SELECT d.code, d.category, d.name, d.pinned, coalesce(u.n, 0)::int AS uses
    FROM delay_code d
    LEFT JOIN (
      SELECT reason_code, count(*) AS n FROM unit_state_log
      WHERE unit_id = ${unitId} AND started_at >= ${since} AND started_at < ${until} AND reason_code IS NOT NULL
        AND (ended_at IS NULL OR ended_at > started_at) -- interval 0 detik bukan pemakaian
      GROUP BY reason_code
    ) u ON u.reason_code = d.code
    WHERE d.is_active
    ORDER BY d.code`
}

export async function delayCode(code: string): Promise<{ category: string; name: string } | null> {
  const [r] = await db()<
    { category: string; name: string }[]
  >`SELECT category, name FROM delay_code WHERE code = ${code} AND is_active`
  return r ?? null
}

export async function reasonCategory(code: string): Promise<string | null> {
  const [r] = await db()<{ category: string }[]>`SELECT category FROM delay_code WHERE code = ${code}`
  return r?.category ?? null
}

/**
 * Rute dari perintah `follow_route` yang sedang berlaku: perintah terakhir yang sudah diterima unit
 * adalah `follow_route` (belum diganti perintah lain, mis. Lanjut kerja), belum selesai (selesai saat unit tiba,
 * jadi rute lama tidak menimpa rute fleet setelah Mulai kerja), dan diterima dalam 12 jam terakhir.
 * `now` = jam site (`siteNow()`), sama dengan jam `acknowledged_at` ditulis; bukan now() DB.
 */
export async function activeOrderRoute(unitId: string, now: Date) {
  const [r] = await db()<
    {
      orderId: number
      routeId: string
      name: string
      destName: string | null
      geom: { type: 'LineString'; coordinates: [number, number][] }
      edges: EdgeRef[] | null
      fromNode: string
    }[]
  >`
    SELECT o.id AS order_id, r.id AS route_id, r.name, n.name AS dest_name, ST_AsGeoJSON(r.geom)::jsonb AS geom,
           r.edges, r.from_node
    FROM (SELECT id, kind, route_id, status, acknowledged_at FROM dispatch_order
          WHERE unit_id = ${unitId} AND acknowledged_at IS NOT NULL
          ORDER BY acknowledged_at DESC, id DESC LIMIT 1) o
    JOIN route r ON r.id = o.route_id
    LEFT JOIN road_node n ON n.id = r.to_node
    WHERE o.kind = 'follow_route' AND o.status IN ('acknowledged', 'in_progress') AND r.geom IS NOT NULL AND o.acknowledged_at > ${now}::timestamptz - interval '12 hours'`
  return r ?? null
}
