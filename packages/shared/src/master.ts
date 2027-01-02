/**
 * Skema & loader master data dan data peta profil site aktif (`bka`: `data/master/*.json` + `data/site/*`,
 * `wbn`: `data/profiles/wbn/`, lihat ./site-profile.ts). Hanya untuk server.
 * Skema longgar (field tambahan dibiarkan) tapi field yang dipakai kode wajib ada.
 */
import { z } from 'zod'
import { roleAccessFileSchema } from './access'
import { profilePath, readValidated } from './config'
import { BUILTIN_ROLES, HAUL_GROUPS, UNIT_CLASSES, UNIT_STATUSES } from './domain-enums'
import { haulPlanSchema } from './haul-plan'

const fuelSpec = z.looseObject({
  working_lph: z.number(),
  idle_lph: z.number(),
  max_lph: z.number(),
  return_ratio: z.number(),
})

export const equipmentModelSchema = z.looseObject({
  id: z.string(),
  cls: z.enum(UNIT_CLASSES),
  brand: z.string(),
  model: z.string(),
  icon: z.string(),
  tank_l: z.number().optional(),
  fuel: fuelSpec.optional(),
  payload: z.record(z.string(), z.number()).optional(),
  speed: z.record(z.string(), z.number()).optional(),
  passes: z.record(z.string(), z.number()).optional(),
  cycle_s: z.number().optional(),
  dump_s: z.number().optional(),
  mtbf_h: z.number().optional(),
  payload_source: z.enum(['plm', 'weighbridge', 'nominal']).optional(),
})
export type EquipmentModel = z.infer<typeof equipmentModelSchema>

export const unitMasterSchema = z.looseObject({
  id: z.string(),
  class: z.enum(UNIT_CLASSES),
  model_id: z.string(),
  year: z.number().int().nullable(),
  hm_start: z.number(),
  fleet_id: z.string().nullable(),
  haul_group: z.enum(HAUL_GROUPS).nullish(),
  role: z.string().nullable(),
  initial: z.object({ node: z.string(), status: z.enum(UNIT_STATUSES), reason_code: z.string().nullable() }),
  devices: z.looseObject({
    gps_imei: z.string(),
    fuel_flow_meter: z.string().nullable(),
    dashcam: z.string().nullable(),
    tablet: z.string().nullable(),
    payload_source: z.string().nullable(),
  }),
  operators: z.object({ A: z.string(), B: z.string() }),
})
export type UnitMaster = z.infer<typeof unitMasterSchema>

export const operatorMasterSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  employee_no: z.string().optional(),
  crew: z.enum(['A', 'B']),
  role: z.string(),
  title: z.string().optional(),
  primary_model: z.string().optional(),
  simper: z.looseObject({ number: z.string(), permits: z.array(z.string()), expiry: z.string() }).optional(),
  experience_years: z.number().optional(),
  pin_demo: z.string().optional(),
  sim_profile: z
    .looseObject({ driving_style: z.string(), speed_compliance: z.number(), reaction_s: z.number() })
    .optional(),
  vehicle: z.string().optional(),
})
export type OperatorMaster = z.infer<typeof operatorMasterSchema>

export const fleetMasterSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  material: z.string(),
  load_node: z.string(),
  load_geofence: z.string(),
  dump_node: z.string(),
  dump_geofence: z.string(),
  active: z.boolean(),
  haul_group: z.enum(HAUL_GROUPS).nullish(),
  note: z.string().optional(),
  haul_route: z.string(),
  return_route: z.string(),
  initial_trucks: z.array(z.string()),
  calibration: z.looseObject({
    truck_model: z.string(),
    trucks: z.number(),
    passes_per_truck: z.number(),
    haul_km: z.number(),
    load_min: z.number(),
    haul_loaded_min: z.number(),
    dump_min: z.number(),
    return_empty_min: z.number(),
    cycle_time_min_no_queue: z.number(),
    match_factor: z.number(),
    productivity_per_hour: z.number(),
    unit: z.string(),
  }),
})
export type FleetMaster = z.infer<typeof fleetMasterSchema>

