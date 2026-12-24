import { lookup } from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import { DomUtils, parseDocument } from 'htmlparser2'

/**
 * Reads public web pages. Links in feeds are written by strangers, so they must never reach the router,
 * other devices or programs on this computer. The address is checked when connecting, not only beforehand.
 */
const PRIVATE = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['224.0.0.0', 3]] as const) PRIVATE.addSubnet(net, bits)
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) PRIVATE.addSubnet(net, bits, 'ipv6')
export const isPrivate = (ip: string) => {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
  return mapped ? PRIVATE.check(mapped[1]!) : PRIVATE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')
}
const blocked = () => new Error('That address is not on the public internet')
const publicOnly: LookupFunction = (host, options, done) => {
  lookup(host, { ...options, all: true }, (err, list) => {
    if (err) return done(err, '')
    if (!list.length || list.some((a) => isPrivate(a.address))) return done(blocked(), '')
    if (options.all) (done as unknown as (e: null, l: typeof list) => void)(null, list)
    else done(null, list[0]!.address, list[0]!.family)
  })
}

export interface Page { status: number; url: string; type: string; etag: string; modified: string; text: string }
export class Web {
  /** trusted: one local address used only by the tests, such as http://127.0.0.1:5000 */
  constructor(private trusted: string | null = null) {}

