// A stand-in for Google's sign-in and Calendar API, for tests only. It follows the parts of the documented behaviour that Asistoo uses.
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

export const CLIENT = { installed: { client_id: 'test.apps.googleusercontent.com', client_secret: 'test-only' } }
export const OWNER = 'me@example.com'
const SCOPE = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events'

export async function startGoogle() {
  const g = { scope: SCOPE, events: new Map(), log: [], codes: new Map(), revoked: false, fail: null, url: '' }
  let n = 0
  const etag = () => `"${++n}"`
  g.put = (e) => { const id = e.id ?? `e${++n}`; g.events.set(id, { id, status: 'confirmed', iCalUID: `${id}@google.com`, organizer: { email: OWNER, self: true }, ...e, etag: etag() }); return id }
  const ms = (w) => Date.parse(w.dateTime ?? `${w.date}T00:00:00Z`)
  const instances = (e) => {
    if (!e.recurrence) return [e]
    const step = { DAILY: 1, WEEKLY: 7 }[e.recurrence[0].match(/FREQ=(\w+)/)[1]] * 864e5, until = e.recurrence[0].match(/UNTIL=(\d{4})(\d\d)(\d\d)/)
    return Array.from({ length: 60 }, (_, i) => {
      const a = new Date(ms(e.start) + i * step), b = new Date(ms(e.end) + i * step), id = `${e.id}_${a.toISOString().replace(/[-:]|\.\d+/g, '')}`
      if (until && a.toISOString().slice(0, 10) > until.slice(1, 4).join('-')) return null
      const own = g.events.get(id)
      return own ?? { ...e, recurrence: undefined, id, recurringEventId: e.id, start: { dateTime: a.toISOString() }, end: { dateTime: b.toISOString() } }
    }).filter(Boolean)
  }
  const every = () => [...g.events.values()].filter((e) => !e.recurringEventId).flatMap(instances)
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), path = url.pathname, q = url.searchParams
    let raw = ''
    for await (const c of req) raw += c
    const send = (code, body) => res.writeHead(code, { 'content-type': 'application/json' }).end(body === undefined ? '' : JSON.stringify(body))
    if (path === '/auth') {
      const code = randomUUID()
      g.codes.set(code, q.get('code_challenge'))
      return res.writeHead(302, { location: `${q.get('redirect_uri')}?${new URLSearchParams({ state: q.get('state'), code })}` }).end()
    }
    if (path === '/token') {
      const b = new URLSearchParams(raw)
      if (b.get('client_secret') !== CLIENT.installed.client_secret) return send(401, { error: 'invalid_client' })
      if (b.get('grant_type') === 'refresh_token') return g.revoked ? send(400, { error: 'invalid_grant' }) : send(200, { access_token: 'access', expires_in: 3600 })
      const proof = createHash('sha256').update(b.get('code_verifier')).digest('base64url')
      return g.codes.get(b.get('code')) === proof ? send(200, { access_token: 'access', refresh_token: 'refresh-secret', expires_in: 3600, scope: g.scope }) : send(400, { error: 'invalid_grant' })
    }
    if (path === '/revoke') { g.revoked = true; return send(200, {}) }
    if (req.headers.authorization !== 'Bearer access') return send(401, { error: { code: 401 } })
    if (g.fail) return send(g.fail.code, { error: { message: 'x', errors: [{ reason: g.fail.reason }] } })
    if (path === '/users/me/calendarList') return send(200, { items: [{ id: OWNER, summary: OWNER, accessRole: 'owner', primary: true, selected: true, backgroundColor: '#9fe1e7' }, { id: 'holidays@example.com', summary: 'Holidays', accessRole: 'reader', backgroundColor: '#f83a22' }] })
    const m = path.match(/^\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/), id = m?.[2] && decodeURIComponent(m[2])
    if (!m) return send(404, { error: {} })
    if (!id && req.method === 'GET') {
      const all = decodeURIComponent(m[1]) === OWNER ? every().filter((e) => e.status !== 'cancelled' && ms(e.end) > Date.parse(q.get('timeMin')) && ms(e.start) < Date.parse(q.get('timeMax'))) : []
      const at = Number(q.get('pageToken') ?? 0) // small pages, so paging is tested too
      return send(200, { items: all.slice(at, at + 10), ...(at + 10 < all.length && { nextPageToken: String(at + 10) }) })
    }
    g.log.push({ method: req.method, id, notify: q.get('sendUpdates'), body: raw ? JSON.parse(raw) : null })
    if (!id) { const b = JSON.parse(raw), made = g.put({ ...b, ...(b.conferenceData && { hangoutLink: 'https://meet.google.com/abc-defg-hij' }) }); return send(200, g.events.get(made)) }
    const e = g.events.get(id) ?? every().find((x) => x.id === id)
    if (!e || e.status === 'cancelled') return send(404, { error: {} })
    if (req.method === 'GET') return send(200, e)
    if (req.headers['if-match'] && req.headers['if-match'] !== e.etag) return send(412, { error: {} })
    g.events.set(id, { ...e, ...(req.method === 'DELETE' ? { status: 'cancelled' } : JSON.parse(raw)), etag: etag() })
    return req.method === 'DELETE' ? res.writeHead(204).end() : send(200, g.events.get(id))
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  g.url = `http://127.0.0.1:${server.address().port}`
  g.stop = () => { server.closeAllConnections(); return new Promise((ok) => server.close(ok)) }
  return g
}
