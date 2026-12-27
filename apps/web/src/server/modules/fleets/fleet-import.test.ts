// Import fleet Excel: baca sheet dan ubah sel jadi draft (tanpa DB).
import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { buildTemplate, type ImportLookups, readFleetSheet, rowToDraft } from './fleet-import'

const L: ImportLookups = {
  fronts: [
    { id: 'GF-LZ-01', name: 'Area Front EX-01' },
    { id: 'GF-LZ-05', name: 'Area Front EX-05' },
  ],
  materials: [
    { code: 'COAL', name: 'Batubara' },
    { code: 'OB', name: 'Overburden' },
  ],
  dumps: [{ id: 'GF-DZ-ROM', name: 'ROM Stockpile', materialCode: 'COAL' }],
  trucks: [
    { unitId: 'DT-305', modelId: 'FMX440-8x4' },
    { unitId: 'DT-306', modelId: 'FMX440-8x4' },
  ],
}

async function xlsx(rows: (string | number | null)[][], sheet = 'Fleet'): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(sheet)
  for (const r of rows) ws.addRow(r)
  const buf = await wb.xlsx.writeBuffer()
  return buf as ArrayBuffer
}

const HEAD = ['Nama fleet', 'Front loading', 'Material', 'Titik buang', 'Truk', 'Aktif']
const NEW_HEAD = HEAD.map((h) => (h === 'Titik buang' ? 'Dumping point' : h))

describe('readFleetSheet', () => {
  it('baris judul dicari dari isinya, baris kosong dilewati, nomor baris Excel dibawa', async () => {
    const out = await readFleetSheet(
      await xlsx([
        ['Daftar fleet'],
        HEAD,
        ['Fleet A', 'gf-lz-05', 'coal', 'GF-DZ-ROM', 'DT-305, DT-306', 'Ya'],
        [],
        ['Fleet B', 'Area Front EX-01', 'OB', 'ROM Stockpile', null, null],
      ]),
    )
    expect('rows' in out && out.rows.map((r) => [r.n, r.name, r.front])).toEqual([
      [3, 'Fleet A', 'gf-lz-05'],
      [5, 'Fleet B', 'Area Front EX-01'],
    ])
  })

  it('judul kolom lama (Titik buang) dan baru (Dumping point) sama-sama terbaca', async () => {
    for (const head of [HEAD, NEW_HEAD]) {
      const out = await readFleetSheet(await xlsx([head, ['A', 'GF-LZ-05', 'COAL', 'GF-DZ-ROM', null, null]]))
      expect('rows' in out && out.rows[0]?.dump).toBe('GF-DZ-ROM')
    }
  })

  it('judul tidak cocok, kolom hilang, kosong, dan bukan Excel: pesan jelas', async () => {
    expect(
      await readFleetSheet(
        await xlsx([
          ['a', 'b'],
          ['1', '2'],
        ]),
      ),
    ).toMatchObject({
      error: expect.stringContaining('Judul kolom'),
    })
    expect(
      await readFleetSheet(await xlsx([['Nama fleet', 'Front loading', 'Material', 'Truk'], ['x']])),
    ).toMatchObject({ error: expect.stringContaining('Dumping point') })
    expect(await readFleetSheet(await xlsx([HEAD]))).toMatchObject({
      error: expect.stringContaining('Belum ada baris'),
    })
    expect(await readFleetSheet(new TextEncoder().encode('bukan excel').buffer)).toMatchObject({
      error: expect.stringContaining('bukan Excel'),
    })
  })

  it('lebih dari 50 baris ditolak', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => [`F${i}`, 'GF-LZ-01', 'COAL', 'GF-DZ-ROM', '', 'Ya'])
    expect(await readFleetSheet(await xlsx([HEAD, ...rows]))).toMatchObject({
      error: expect.stringContaining('50'),
    })
  })

  it('template terbaca ulang (sheet Fleet cuma judul) dan punya sheet Petunjuk', async () => {
    const buf = await buildTemplate(L)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf as unknown as ArrayBuffer)
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Fleet', 'Petunjuk'])
    expect(wb.getWorksheet('Fleet')?.getRow(1).values).toEqual([undefined, ...NEW_HEAD])
  })
})

const raw = (o: Partial<Record<string, string>>) => ({
  n: 2,
  name: 'Fleet A',
  front: 'GF-LZ-05',
  material: 'COAL',
  dump: 'GF-DZ-ROM',
  trucks: '',
  active: '',
  ...o,
})

describe('rowToDraft', () => {
  it('kode huruf kecil, nama front/material/titik buang, truk dipisah koma/spasi, Aktif kosong = Ya', () => {
    const r = rowToDraft(
      raw({
        front: 'area front ex-05',
        material: 'batubara',
        dump: 'rom stockpile',
        trucks: 'dt-305; DT-306 dt-305',
      }),
      L,
    )
    expect(r.errors).toEqual([])
    expect(r.draft).toEqual({
      name: 'Fleet A',
      loadGeofenceId: 'GF-LZ-05',
      materialCode: 'COAL',
      dumpGeofenceId: 'GF-DZ-ROM',
      truckIds: ['DT-305', 'DT-306'],
      isActive: true,
    })
    expect(r.dumpName).toBe('ROM Stockpile')
    expect(rowToDraft(raw({ active: 'Tidak' }), L).draft.isActive).toBe(false)
  })

  it('isian salah: satu pesan per kolom', () => {
    const r = rowToDraft(
      raw({ front: '', material: 'EMAS', dump: 'GF-DZ-X', trucks: 'DT-999', active: 'mungkin' }),
      L,
    )
    expect(r.errors).toHaveLength(5)
    expect(r.errors.join(' ')).toMatch(/Front loading kosong.*EMAS.*GF-DZ-X.*DT-999.*Ya atau Tidak/)
    expect(r.draft.truckIds).toEqual([])
  })
})
