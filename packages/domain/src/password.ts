export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/

const MIN_LENGTH = 12
/** batas bcrypt: byte setelah ke-72 diabaikan diam-diam */
const MAX_BYTES = 72

/** Alasan password baru ditolak (sambungan kalimat, "minimal ..."), atau null kalau boleh dipakai. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < MIN_LENGTH) return `minimal ${MIN_LENGTH} karakter`
  // TextEncoder, bukan Buffer: dipakai juga di browser
  if (new TextEncoder().encode(pw).length > MAX_BYTES) return `maksimal ${MAX_BYTES} byte`
  return null
}
