import { handle } from '@/server/http'
import { scenariosController } from '@/server/modules/demo/demo.controller'

export const dynamic = 'force-dynamic'
export const GET = handle(scenariosController)
