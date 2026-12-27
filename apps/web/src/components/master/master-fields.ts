import { HAUL_GROUPS, type HaulGroup } from '@fms/shared'
import { HAUL_LABEL } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import {
  delayCodeCreateSchema,
  delayCodeUpdateSchema,
  operatorCreateSchema,
  operatorUpdateSchema,
  quickMessageCreateSchema,
  quickMessageUpdateSchema,
  unitCreateSchema,
  unitUpdateSchema,
} from '@/lib/master-records'
import { CLASS_LABEL } from '@/lib/status'
import type { FieldDef, FormValues } from './record-form'

/** Bentuk data /api/master/overview yang dipakai tab CRUD. */
export type UnitRow = {
  id: string
  cls: string
  modelId: string
  year: number | null
  hmStart: number
  haulGroup: HaulGroup | null
  devices: Record<string, string | null>
  fleetId: string | null
  isActive: boolean
  /** versi baris (ISO), dikirim balik saat simpan sebagai `expectUpdatedAt` */
  updatedAt: string
}
export type OperatorRow = {
  id: string
  name: string
  employeeNo: string | null
  crew: string
  role: string
  title: string | null
  simper: { number: string; permits: string[]; expiry: string } | null
  isActive: boolean
  updatedAt: string
}
export type DelayCodeRow = {
  code: string
  category: string
  name: string
  pinned: boolean
  isActive: boolean
}
export type QuickMessageRow = { code: string; kind: string; text: string; sort: number; isActive: boolean }
export type ModelRow = { id: string; cls: string; brand: string; model: string }

export const roleLabel = (r: string) =>
  ({
    operator: tr('Operator'),
    operator_spare: tr('Cadangan'),
    supervisor: tr('Pengawas'),
    mechanic: tr('Mekanik'),
  })[r] ?? r

export const categoryLabel = (c: string) =>
  ({ standby: 'Standby', delay: 'Delay', maintenance: 'Maintenance' })[c] ?? c

export const kindLabel = (k: string) =>
  ({
    operator_to_dispatcher: tr('Operator ke control room'),
    dispatcher_to_operator: tr('Control room ke operator'),
    broadcast: 'Broadcast',
  })[k] ?? k

const s = (v: string | number | null | undefined) => (v == null ? '' : String(v))

export const unitConfig = {
  endpoint: '/api/master/units',
  createSchema: unitCreateSchema,
  updateSchema: unitUpdateSchema,
  fields: (models: ModelRow[]): FieldDef[] => [
    {
      key: 'id',
      label: tr('Kode unit'),
      type: 'text',
      required: true,
      isKey: true,
      upper: true,
      maxLength: 24,
      placeholder: 'DT-110',
    },
    {
      key: 'modelId',
      label: 'Model',
      type: 'select',
      required: true,
      options: models.map((m) => ({
        value: m.id,
        label: `${m.brand} ${m.model} (${CLASS_LABEL[m.cls] ?? m.cls})`,
      })),
      hint: tr('Kelas unit ikut model.'),
    },
    { key: 'year', label: tr('Tahun'), type: 'number', placeholder: '2022' },
    { key: 'hmStart', label: tr('HM awal'), type: 'number', required: true, placeholder: '12345' },
    {
      key: 'haulGroup',
      label: tr('Kelompok hauling'),
      type: 'select',
      options: HAUL_GROUPS.map((g) => ({ value: g, label: HAUL_LABEL[g] })),
      hint: tr(
        'Dipakai laporan saat truk belum punya ritase atau fleet. Kosongkan kalau site tidak membagi.',
      ),
    },
    { key: 'gpsImei', label: 'GPS IMEI', type: 'text', maxLength: 40, placeholder: '356938035643809' },
    { key: 'fuelFlowMeter', label: 'Flow meter', type: 'text', maxLength: 40, placeholder: 'FM-110' },
    { key: 'dashcam', label: 'Dashcam', type: 'text', maxLength: 40, placeholder: 'DC-110' },
    {
      key: 'tablet',
      label: 'Tablet',
      type: 'text',
      maxLength: 40,
      hint: tr('Isi ID tablet supaya unit bisa login dan chat.'),
    },
  ],
  values: (u: UnitRow): FormValues => ({
    id: u.id,
    modelId: u.modelId,
    year: s(u.year),
    hmStart: s(u.hmStart),
    haulGroup: s(u.haulGroup),
    gpsImei: s(u.devices.gps_imei),
    fuelFlowMeter: s(u.devices.fuel_flow_meter),
    dashcam: s(u.devices.dashcam),
    tablet: s(u.devices.tablet),
    expectUpdatedAt: u.updatedAt,
  }),
  empty: { id: '', modelId: '', year: '', hmStart: '0' } as FormValues,
}

