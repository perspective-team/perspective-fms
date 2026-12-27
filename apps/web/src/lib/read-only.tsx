'use client'

import { createContext, useContext } from 'react'

const ReadOnlyContext = createContext(false)

/** Role yang cuma melihat (owner), dari layout. Cuma menyembunyikan tombol: yang menolak tetap server (`requireUser`). */
export function ReadOnlyProvider({ value, children }: { value: boolean; children: React.ReactNode }) {
  return <ReadOnlyContext.Provider value={value}>{children}</ReadOnlyContext.Provider>
}

export function useReadOnly(): boolean {
  return useContext(ReadOnlyContext)
}
