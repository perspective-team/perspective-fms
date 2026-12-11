import { toast } from 'sonner'

// Editor punya form di kanan bawah: toast di tengah bawah (atas peta) supaya tidak menutup tombol Simpan/Hapus.
const opts = { position: 'bottom-center' } as const

export const notify = {
  success: (m: string) => toast.success(m, opts),
  /** berhasil + satu tombol aksi (mis. Urungkan) */
  successAction: (m: string, label: string, onClick: () => void) =>
    toast.success(m, { ...opts, action: { label, onClick } }),
  error: (m: string) => toast.error(m, opts),
  warning: (m: string) => toast.warning(m, opts),
  /** toast dengan id tetap: yang baru menggantikan yang lama (mis. peringatan zona UTM saat zona diganti-ganti) */
  warningOnce: (id: string, m: string) => toast.warning(m, { ...opts, id }),
  dismiss: (id: string) => toast.dismiss(id),
}
