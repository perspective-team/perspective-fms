'use client'

import { useEffect, useState } from 'react'
import { tr } from '@/lib/i18n'
import { useBrand } from './brand-context'

/*
 * Animasi pembuka merek di halaman login dan tablet (video klien Enigma 22 Des): garis biru dan merah ditarik
 * dari kiri, bertemu, mengecil jadi strip tanda grafik, bentuk gelap muncul, tanda geser ke kiri, tulisan muncul.
 * Tampil atau tidaknya diputuskan skrip `INTRO_BOOT_SCRIPT` (lib/brand.ts) sebelum halaman tergambar, supaya
 * tidak ada kedipan: sekali per tab browser, jadi logout lalu kembali ke login tidak memutarnya lagi.
 * Path dari enigma-logo-full.svg (viewBox 1693 x 369). Warna biru/merah dari brand.json (`intro.colors`).
 */

const MARK = [
  'M0.0730613 81.1715C-1.76694 39.9315 31.393 5.13163 71.773 1.02163C176.693 3.67163 282.733 -2.39837 387.213 1.14163C390.693 1.26163 400.083 -1.38847 400.783 1.79153L356.703 127.502C323.133 126.182 287.393 129.852 254.053 127.732C210.043 124.932 182.103 81.1715 144.223 81.1715H0.083071H0.0730613Z',
  'M406.006 357.649H66.6563C65.3563 357.649 56.5663 355.029 54.4363 354.359C23.6463 344.689 -0.95351 315.779 0.0864899 282.709H144.226C181.166 282.709 210.957 237.309 247.607 234.859L357.326 235.109L359.766 237.839C376.336 277.289 392.556 316.979 406.016 357.639L406.006 357.649Z',
  'M140.34 135.43C162.41 138.04 183.85 161.4 204.75 170.54C217.28 176.02 231.04 178.93 244.42 181.29C224.22 183.79 206.13 190.1 188.93 200.78C177.23 208.04 153.88 228.45 140.34 228.45H0.0703125V135.43H140.34Z',
]
const RED =
  'M369.816 193.57V221.99H245.066C212.886 221.99 177.116 269.79 142.936 269.79H0.0859375V241.37H139.056C168.256 241.37 203.776 193.57 242.476 193.57H369.816Z'
const BLUE =
  'M369.816 140.604V169.024H247.646C238.156 169.024 216.476 161.784 207.346 157.624C191.086 150.204 158.716 122.514 142.936 122.514H0.0859375V94.0938H144.226C176.336 94.0938 213.936 140.604 243.766 140.604H369.816Z'
const LETTERS = [
  'M1132.54 122.513V96.6734H1173.26L1175.26 101.133C1167.61 166.913 1194.6 279.643 1150 333.123C1105 387.093 1001.01 378.593 977.402 308.573L1015.45 295.593C1030.82 336.413 1090.37 341.684 1117 309.184C1130.66 292.514 1132.72 269.993 1132.53 249.143L1112.53 267.253C1014.97 329.933 920.742 184.243 1004.53 114.103C1039.04 85.2134 1104.23 84.1135 1132.53 122.513H1132.54ZM1061.13 130.603C1020.61 136.443 1004.16 187.463 1028.59 219.303C1058.04 257.703 1123.6 242.743 1129.63 195.183C1135.08 152.213 1103.01 124.573 1061.13 130.603Z',
  'M1241.78 96.6751C1245.35 97.7751 1243.75 116.225 1242.43 119.925C1245.43 120.735 1244.59 119.225 1245.39 118.295C1273.71 85.2451 1319.62 84.0952 1350.39 114.755L1358.12 125.115C1365.84 113.355 1377.41 103.375 1390.76 98.2852C1417.99 87.9052 1456.05 93.2252 1475.1 116.735C1480.88 123.865 1491.93 146.835 1491.93 155.465V281.435H1449.27V169.675C1449.27 134.595 1402.43 119.975 1379.43 146.385C1374.85 151.645 1367.82 165.555 1367.82 172.255V281.425H1326.45V168.375C1326.45 148.525 1305.92 132.455 1287 132.755C1268.55 133.045 1246.3 150.425 1246.3 169.665V281.425H1204.28L1203.63 96.6751H1241.77H1241.78Z',
  'M674.902 33.375V72.135H545.622V132.855H663.272V170.325H547.562L545.622 172.255V239.445L547.562 241.375H680.072V281.435H501.672V33.375H674.902Z',
  'M1692.31 281.432H1649.65V254.301L1638.03 267.882C1595.8 304.832 1502.07 286.091 1511.9 218.061C1516.02 189.581 1547.92 169.032 1575.31 169.032H1648.36C1649.51 121.712 1573.21 116.601 1557.06 154.921L1519.07 147.061C1523.79 126.821 1541.58 109.312 1560.48 101.232C1597.34 85.4715 1660.45 91.5115 1682 129.591C1685.47 135.721 1692.31 154.092 1692.31 160.632V281.432ZM1584.38 201.321C1537.35 207.311 1548.23 253.551 1592.15 253.102C1612.53 252.891 1637.39 240.101 1644.73 220.291C1645.79 217.431 1650.18 201.321 1646.44 201.321H1584.38H1584.38Z',
  'M879.164 281.435H836.504V169.675C836.504 167.215 832.194 156.395 830.704 153.505C818.144 129.105 781.104 126.695 761.504 143.825C756.044 148.605 746.004 163.945 746.004 170.965V279.494L744.064 281.435H703.344V96.6845H744.714V121.235L762.904 105.175C791.154 85.7445 842.174 90.5546 863.624 118.035C869.624 125.725 879.164 147.385 879.164 156.765V281.435Z',
  'M951.551 281.432H908.891V96.6719H949.611L951.551 98.6119V281.432Z',
  'M927.973 22.0784C957.173 18.2984 968.203 57.0684 943.423 71.1084C934.343 76.2484 924.403 75.5284 916.013 69.5384C896.163 55.3784 904.583 25.1084 927.973 22.0784Z',
]

