import 'server-only'
import { fmtDateTime, siteDate, startOfSiteDate, unitLabel } from '@fms/domain'
import { loadSiteConfig } from '@fms/shared/config'
import { GF_TYPE_LABEL, ROAD_KIND_LABEL } from '@/components/geofences/labels'
import { categoryLabel, kindLabel, roleLabel } from '@/components/master/master-fields'
import { HAUL_LABEL } from '@/lib/haul-plan'
import { tr } from '@/lib/i18n'
import { MATERIAL_COLOR_NAME, usedIn } from '@/lib/material-text'
import { CLASS_LABEL, labelOf } from '@/lib/status'
import * as materials from '../materials/materials.service'
import { buildWorkbook, type Column, FMT } from '../reports/excel'
import { siteNow } from '../units/units.controller'
import * as repo from './master.repository'

/** Excel Master Data: semua baris semua tab (kotak cari tidak ikut). Tanpa PIN dan `sim_profile`. */
export async function exportMaster() {
  const [units, operators, mats, geofences, roads, codes, quick, models, now] = await Promise.all([
    repo.unitsDetail(),
    repo.operatorsDetail(),
    materials.list(),
    repo.geofencesDetail(),
    repo.roadsDetail(),
    repo.delayCodesDetail(),
    repo.quickMessages(),
    repo.equipmentModels(),
    siteNow(),
  ])
  const modelName = new Map(models.map((m) => [m.id, `${m.brand} ${m.model}`]))
  const state = (r: { isActive: boolean }) => (r.isActive ? tr('Aktif') : tr('Nonaktif'))
  const status: Column = { header: 'Status', key: 'status', width: 11 }
  const file = await buildWorkbook('Master Data', fmtDateTime(now), loadSiteConfig().site.name, [
    {
      name: 'Unit',
      columns: [
        { header: 'Unit', key: 'id', width: 11 },
        { header: tr('Kelas'), key: 'kind', width: 15 },
        { header: 'Model', key: 'model', width: 26 },
        // tanpa format: tahun tidak boleh jadi "2.022"
        { header: tr('Tahun'), key: 'year', width: 8 },
        { header: 'Fleet', key: 'fleetId', width: 9 },
        { header: tr('Kelompok hauling'), key: 'group', width: 20 },
        { header: tr('HM awal'), key: 'hmStart', numFmt: FMT.dec1, width: 12 },
        { header: 'GPS IMEI', key: 'gps', width: 20 },
        { header: 'Flow meter', key: 'flow', width: 14 },
        { header: 'Dashcam', key: 'dashcam', width: 14 },
        { header: 'Tablet', key: 'tablet', width: 14 },
        status,
      ],
      rows: units.map((u) => ({
        ...u,
        kind: labelOf(CLASS_LABEL, u.cls),
        model: modelName.get(u.modelId) ?? u.modelId,
        group: u.haulGroup && HAUL_LABEL[u.haulGroup],
        gps: u.devices.gps_imei,
        flow: u.devices.fuel_flow_meter,
        dashcam: u.devices.dashcam,
        tablet: u.devices.tablet,
        status: state(u),
      })),
    },
    {
      name: 'Operator',
      columns: [
        { header: 'ID', key: 'id', width: 12 },
        { header: tr('Nama'), key: 'name', width: 26 },
        { header: tr('NIK'), key: 'employeeNo', width: 14 },
        { header: 'Crew', key: 'crew', width: 7 },
        { header: tr('Peran'), key: 'job', width: 14 },
        { header: tr('Jabatan'), key: 'title', width: 24 },
        { header: 'SIMPER', key: 'simperNo', width: 18 },
        { header: tr('Izin alat'), key: 'permits', width: 26 },
        { header: tr('Berlaku sampai'), key: 'expiry', numFmt: FMT.date, width: 15 },
        status,
      ],
      rows: operators.map((o) => ({
        ...o,
        job: roleLabel(o.role),
        simperNo: o.simper?.number,
        permits: o.simper?.permits.join(', '),
        expiry: o.simper?.expiry ? startOfSiteDate(o.simper.expiry) : null,
        status: state(o),
      })),
    },
    {
      name: 'Material',
      columns: [
        { header: tr('Urutan'), key: 'sort', width: 9 },
        { header: tr('Kode'), key: 'code', width: 12 },
        { header: tr('Nama'), key: 'name', width: 24 },
        { header: tr('Jenis'), key: 'type', width: 10 },
        { header: tr('Satuan'), key: 'uom', width: 9 },
        { header: tr('Densitas (t/BCM)'), key: 'densityTPerBcm', numFmt: FMT.dec2, width: 17 },
        { header: tr('Warna grafik'), key: 'colorName', width: 14 },
        status,
        { header: tr('Dipakai di'), key: 'used', width: 44 },
      ],
      rows: mats.materials.map((m) => ({
        ...m,
        type: m.kind === 'waste' ? 'Waste' : 'Product',
        uom: unitLabel(m.unit),
        colorName: MATERIAL_COLOR_NAME[m.color],
        status: state(m),
        used: usedIn(m),
      })),
    },
    {
      name: 'Geofence',
      columns: [
        { header: 'ID', key: 'id', width: 22 },
        { header: tr('Nama'), key: 'name', width: 32 },
        { header: tr('Tipe'), key: 'typeName', width: 20 },
        { header: 'Material', key: 'materialCode', width: 12 },
        { header: tr('Batas kecepatan (km/jam)'), key: 'speedLimitKmh', numFmt: FMT.int, width: 24 },
        status,
      ],
      rows: geofences.map((g) => ({ ...g, typeName: labelOf(GF_TYPE_LABEL, g.type), status: state(g) })),
    },
    {
      name: tr('Jaringan jalan'),
      columns: [
        { header: tr('Segmen'), key: 'id', width: 18 },
        { header: tr('Nama jalan'), key: 'roadCode', width: 14 },
        { header: tr('Nama'), key: 'roadName', width: 30 },
        { header: tr('Jenis'), key: 'type', width: 15 },
        { header: tr('Panjang (m)'), key: 'lengthM', numFmt: FMT.int, width: 13 },
        { header: tr('Lebar (m)'), key: 'widthM', numFmt: FMT.dec1, width: 11 },
        { header: 'Grade (%)', key: 'gradePct', numFmt: FMT.dec1, width: 11 },
        { header: tr('Batas kecepatan (km/jam)'), key: 'speedLimitKmh', numFmt: FMT.int, width: 24 },
      ],
      rows: roads.map((r) => ({ ...r, type: labelOf(ROAD_KIND_LABEL, r.kind) })),
    },
    {
      name: tr('Kode delay'),
      columns: [
        { header: tr('Kode'), key: 'code', width: 9 },
        { header: tr('Kategori'), key: 'group', width: 14 },
        { header: tr('Nama'), key: 'name', width: 40 },
        { header: tr('Paling atas'), key: 'top', width: 12 },
        status,
      ],
      rows: codes.map((c) => ({
        ...c,
        group: categoryLabel(c.category),
        top: c.pinned ? tr('Ya') : null,
        status: state(c),
      })),
    },
    {
      name: tr('Pesan cepat'),
      columns: [
        { header: tr('Kode'), key: 'code', width: 14 },
        { header: tr('Arah'), key: 'direction', width: 26 },
        { header: tr('Isi pesan'), key: 'text', width: 50 },
        { header: tr('Urutan'), key: 'sort', width: 9 },
        status,
      ],
      rows: quick.map((m) => ({ ...m, direction: kindLabel(m.kind), status: state(m) })),
    },
  ])
  return { file, filename: `master-data-${siteDate(now)}.xlsx` }
}
