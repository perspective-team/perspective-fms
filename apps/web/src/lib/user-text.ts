/** Teks penolakan di halaman Pengguna. Dipakai pesan server (API) dan layar. */
import type { UserDenial } from '@fms/shared'
import { localized } from '@/lib/i18n'

const DENIAL_TEXT: Record<UserDenial, string> = localized({
  demo_actor: 'Akun demo cuma bisa melihat. Masuk dengan akun sendiri untuk mengubah pengguna.',
  not_admin: 'Cuma admin yang bisa mengelola pengguna. Minta admin kalau ada akun yang perlu diubah.',
  not_visible: 'Akun atau site tidak ditemukan. Muat ulang halaman lalu coba lagi.',
  self: 'Akun sendiri tidak bisa diubah di sini. Minta admin lain yang mengubahnya.',
  target_global:
    'Akun ini membuka semua site, jadi aksesnya tidak diatur per site. Yang lain cuma bisa diubah developer.',
  target_demo:
    'Akun demo memakai password demo dan tidak bisa membuka semua site. Buat akun baru untuk orangnya.',
  other_site: 'Akun ini juga dipakai di site lain. Minta admin pusat yang mengubahnya.',
  developer_only: 'Cuma developer yang bisa mengatur role semua site.',
  password_pending:
    'Akun ini belum pernah masuk dengan password-nya sendiri. Minta orangnya masuk dan mengganti password sementaranya dulu, lalu coba lagi. Untuk akun baru, beri semua site sekaligus saat akun dibuat.',
})

export function denialText(code: UserDenial): string {
  return DENIAL_TEXT[code]
}
