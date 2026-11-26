'use client'

import { Maximize2 } from 'lucide-react'
import { useState } from 'react'
import { tr } from '@/lib/i18n'
import { CameraDialog } from './camera-dialog'
import { CameraScreen, type CameraTile } from './camera-screen'

export type { CameraTile } from './camera-screen'

/** Grid kamera. Klik kotak = tampilan besar satu kamera (modal) dengan info + lokasi; panah kiri/kanan pindah kamera. */
export function CameraGrid({ cameras }: { cameras: CameraTile[] }) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {cameras.map((c, i) => (
          <li key={c.id} className="group relative overflow-hidden rounded-control border border-line">
            <CameraScreen c={c} />
            <button
              type="button"
              onClick={() => setOpen(i)}
              aria-label={tr('Perbesar {0}', `${c.id} ${c.name}`)}
              className="absolute inset-0 cursor-zoom-in rounded-control focus-visible:outline-2 focus-visible:outline-accent-line focus-visible:-outline-offset-2"
            >
              <Maximize2
                aria-hidden
                className="absolute top-1/2 left-1/2 size-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-bg/70 p-2.5 text-ink opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
              />
            </button>
          </li>
        ))}
      </ul>
      <CameraDialog cameras={cameras} index={open} onIndex={setOpen} />
    </>
  )
}