export const operatorConfig = {
  endpoint: '/api/master/operators',
  createSchema: operatorCreateSchema,
  updateSchema: operatorUpdateSchema,
  fields: (mode: 'create' | 'edit'): FieldDef[] => [
    {
      key: 'id',
      label: tr('ID operator'),
      type: 'text',
      required: true,
      isKey: true,
      upper: true,
      maxLength: 9,
      placeholder: 'OPR-1050',
    },
    {
      key: 'name',
      label: tr('Nama'),
      type: 'text',
      required: true,
      maxLength: 80,
      placeholder: tr('Contoh: Budi Santoso'),
    },
    { key: 'employeeNo', label: 'NIK', type: 'text', maxLength: 30, placeholder: 'BKA-192803' },
    {
      key: 'crew',
      label: 'Crew',
      type: 'select',
      required: true,
      options: [
        { value: 'A', label: 'Crew A' },
        { value: 'B', label: 'Crew B' },
      ],
    },
    {
      key: 'role',
      label: tr('Peran'),
      type: 'select',
      required: true,
      options: ['operator', 'operator_spare', 'supervisor', 'mechanic'].map((r) => ({
        value: r,
        label: roleLabel(r),
      })),
    },
    {
      key: 'title',
      label: tr('Jabatan'),
      type: 'text',
      maxLength: 60,
      placeholder: tr('Contoh: Operator dump truck'),
    },
    { key: 'simperNumber', label: tr('Nomor SIMPER'), type: 'text', maxLength: 40, placeholder: 'SMP-01050' },
    { key: 'simperExpiry', label: tr('Berlaku sampai'), type: 'date' },
    {
      key: 'simperPermits',
      label: tr('Izin alat'),
      type: 'text',
      maxLength: 160,
      hint: tr('Pisahkan dengan koma, contoh HD785, PC2000.'),
    },
    {
      key: 'pin',
      label: tr('PIN tablet'),
      type: 'pin',
      required: mode === 'create',
      maxLength: 6,
      hint:
        mode === 'create'
          ? tr('4 sampai 6 angka, dipakai login di tablet.')
          : tr('Kosongkan kalau PIN tidak diganti.'),
    },
  ],
  values: (o: OperatorRow): FormValues => ({
    id: o.id,
    name: o.name,
    employeeNo: s(o.employeeNo),
    crew: o.crew,
    role: o.role,
    title: s(o.title),
    simperNumber: s(o.simper?.number),
    simperExpiry: s(o.simper?.expiry),
    simperPermits: o.simper?.permits.join(', ') ?? '',
    pin: '',
    expectUpdatedAt: o.updatedAt,
  }),
  empty: { crew: 'A', role: 'operator' } as FormValues,
}

export const delayCodeConfig = {
  endpoint: '/api/master/delay-codes',
  createSchema: delayCodeCreateSchema,
  updateSchema: delayCodeUpdateSchema,
  fields: (): FieldDef[] => [
    {
      key: 'code',
      label: tr('Kode'),
      type: 'text',
      required: true,
      isKey: true,
      upper: true,
      maxLength: 3,
      placeholder: 'S14',
      hint: tr('Awalan F, R, P masuk grup Idle di tablet (Front, Jalan, Disposal).'),
    },
    {
      key: 'category',
      label: tr('Kategori'),
      type: 'select',
      required: true,
      options: ['standby', 'delay', 'maintenance'].map((c) => ({ value: c, label: categoryLabel(c) })),
    },
    {
      key: 'name',
      label: tr('Nama'),
      type: 'text',
      required: true,
      maxLength: 60,
      placeholder: tr('Contoh: Tunggu hujan reda'),
    },
    {
      key: 'pinned',
      label: tr('Paling atas di tablet'),
      type: 'boolean',
      required: true,
      options: [
        { value: 'true', label: tr('Ya, selalu di atas') },
        { value: 'false', label: tr('Tidak, urut paling sering dipakai') },
      ],
      hint: tr('Alasan yang disematkan tampil paling atas di lembar Laporan Event tablet.'),
    },
  ],
  values: (c: DelayCodeRow): FormValues => ({
    code: c.code,
    category: c.category,
    name: c.name,
    pinned: String(c.pinned),
  }),
  empty: { category: 'standby', pinned: 'false' } as FormValues,
}

export const quickMessageConfig = {
  endpoint: '/api/master/quick-messages',
  createSchema: quickMessageCreateSchema,
  updateSchema: quickMessageUpdateSchema,
  fields: (): FieldDef[] => [
    {
      key: 'code',
      label: tr('Kode'),
      type: 'text',
      required: true,
      isKey: true,
      upper: true,
      maxLength: 6,
      placeholder: 'Q10',
    },
    {
      key: 'kind',
      label: tr('Arah'),
      type: 'select',
      required: true,
      options: ['operator_to_dispatcher', 'dispatcher_to_operator', 'broadcast'].map((k) => ({
        value: k,
        label: kindLabel(k),
      })),
    },
    {
      key: 'text',
      label: tr('Isi pesan'),
      type: 'text',
      required: true,
      maxLength: 160,
      hint: tr('Boleh pakai isian {loader}, {lokasi}, atau {jam}.'),
    },
    { key: 'sort', label: tr('Urutan'), type: 'number', required: true, placeholder: '10' },
  ],
  values: (q: QuickMessageRow): FormValues => ({ code: q.code, kind: q.kind, text: q.text, sort: s(q.sort) }),
  empty: { kind: 'operator_to_dispatcher', sort: '10' } as FormValues,
}
