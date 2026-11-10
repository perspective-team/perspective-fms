/**
 * Formulir P2H (Pemeriksaan dan Perawatan Harian) dump truck, dari formulir kertas site.
 * A: keliling unit, mesin mati. B: di dalam kabin, mesin menyala.
 * Dicentang = aman, jadi poin yang di formulir berupa pertanyaan ditulis sebagai pernyataan aman.
 * Dipakai layar tablet (label, lewat `localized`) dan server (daftar kunci untuk validasi).
 */
export const P2H_SECTIONS = [
  {
    key: 'A',
    title: 'Pemeriksaan di luar kabin',
    hint: 'Keliling unit, mesin mati',
    items: [
      { key: 'a01', label: 'Level oli engine' },
      { key: 'a02', label: 'Level air radiator' },
      { key: 'a03', label: 'Level minyak kopling' },
      { key: 'a04', label: 'Level oli hidrolik' },
      { key: 'a05', label: 'Drain compressor tank (tangki udara)' },
      { key: 'a06', label: 'Drain water separator' },
      { key: 'a07', label: 'Level oli power steering' },
      { key: 'a08', label: 'Kebersihan alat' },
      { key: 'a09', label: 'Tidak ada keluhan dari operasi sebelumnya' },
      { key: 'a10', label: 'Kondisi radiator dan baut mounting kabin' },
      { key: 'a11', label: 'Kondisi kabin (kaca spion, kaca depan, wiper, tangga, bumper)' },
      { key: 'a12', label: 'Kondisi lampu kerja depan dan belakang' },
      { key: 'a13', label: 'Shock absorber, tie rod, king pin, dan baut lainnya' },
      { key: 'a14', label: 'Kondisi cylinder dump, baut bracket cylinder dump, dan hose hydraulic' },
      { key: 'a15', label: 'Baut mounting transmisi, mounting engine, propeller shaft, dan differential' },
      { key: 'a16', label: 'Kondisi ban dan baut roda' },
      { key: 'a17', label: 'Kondisi trunnion, cover bearing hub, dan final drive' },
      { key: 'a18', label: 'Kondisi dump, pin dump, tail gate, dan rantai lock tail gate' },
      {
        key: 'a19',
        label: 'Kondisi spring depan dan belakang, center pin, U-bolt, bracket spring, dan baut',
      },
      { key: 'a20', label: 'Kondisi fuel tank dan clamp pengikat' },
      { key: 'a21', label: 'Kondisi air cleaner dan pre-cleaner' },
      { key: 'a22', label: 'Tidak ada kebocoran oli, fuel, dan air radiator' },
      { key: 'a23', label: 'Chamber brake, hose angin, dan tidak ada kebocoran angin' },
      { key: 'a24', label: 'Center pin dan baut bracket' },
    ],
  },
  {
    key: 'B',
    title: 'Pemeriksaan di dalam kabin',
    hint: 'Mesin menyala',
    items: [
      { key: 'b01', label: 'Fungsi indikator dan kondisi monitor panel' },
      { key: 'b02', label: 'Fungsi brake, parking brake, dan auxiliary brake' },
      { key: 'b03', label: 'Fungsi steering' },
      { key: 'b04', label: 'Fungsi seat belt' },
      { key: 'b05', label: 'Fungsi lampu kerja depan dan belakang' },
      { key: 'b06', label: 'Fungsi mirror (spion)' },
      { key: 'b07', label: 'Fungsi wiper dan washer' },
      { key: 'b08', label: 'Fungsi klakson' },
      { key: 'b09', label: 'Fungsi hydraulic dump' },
      { key: 'b10', label: 'Fungsi transmisi' },
      { key: 'b11', label: 'Fungsi AC' },
      { key: 'b12', label: 'Kebersihan ruang kabin' },
      { key: 'b13', label: 'Tidak ada keluhan saat pengetesan unit' },
      { key: 'b14', label: 'Tidak ada kebocoran oli, air radiator, dan fuel saat mesin hidup' },
      { key: 'b15', label: 'Tidak ada kebocoran angin saat mesin hidup' },
    ],
  },
] as const

export type P2hItemKey = (typeof P2H_SECTIONS)[number]['items'][number]['key']

export const P2H_ITEM_KEYS = P2H_SECTIONS.flatMap((s) => s.items.map((i) => i.key)) as [
  P2hItemKey,
  ...P2hItemKey[],
]