export const usersFileSchema = z.object({
  password_demo: z.string(),
  users: z.array(
    z.object({
      username: z.string(),
      name: z.string(),
      role: z.enum(BUILTIN_ROLES),
      title: z.string(),
      /** false = tidak tampil di Masuk cepat */
      quick_login: z.boolean().optional(),
      /** nama variabel env berisi password akun ini (bukan password demo); kosong = akun dilewati seed */
      password_env: z
        .string()
        .regex(/^[A-Z][A-Z0-9_]*$/)
        .optional(),
    }),
  ),
  role_access: roleAccessFileSchema,
})
export type UsersFile = z.infer<typeof usersFileSchema>

export const materialProfileSchema = z.looseObject({
  label: z.string(),
  materials: z.array(
    z.looseObject({
      code: z.string(),
      name: z.string(),
      unit: z.enum(['BCM', 'TON', 'WMT']),
      unit_label: z.string(),
      density_t_per_bcm: z.number().optional(),
      kind: z.enum(['waste', 'product']).optional(),
    }),
  ),
  waste_material: z.string(),
  product_materials: z.array(z.string()),
  fuel_ratio_units: z.record(z.string(), z.string()),
  dump_point_labels: z.record(z.string(), z.string()),
})
export type MaterialProfile = z.infer<typeof materialProfileSchema>

export const delayCodeSchema = z.object({
  code: z.string(),
  category: z.enum(['standby', 'delay', 'maintenance']),
  name: z.string(),
  /** selalu paling atas di lembar Laporan Event tablet */
  pinned: z.boolean().default(false),
})
export type DelayCode = z.infer<typeof delayCodeSchema>

export const breakdownCategorySchema = z.looseObject({
  code: z.string(),
  name: z.string(),
  icon: z.string(),
  mttr_min: z.tuple([z.number(), z.number()]),
  can_move: z.boolean(),
  weight_truck: z.number(),
  weight_loader: z.number(),
  safety_alert: z.boolean().optional(),
})
export type BreakdownCategory = z.infer<typeof breakdownCategorySchema>

export const routeMasterSchema = z.object({
  id: z.string(),
  fleet: z.string().nullable(),
  kind: z.enum(['haul', 'return', 'facility', 'custom']),
  name: z.string(),
  from_node: z.string(),
  to_node: z.string(),
  nodes: z.array(z.string()),
  edges: z.array(z.object({ edge: z.string(), dir: z.enum(['forward', 'reverse']) })),
  length_m: z.number(),
})
export type RouteMaster = z.infer<typeof routeMasterSchema>

export const siteMetaSchema = z.looseObject({
  bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  center: z.tuple([z.number(), z.number()]),
  view: z.object({ zoom: z.number(), min_zoom: z.number(), max_zoom: z.number(), bearing: z.number() }),
  basemap: z.looseObject({
    dark: z.object({ url: z.string(), url_2x: z.string() }),
    light: z.object({ url: z.string(), url_2x: z.string() }),
    coordinates: z.array(z.tuple([z.number(), z.number()])).length(4),
  }),
  /** TileJSON peta jalan dari internet, cuma site tes GPS */
  street: z.object({ url: z.url() }).optional(),
  hr01_length_m: z.number(),
  hr01_node_km: z.record(z.string(), z.number()),
})
export type SiteMeta = z.infer<typeof siteMetaSchema>

