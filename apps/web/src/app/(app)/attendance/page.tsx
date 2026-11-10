import { Suspense } from 'react'
import { AttendanceView } from '@/components/attendance/attendance-view'
import { LoadingRows } from '@/components/states/states'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = pageTitle('Kehadiran')

export default function AttendancePage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <LoadingRows rows={8} />
        </div>
      }
    >
      <AttendanceView />
    </Suspense>
  )
}
