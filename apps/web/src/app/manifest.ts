import type { MetadataRoute } from 'next'

/** PWA tablet operator: buka dari layar utama tablet Android, tampil layar penuh landscape. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Beyond The Pit Tablet Operator',
    short_name: 'Beyond The Pit',
    start_url: '/tablet',
    display: 'fullscreen',
    orientation: 'landscape',
    background_color: '#1b1a17',
    theme_color: '#1b1a17',
    icons: [{ src: '/brand/btp-app-icon-512.png', sizes: '512x512', type: 'image/png' }],
  }
}
