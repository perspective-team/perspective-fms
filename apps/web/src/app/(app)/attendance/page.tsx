import { Suspense } from 'react'
import { AttendanceView } from '@/components/attendance/attendance-view'
import { PageBody } from '@/components/shell/page-header'
import { LoadingRows } from '@/components/states/states'
import { pageTitle } from '@/server/i18n'

export const generateMetadata = pageTitle('Kehadiran')

export default function AttendancePage() {
  return (
    <Suspense
      fallback={
        <PageBody>
          <LoadingRows rows={8} />
        </PageBody>
      }
    >
      <AttendanceView />
    </Suspense>
  )
}
