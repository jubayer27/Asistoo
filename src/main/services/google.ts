import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { z } from 'zod'

export interface GoogleClient { id: string; secret: string }
export interface GoogleUrls { auth: string; token: string; revoke: string; api: string }
export const GOOGLE: GoogleUrls = { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', api: 'https://www.googleapis.com/calendar/v3' }
const SCOPES = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar.calendarlist.readonly']

type When = { date?: string | null; dateTime?: string | null; timeZone?: string | null }
export interface GoogleEvent {
  id: string; status?: string; etag?: string; iCalUID?: string; eventType?: string; recurringEventId?: string; recurrence?: string[]; summary?: string; description?: string; location?: string
  start?: When; end?: When; transparency?: string; hangoutLink?: string; guestsCanModify?: boolean; organizer?: { self?: boolean }
  attendees?: { email: string; displayName?: string; responseStatus?: string; self?: boolean; resource?: boolean }[]
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] }
}
export class SignInNeeded extends Error {}

/** Reads the file Google Cloud gives for a desktop app. */
export function readClient(text: string): GoogleClient {
  const bad = new Error('That is not the right file. In Google Cloud, create a client of the type "Desktop app" and download its JSON file.')
  try {
    const j = z.object({ installed: z.object({ client_id: z.string().endsWith('.apps.googleusercontent.com'), client_secret: z.string().min(1) }) }).parse(JSON.parse(text))
    return { id: j.installed.client_id, secret: j.installed.client_secret }
  } catch { throw bad }
}

/** Signs in through the user's own browser and waits for Google to send them back to this computer. */
export async function signIn(client: GoogleClient, urls: GoogleUrls, open: (url: string) => Promise<void>, signal: AbortSignal): Promise<{ refresh: string; access: string }> {
  const b64 = (b: Buffer) => b.toString('base64url'), verifier = b64(randomBytes(48)), state = b64(randomBytes(24))
  const server = createServer()
  try {
    await new Promise<void>((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok) })
    const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const code = new Promise<string>((ok, no) => {
      signal.addEventListener('abort', () => no(new Error(signal.reason instanceof Error && signal.reason.name === 'TimeoutError' ? 'Google sign-in took too long. Try again.' : 'Google sign-in was cancelled')), { once: true })
      server.on('request', (req, res) => {
        const q = new URL(req.url ?? '/', redirect), got = Buffer.from(q.searchParams.get('state') ?? ''), want = Buffer.from(state)
        // Any other page could call this address, so only an answer to this exact request counts.
        if (q.pathname !== '/' || got.length !== want.length || !timingSafeEqual(got, want)) { res.writeHead(404).end(); return }
        const answer = q.searchParams.get('code')
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' }).end(`<!doctype html><title>Asistoo</title><body style="font:16px system-ui;padding:15vh 10vw"><h1 style="font-size:22px">${answer ? 'Asistoo is connected' : 'Asistoo was not connected'}</h1><p>You can close this page and go back to the app.</p>`)
        if (answer) ok(answer)
        else no(new Error('Google did not give access to the calendar'))
      })
    })
    code.catch(() => {})
    await open(`${urls.auth}?${new URLSearchParams({ client_id: client.id, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '), state, code_challenge: b64(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent' })}`)
    const t = await token(client, urls, { grant_type: 'authorization_code', code: await code, code_verifier: verifier, redirect_uri: redirect })
    const given = (t.scope ?? '').split(' ')
    if (!SCOPES.every((s) => given.includes(s))) throw new Error('Asistoo needs both calendar permissions. Connect again and tick both boxes.')
    if (!t.refresh_token) throw new Error('Google did not complete the sign-in. Try again.')
    return { refresh: t.refresh_token, access: t.access_token }
  } finally { server.close(); server.closeAllConnections() }
}

async function token(client: GoogleClient, urls: GoogleUrls, body: Record<string, string>) {
  const r = await call(urls.token, { method: 'POST', body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, ...body }) })
  const j = (await r.json().catch(() => ({}))) as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string }
  if (j.error === 'invalid_grant') throw new SignInNeeded('Google needs you to connect this calendar again.')
  if (j.error === 'invalid_client' || j.error === 'deleted_client') throw new SignInNeeded('Google no longer accepts the client file. Add a new one, then connect again.')
  if (!r.ok || !j.access_token) throw new Error('Google did not accept the sign-in. Try again later.')
  return j
}
async function call(url: string, init: RequestInit): Promise<Response> {
  try { return await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) }) } catch { throw new Error('Could not reach Google Calendar. Check your internet connection.') }
}

