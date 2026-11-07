/**
 * Urutan lapisan layar tablet, satu tempat. Yang harus diakui operator selalu menang atas toast:
 * lembar < modal toast < tumpukan toast (+ banner broadcast di dalamnya, di atas toast) < kartu perintah < bingkai overspeed.
 * Isinya nama kelas Tailwind utuh supaya terdeteksi saat build.
 */
export const LAYER = {
  /** kartu Arahan penugasan di atas peta: di bawah semua lembar (Lapor kendala menutupnya) */
  assignmentCard: 'z-30',
  sheet: 'z-40',
  toastModal: 'z-50',
  /** kolom atas: banner broadcast di baris pertama, toast di bawahnya */
  toastStack: 'z-60',
  orderCard: 'z-70',
  overspeed: 'z-80',
} as const