/** garis tengah strip biru dan merah (lebar strip 28,4) untuk tahap tarik garis */
const BLUE_LINE = 'M0 108.3 H144 C176 108.3 214 154.8 244 154.8 H370'
const RED_LINE = 'M0 255.6 H141 C172 255.6 206 207.8 244 207.8 H370'

/** lama total animasi sampai hilang (ms), sama dengan `brand-intro-out` di globals.css */
const TOTAL_MS = 2750

function EnigmaIntro() {
  return (
    <svg viewBox="0 0 1693 369" className="brand-intro-svg text-ink" overflow="visible" aria-hidden>
      <g className="ei-mark">
        <g className="ei-lines" fill="none" strokeWidth={28.4} strokeLinecap="butt">
          <path d={BLUE_LINE} pathLength={1} stroke="var(--intro-blue)" />
          <path d={RED_LINE} pathLength={1} stroke="var(--intro-red)" />
        </g>
        <g className="ei-stripes">
          <path d={BLUE} fill="var(--intro-blue)" />
          <path d={RED} fill="var(--intro-red)" />
        </g>
        <g className="ei-body" fill="currentColor">
          {MARK.map((d) => (
            <path key={d.slice(0, 16)} d={d} />
          ))}
        </g>
      </g>
      <clipPath id="ei-clip">
        <rect className="ei-clip-rect" x="480" y="-20" width="1230" height="420" />
      </clipPath>
      <g className="ei-letters" fill="currentColor" clipPath="url(#ei-clip)">
        {LETTERS.map((d) => (
          <path key={d.slice(0, 16)} d={d} />
        ))}
      </g>
    </svg>
  )
}

const INTROS: Record<string, () => React.ReactElement> = { enigma: EnigmaIntro }

/** Lapisan animasi pembuka; tersembunyi lewat CSS kecuali `<html data-intro>` dipasang skrip boot. */
export function BrandIntro() {
  const brand = useBrand()
  const [done, setDone] = useState(false)
  const Intro = brand.intro ? INTROS[brand.intro.kind] : undefined

  useEffect(() => {
    const root = document.documentElement
    if (!Intro || root.dataset.intro !== '1') {
      setDone(true)
      return
    }
    const finish = () => {
      delete root.dataset.intro
      setDone(true)
    }
    const timer = window.setTimeout(finish, TOTAL_MS)
    window.addEventListener('keydown', finish, { once: true })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('keydown', finish)
    }
  }, [Intro])

  if (!Intro || done) return null
  const colors = brand.intro?.colors ?? {}
  const skip = () => {
    delete document.documentElement.dataset.intro
    setDone(true)
  }
  return (
    <button
      type="button"
      className="brand-intro fixed inset-0 z-[200] items-center justify-center bg-bg"
      style={{ '--intro-blue': colors.blue, '--intro-red': colors.red } as React.CSSProperties}
      onClick={skip}
      aria-label={tr('Lewati animasi pembuka')}
    >
      <Intro />
    </button>
  )
}
