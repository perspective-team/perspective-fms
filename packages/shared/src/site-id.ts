/**
 * Id site: nama schema database dan bagian pertama alamat web (`/mbma/live`).
 * Berkas ini juga dibaca `scripts/site-db.sh` (tanpa Node): regex satu baris, satu id per baris.
 */
export const SITE_ID_RE = /^[a-z][a-z0-9]{1,15}$/

/** Bentrok dengan schema, folder halaman dan aset web, atau project compose `fms-be*` dan `fms-fe*`. */
export const RESERVED_SITE_IDS: readonly string[] = [
  'core',
  'public',
  'sites',
  'tv',
  'users',
  'password',
  'be',
  'fe',
  'api',
  'login',
  'tablet',
  'brand',
  'map',
  'media',
  'access',
  'activity',
  'alerts',
  'attendance',
  'cameras',
  'chat',
  'cutover',
  'dispatch',
  'fuel',
  'geofences',
  'live',
  'maintenance',
  'master',
  'operators',
  'overview',
  'p2h',
  'p2h-doc',
  'performance',
  'playback',
  'production',
  'reports',
  'safety',
  'settings',
  'shifts',
  'site',
  'units',
]
