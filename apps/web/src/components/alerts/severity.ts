import { localized } from '@/lib/i18n'

/** Label + titik warna tingkat alert (Alert Center dan lonceng navbar). */
export const SEV = localized(
  localized(
    localized({
      critical: { label: 'Kritis', dot: 'bg-st-breakdown' },
      warning: { label: 'Peringatan', dot: 'bg-sev-serious' },
      info: { label: 'Info', dot: 'bg-st-standby' },
    } as const),
  ),
)
