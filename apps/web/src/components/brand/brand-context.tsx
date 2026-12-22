'use client'

import { createContext, useContext } from 'react'
import { type BrandLite, DEFAULT_BRAND_LITE } from '@/lib/brand'

const BrandContext = createContext<BrandLite>(DEFAULT_BRAND_LITE)

/** Merek aktif (nama + logo) dari layout akar; ganti merek lewat `FMS_BRAND` atau site.json, bukan kode. */
export function BrandProvider({ brand, children }: { brand: BrandLite; children: React.ReactNode }) {
  return <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>
}

export function useBrand(): BrandLite {
  return useContext(BrandContext)
}
