import { MATERIAL_CODE_RE } from '@fms/shared'
import { z } from 'zod'

export { materialCreateSchema, materialPatchSchema } from '@fms/shared'

/** Kode material di URL (`/api/materials/:code`), sudah huruf besar. */
export const materialCodeParam = z.string().regex(MATERIAL_CODE_RE)