/** One signed-in Google account. */
export class GoogleCalendar {
  private expires = 0
  private access = ''
  constructor(private client: GoogleClient, private refresh: string, private urls: GoogleUrls) {}

  private async request<T>(method: string, path: string, query: Record<string, string> = {}, body?: unknown, etag?: string, again = true): Promise<T> {
    if (Date.now() > this.expires) {
      const t = await token(this.client, this.urls, { grant_type: 'refresh_token', refresh_token: this.refresh })
      this.access = t.access_token
      this.expires = Date.now() + ((t.expires_in ?? 3600) - 60) * 1000
    }
    const r = await call(`${this.urls.api}${path}?${new URLSearchParams(query)}`, { method, headers: { authorization: `Bearer ${this.access}`, ...(body ? { 'content-type': 'application/json' } : {}), ...(etag ? { 'if-match': etag } : {}) }, body: body ? JSON.stringify(body) : undefined })
    if (r.ok) return (r.status === 204 ? undefined : await r.json()) as T
    if (r.status === 401 && again) { this.expires = 0; return this.request(method, path, query, body, etag, false) }
    const e = ((await r.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[] } }).error, why = e?.errors?.[0]?.reason ?? ''
    if (r.status === 401) throw new SignInNeeded('Google needs you to connect this calendar again.')
    if (r.status === 412) throw new Error('This event was just changed somewhere else. The latest version is being loaded, so check it and try again.')
    if (r.status === 404 || r.status === 410) throw new Error('That event is no longer in Google Calendar')
    if (why === 'accessNotConfigured') throw new Error('The Google Calendar API is off in your Google Cloud project. Turn it on, wait a few minutes and try again.')
    if (r.status === 429 || /rateLimit|quota/i.test(why)) throw new Error('Google is limiting requests. It will be tried again soon.')
    if (r.status === 403) throw new Error('Google does not let you change this event')
    throw new Error(e?.message ? `Google Calendar: ${e.message}` : 'Google Calendar reported a problem')
  }
  private async pages<T>(path: string, query: Record<string, string>): Promise<T[]> {
    const out: T[] = []
    for (let page = '', n = 0; n < 50; n++) {
      const r = await this.request<{ items?: T[]; nextPageToken?: string }>('GET', path, { ...query, ...(page && { pageToken: page }) })
      out.push(...(r.items ?? []))
      if (!r.nextPageToken) return out
      page = r.nextPageToken
    }
    throw new Error('This calendar is too large to load')
  }
  calendars() { return this.pages<{ id: string; summary: string; summaryOverride?: string; backgroundColor?: string; accessRole: string; primary?: boolean; selected?: boolean }>('/users/me/calendarList', { maxResults: '250' }) }
  events(calendar: string, from: string, to: string) { return this.pages<GoogleEvent>(`/calendars/${encodeURIComponent(calendar)}/events`, { singleEvents: 'true', timeMin: from, timeMax: to, maxResults: '2500' }) }
  private one(calendar: string, event: string) { return `/calendars/${encodeURIComponent(calendar)}/events/${encodeURIComponent(event)}` }
  event(calendar: string, event: string) { return this.request<GoogleEvent>('GET', this.one(calendar, event)) }
  create(calendar: string, body: object, notify: boolean) { return this.request<GoogleEvent>('POST', `/calendars/${encodeURIComponent(calendar)}/events`, { conferenceDataVersion: '1', sendUpdates: notify ? 'all' : 'none' }, body) }
  change(calendar: string, event: string, body: object, notify: boolean, etag?: string) { return this.request<GoogleEvent>('PATCH', this.one(calendar, event), { conferenceDataVersion: '1', sendUpdates: notify ? 'all' : 'none' }, body, etag) }
  remove(calendar: string, event: string, notify: boolean) { return this.request<void>('DELETE', this.one(calendar, event), { sendUpdates: notify ? 'all' : 'none' }) }
  async revoke() { await call(this.urls.revoke, { method: 'POST', body: new URLSearchParams({ token: this.refresh }) }) }
}
