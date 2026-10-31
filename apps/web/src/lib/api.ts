/** Fetch JSON ke API sendiri dengan format `{ data } | { error }`. Dipakai di klien. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init
  let res: Response
  try {
    res = await fetch(path, {
      ...rest,
      headers: { ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      credentials: 'same-origin',
    })
  } catch {
    throw new ApiError(0, 'NETWORK', 'Koneksi ke server putus. Cek jaringan lalu coba lagi.')
  }
  const body = (await res.json().catch(() => null)) as {
    data?: T
    error?: { code: string; message: string }
  } | null
  if (!res.ok || !body || body.error) {
    throw new ApiError(
      res.status,
      body?.error?.code ?? 'HTTP_ERROR',
      body?.error?.message ?? `Permintaan gagal (HTTP ${res.status}). Coba lagi sebentar lagi.`,
    )
  }
  return body.data as T
}
