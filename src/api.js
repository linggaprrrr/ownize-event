// Empty base = same origin, which is the deployed shape: one host fronts both
// this app and the API. VITE_API_BASE covers the split-host case.
const BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')

const url = (eventId, path = '') => `${BASE}/api/public/events/${eventId}${path}`

async function json(res) {
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(typeof body.detail === 'string' ? body.detail : 'Terjadi kesalahan')
    err.status = res.status
    throw err
  }
  return body
}

/** The event id is the whole URL path: /event/{uuid}. No router for one route. */
export function eventIdFromPath() {
  const m = location.pathname.match(/\/event\/([0-9a-f-]{36})/i)
  return m ? m[1] : null
}

export const getEvent = eventId => fetch(url(eventId)).then(json)

export function searchByFace(eventId, file) {
  const body = new FormData()
  body.append('file', file)
  return fetch(url(eventId, '/search-by-face'), { method: 'POST', body }).then(json)
}

export const photoUrl = (eventId, photoId) => url(eventId, `/photo/${photoId}`)

// Cap matches the API's MAX_ZIP_PHOTOS so the link never promises more than
// the server will actually put in the archive.
export function zipUrl(eventId, photoIds) {
  const qs = photoIds.slice(0, 100).map(id => `photo_ids=${encodeURIComponent(id)}`).join('&')
  return url(eventId, `/zip?${qs}`)
}
