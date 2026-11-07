import 'server-only'
import { NextResponse } from 'next/server'
import { requireAccess } from '../../auth/guard'
import { ok } from '../../http'
import { attendanceQuery, exportQuery, operatorIdParam } from './attendance.schema'
import * as service from './attendance.service'

const params = (req: Request) => Object.fromEntries(new URL(req.url).searchParams)

export async function attendanceController(req: Request) {
  await requireAccess('attendance')
  return ok(await service.attendance(attendanceQuery.parse(params(req))))
}

export async function operatorDetailController(req: Request, rawId: string) {
  await requireAccess('attendance')
  const id = operatorIdParam.parse(rawId)
  return ok(await service.operatorDetail(id, attendanceQuery.parse(params(req))))
}

export async function exportController(req: Request) {
  await requireAccess('attendance')
  const { date } = exportQuery.parse(params(req))
  const { file, filename } = await service.exportAttendance(date)
  return new NextResponse(new Uint8Array(file), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  })
}