/** Template P2H per kelas unit (`p2h-templates.json` profil): form klien WBN atau checklist lama bka. */
export const p2hTemplateFileSchema = z.looseObject({
  id: z.string(),
  doc_no: z.string().nullable(),
  revision: z.string().nullable(),
  title: z.string(),
  unit_classes: z.array(z.string()).min(1),
  danger_codes: z.record(
    z.string(),
    z.object({ action: z.enum(['stop', 'fix_24h', 'fix_shift', 'fix_weekly']), label: z.string() }),
  ),
  sections: z.array(z.object({ code: z.string(), title: z.string() })),
  items: z.array(
    z.looseObject({
      /** kunci jawaban; form klien tidak punya, dibuat dari `seq` saat seed */
      key: z.string().optional(),
      section: z.string(),
      seq: z.number().int(),
      label: z.string(),
      danger_code: z.enum(['AA', 'A', 'B', 'C']),
      pic: z.string().nullable(),
    }),
  ),
  notes: z.array(z.string()).default([]),
})
export type P2hTemplateFile = z.infer<typeof p2hTemplateFileSchema>
export const p2hTemplatesFileSchema = z.object({ templates: z.array(p2hTemplateFileSchema) })

const featureCollection = z.looseObject({ type: z.literal('FeatureCollection'), features: z.array(z.any()) })

// file profil site aktif (fallback ke file bka kalau profil tidak punya file itu), dibaca saat dipanggil
const m = (name: string) => profilePath('master', name)
const s = (name: string) => profilePath('site', name)

export const masterFiles = {
  equipmentModels: () =>
    readValidated(m('equipment-models.json'), z.object({ models: z.array(equipmentModelSchema) })).models,
  units: () => readValidated(m('units.json'), z.object({ units: z.array(unitMasterSchema) })).units,
  operators: () =>
    readValidated(
      m('operators.json'),
      z.object({ operators: z.array(operatorMasterSchema), staff: z.array(operatorMasterSchema) }),
    ),
  fleets: () => readValidated(m('fleets.json'), z.object({ fleets: z.array(fleetMasterSchema) })).fleets,
  users: () => readValidated(m('users.json'), usersFileSchema),
  /** plan bulanan per kelompok hauling; kosong untuk profil tanpa pembagian internal/eksternal */
  haulPlans: () => readValidated(m('haul-plan.json'), z.object({ plans: z.array(haulPlanSchema) })).plans,
  commodityProfiles: () =>
    readValidated(m('commodity-profiles.json'), z.record(z.string(), materialProfileSchema)),
  delayCodes: () => readValidated(m('delay-codes.json'), z.object({ codes: z.array(delayCodeSchema) })).codes,
  breakdownCategories: () =>
    readValidated(m('breakdown-categories.json'), z.object({ categories: z.array(breakdownCategorySchema) }))
      .categories,
  quickMessages: () =>
    readValidated(
      m('quick-messages.json'),
      z.record(z.string(), z.array(z.looseObject({ code: z.string(), text: z.string() }))),
    ),
  p2hTemplates: () => readValidated(m('p2h-templates.json'), p2hTemplatesFileSchema).templates,
  demoScenarios: () =>
    readValidated(
      m('demo-scenarios.json'),
      z.object({
        scenarios: z.array(z.looseObject({ id: z.string(), title: z.string(), kind: z.string() })),
      }),
    ).scenarios,
} as const

/** Password akun demo, sama untuk semua site: dibaca tanpa profil site (halaman login tidak punya site). */
export function demoPassword(): string {
  return readValidated('data/master/users.json', usersFileSchema).password_demo
}

export const siteFiles = {
  meta: () => readValidated(s('site-meta.json'), siteMetaSchema),
  routes: () => readValidated(s('routes.json'), z.object({ routes: z.array(routeMasterSchema) })).routes,
  roadNodes: () => readValidated(s('road-nodes.geojson'), featureCollection),
  roadNetwork: () => readValidated(s('road-network.geojson'), featureCollection),
  kmMarkers: () => readValidated(s('km-markers.geojson'), featureCollection),
  geofences: () => readValidated(s('geofences.geojson'), featureCollection),
  cameras: () => readValidated(s('cameras.geojson'), featureCollection),
  /** layer peta (pit, dll.); dipakai deteksi pit di dispatch */
  layout: () => readValidated(s('site-layout.geojson'), featureCollection),
} as const
