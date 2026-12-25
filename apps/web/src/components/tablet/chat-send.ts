'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { ApiError, api } from '@/lib/api'
import { useDraftId } from '@/lib/client-id'
import { tr } from '@/lib/i18n'
import { sendOrQueue } from './offline-queue'
import { useTablet } from './store'

/**
 * Kirim pesan operator ke dispatcher, dipakai lembar Chat dan popup pesan. Terkunci selama kirim (ketuk dua
 * kali di kabin yang getar); kirim ulang isi yang sama memakai id yang sama, jadi server tidak menggandakan.
 * Pesan cepat tanpa sinyal masuk antrean; pesan ketikan tidak (speed tidak pasti, kunci ketik tidak bisa dipercaya).
 * Kembalian `send`: false = tidak terkirim dan tidak mengantre.
 */
export function useSendMessage() {
  const [sending, setSending] = useState(false)
  const draft = useDraftId()
  const send = async (body: string, quickCode: string | null): Promise<'sent' | 'queued' | false> => {
    if (sending) return false
    setSending(true)
    try {
      const clientId = draft.idFor(`${quickCode ?? ''}|${body}`)
      const r = await sendOrQueue({
        kind: 'message',
        payload: { body, quickCode },
        label: tr('Pesan: {0}', body),
        clientId,
        online: !quickCode,
      })
      if (r === 'refused') return false
      draft.sent()
      return r
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : tr('Pesan belum terkirim'))
      return false
    } finally {
      setSending(false)
    }
  }
  return { send, sending }
}

/** Tandai semua pesan dispatcher sudah dibaca (server + store). Gagal = diam, dicoba lagi saat Chat dibuka. */
export function markDispatcherRead(): void {
  if (!useTablet.getState().messages.some((m) => m.senderKind === 'dispatcher' && !m.readAt)) return
  void api('/api/tablet/messages/read', { method: 'POST' })
    .then(() =>
      useTablet.setState((s) => ({
        messages: s.messages.map((m) =>
          m.senderKind === 'dispatcher' ? { ...m, readAt: m.readAt ?? new Date().toISOString() } : m,
        ),
      })),
    )
    .catch(() => {})
}
