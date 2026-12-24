import { UNIT_ID_RE as UNIT_ID } from '@fms/shared'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { PageBody } from '@/components/shell/page-header'
import { LoadingRows } from '@/components/states/states'
import { UnitDetailView } from '@/components/units/unit-detail-view'
import { currentKeys } from '@/server/auth/access'
import { pageTitle } from '@/server/i18n'
import { unitActive } from '@/server/modules/units/units.repository'
import { applyRequestSite } from '@/server/site-context'

type Props = { params: Promise<{ id: string }> }

/** Pindah halaman lewat klik mengirim param masih ter-encode (`ADT%20101`), buka langsung sudah terdecode. */
async function unitIdOf(params: Props['params']): Promise<string> {
  const { id } = await params
  try {
    return decodeURIComponent(id)
  } catch {
    return id
  }
}

// kode unit tidak diterjemahkan, jadi judulnya langsung kode itu; kode tidak valid pakai judul 404
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = await unitIdOf(params)
  return UNIT_ID.test(id) ? { title: id } : pageTitle('Unit tidak ditemukan')()
}

export default async function UnitDetailPage({ params }: Props) {
  await applyRequestSite()
  const id = await unitIdOf(params)
  if (!UNIT_ID.test(id) || !(await unitActive(id))) notFound()
  const keys = await currentKeys()
  return (
    <Suspense
      fallback={
        <PageBody>
          <LoadingRows rows={8} />
        </PageBody>
      }
    >
      <UnitDetailView unitId={id} keys={keys} />
    </Suspense>
  )
}
