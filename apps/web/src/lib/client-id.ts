import { useRef } from 'react'

/**
 * Id acak 128 bit untuk kunci idempoten pesan. `crypto.randomUUID()` tidak ada di HTTP biasa (app demo belum
 * HTTPS), `getRandomValues` ada.
 */
export function newClientId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

/**
 * Id pesan yang dipakai ulang selama isinya sama dan belum terkirim: kirim ulang setelah respons hilang
 * (sinyal putus) memakai id yang sama, jadi server tidak menggandakan pesan. `sent()` sesudah sukses.
 */
export function nextDraftId(prev: { key: string; id: string } | null, key: string, make = newClientId) {
  return prev?.key === key ? prev : { key, id: make() }
}

export function useDraftId() {
  const draft = useRef<{ key: string; id: string } | null>(null)
  return {
    idFor: (key: string) => {
      draft.current = nextDraftId(draft.current, key)
      return draft.current.id
    },
    sent: () => {
      draft.current = null
    },
  }
}
