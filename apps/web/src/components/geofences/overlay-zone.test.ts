import { describe, expect, it } from 'vitest'
import { zoneForSite } from './overlay-panel'

describe('zoneForSite', () => {
  it('picks the UTM zone of the site center', () => {
    expect(zoneForSite([116.85, -0.62])).toBe(32750) // Bukit Arang, Kaltim
    expect(zoneForSite([117.5, 2.1])).toBe(32650) // Berau
    expect(zoneForSite([127.9, 0.47])).toBe(32652) // Halmahera tengah
    expect(zoneForSite([128.2, -3.6])).toBe(32752) // Ambon
  })

  it('falls back to 52S outside the supported zones or without a site', () => {
    expect(zoneForSite([106.8, -6.2])).toBe(32752) // Jakarta, zona 48
    expect(zoneForSite(undefined)).toBe(32752)
  })
})