  async get(link: string, headers: Record<string, string> = {}): Promise<Page> {
    let url = new URL(link)
    const until = Date.now() + 20_000
    for (let hop = 0; hop < 6; hop++) {
      const r = await this.once(url, headers, until - Date.now())
      if (!(r instanceof URL)) return r
      url = r
    }
    throw new Error('That address keeps redirecting')
  }
  private once(url: URL, extra: Record<string, string>, ms: number): Promise<Page | URL> {
    const local = this.trusted === url.origin, host = url.hostname.replace(/^\[|\]$/g, '')
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new Error('Only normal web addresses can be read')
    if (!local && isIP(host) && isPrivate(host)) throw blocked()
    return new Promise((resolve, reject) => {
      const signal = AbortSignal.timeout(Math.max(1, ms))
      const fail = (e: Error) => reject(signal.aborted ? new Error('That site took too long to answer') : friendly(e))
      const req = (url.protocol === 'https:' ? https : http).request(url, {
        signal, lookup: local ? undefined : publicOnly,
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; FeedReader/1.0)', accept: '*/*', 'accept-encoding': 'gzip, deflate, br', ...extra }
      }, (res) => {
        const status = res.statusCode ?? 0, to = res.headers.location
        if (status >= 300 && status < 400 && status !== 304 && to) {
          res.destroy()
          try { return resolve(new URL(to, url)) } catch { return fail(new Error('That address redirects to a broken link')) }
        }
        const coding = status === 304 ? '' : res.headers['content-encoding']
        const stream = coding === 'gzip' ? res.pipe(createGunzip()) : coding === 'br' ? res.pipe(createBrotliDecompress()) : coding === 'deflate' ? res.pipe(createInflate()) : res
        const parts: Buffer[] = []
        let size = 0
        res.on('error', fail)
        stream.on('error', fail)
        stream.on('data', (c: Buffer) => { parts.push(c); if ((size += c.length) > 5_000_000) { res.destroy(); fail(new Error('That page is too large to read')) } })
        stream.on('end', () => {
          const type = String(res.headers['content-type'] ?? '')
          resolve({ status, url: url.href, type, etag: String(res.headers.etag ?? ''), modified: String(res.headers['last-modified'] ?? ''), text: decode(Buffer.concat(parts), type) })
        })
      })
      req.on('error', fail)
      req.end()
    })
  }
}
function friendly(e: NodeJS.ErrnoException): Error {
  if (e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN') return new Error('That site could not be found. Check the address and your connection.')
  if (e.code === 'ECONNREFUSED' || e.code === 'ECONNRESET' || e.code === 'EHOSTUNREACH' || e.code === 'ENETUNREACH' || e.code === 'ETIMEDOUT') return new Error('That site did not answer')
  return /certificate|SSL|TLS/i.test(`${e.code} ${e.message}`) ? new Error('That site does not have a valid security certificate') : e
}
function decode(body: Buffer, type: string) {
  const head = body.subarray(0, 2048).toString('latin1')
  const name = type.match(/charset=["']?([\w-]+)/i)?.[1] ?? head.match(/<\?xml[^>]*encoding=["']([\w-]+)/i)?.[1] ?? head.match(/<meta[^>]*charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8'
  try { return new TextDecoder(name).decode(body) } catch { return new TextDecoder().decode(body) }
}

// Reading feeds and pages
type Node = ReturnType<typeof parseDocument>['children'][number]
type El = Extract<Node, { attribs: object }>
const { getElementsByTagName: all, textContent, findAll, removeElement } = DomUtils
const DROP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'nav', 'header', 'footer', 'aside', 'form', 'button', 'figure', 'iframe'])
/** The words of some HTML, on one line. */
export function plain(html: string): string {
  if (!/[<&]/.test(html)) return html.replace(/\s+/g, ' ').trim()
  const doc = parseDocument(html.replace(/<(?:br|\/p|\/li|\/h\d|\/div|\/tr)\b[^>]*>/gi, ' $&'))
  for (const e of findAll((x) => x.name === 'script' || x.name === 'style', doc.children)) removeElement(e)
  return textContent(doc).replace(/\s+/g, ' ').trim()
}
const link = (href: string | undefined, base: string) => { try { const u = new URL((href ?? '').trim(), base); return href?.trim() && /^https?:$/.test(u.protocol) ? u.href : '' } catch { return '' } }

export interface FeedItem { title: string; url: string; text: string; published: string | null }
/** Reads RSS 0.9 to 2.0 and Atom. Returns null when the text is not a feed. */
export function readFeed(xml: string, base: string): { title: string; items: FeedItem[] } | null {
  if (!/<(?:rss|feed|rdf:RDF)[\s>]/i.test(xml.slice(0, 5000))) return null
  const doc = parseDocument(xml, { xmlMode: true })
  const root = doc.children.find((n): n is El => 'name' in n && /^(rss|feed|rdf:rdf)$/i.test(n.name))
  if (!root) return null
  const child = (e: El, ...names: string[]) => { for (const n of names) { const hit = all(n, e.children, false, 1)[0]; if (hit) return textContent(hit).trim() } return '' }
  const channel = all('channel', root.children, false, 1)[0] ?? root
  const items = all((n) => n === 'item' || n === 'entry', root.children, true).slice(0, 2000).map((e): FeedItem => {
    const links = all('link', e.children, false), alt = links.find((l) => l.attribs.href && (!l.attribs.rel || l.attribs.rel === 'alternate'))
    const guid = all('guid', e.children, false, 1)[0], plainLink = links.map((l) => textContent(l).trim()).find(Boolean)
    const when = Date.parse(child(e, 'pubDate', 'published', 'updated', 'dc:date'))
    return {
      title: plain(child(e, 'title')).slice(0, 400), url: link(alt?.attribs.href ?? plainLink ?? (guid && guid.attribs.isPermaLink !== 'false' ? textContent(guid) : ''), base),
      text: plain(child(e, 'description', 'summary', 'content:encoded', 'content') || textContent(all('media:description', e.children, true, 1))).slice(0, 700),
      published: Number.isNaN(when) ? null : new Date(when).toISOString()
    }
  })
  return { title: plain(child(channel, 'title')).slice(0, 120), items: items.filter((i) => i.url && (i.title || i.text)) }
}
/** Feeds that a web page says it has. */
export function findFeeds(html: string, base: string): string[] {
  return all('link', parseDocument(html).children, true).filter((l) => /\balternate\b/i.test(l.attribs.rel ?? '') && /application\/(rss|atom)\+xml/i.test(l.attribs.type ?? '')).map((l) => link(l.attribs.href, base)).filter(Boolean)
}
/** The main text of an article, without menus and adverts. */
export function readArticle(html: string, tables = false): string {
  const doc = parseDocument(html)
  for (const e of findAll((x) => DROP.has(x.name), doc.children)) removeElement(e)
  const parts = (within: Node[]) => findAll((x) => (tables ? /^(p|li|h2|h3|blockquote|pre|tr)$/ : /^(p|li|h2|h3|blockquote|pre)$/).test(x.name), within).map((x) => (x.name === 'tr' ? x.children.map((c) => textContent(c).replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ') : textContent(x).replace(/\s+/g, ' ').trim())).filter((t) => t.length > (tables ? 12 : 30))
  const options = [...all('article', doc.children, true), ...all('main', doc.children, true)].map((e) => parts(e.children).join('\n'))
  const best = options.sort((a, b) => b.length - a.length)[0] ?? ''
  return best.length > 400 ? best : parts(doc.children).join('\n')
}
