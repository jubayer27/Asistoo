// A stand-in for news sites, for tests only.
import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'

const day = 864e5, at = (ago) => new Date(Date.now() - ago).toUTCString(), iso = (ago) => new Date(Date.now() - ago).toISOString()
const TEXT = {
  local: ['Paragraph 1. In a test that ran for four weeks, ten office workers used small local models on ordinary laptops instead of an online service.', 'The models wrote email drafts, sorted notes and summarised meetings. Nine of the ten people said the results were good enough to keep using them every day.', 'Speed was the main complaint. A summary of a one hour meeting took about forty seconds on a laptop with 16 GB of memory.', 'Paragraph 3. The testers still checked names and dates by hand, because the models made mistakes in about one summary out of twelve.', 'The group plans a second test in spring with a larger number of people and longer documents.'],
  visa: ['Paragraph 1. From March 2027, students who apply for a visa must show savings for nine months of living costs instead of six.', 'Applications will move to one online form. The office expects most answers within four weeks, down from seven weeks this year.', 'Students who hold a full scholarship do not need to show savings. Partial scholarships reduce the amount by the value of the award.', 'Paragraph 3. The new rules apply to courses that start after 1 September 2027. Applications sent before March follow the current rules.', 'Universities were asked to update their checklists and to send offer letters earlier in the year.']
}
const p = (t) => `<p>${t}</p>`

export async function startNews() {
  const n = { url: '', hits: [], broken: false }
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0], host = n.url
    n.hits.push({ path, headers: req.headers })
    const send = (type, body, headers = {}) => res.writeHead(200, { 'content-type': type, ...headers }).end(body)
    if (n.broken) return res.writeHead(503).end()
    if (path === '/hn') return send('application/json', JSON.stringify({ hits: [
      { objectID: '1', title: 'Small local models are now good enough for daily work', url: `${host}/a/local?utm_source=hn`, points: 420, num_comments: 120, created_at: iso(3 * 36e5) },
      { objectID: '2', title: 'Ask HN: What do you self host?', url: null, points: 90, num_comments: 80, created_at: iso(5 * 36e5), story_text: '<p>Tell us &amp; why</p>' }] }))
    if (path === '/tech.xml') {
      if (req.headers['if-none-match'] === '"t1"') return res.writeHead(304, { 'content-encoding': 'gzip' }).end()
      return send('application/rss+xml', gzipSync(`<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Tech Daily</title><link>${host}</link>
        <item><title>Small local models are good enough for daily work</title><link>${host}/other/local</link><pubDate>${at(4 * 36e5)}</pubDate><description><![CDATA[<p>Same story from another site.</p>]]></description></item>
        <item><title><![CDATA[Scholarships &amp; visas: what changes for students in 2027]]></title><link>${host}/a/visa</link><pubDate>${at(8 * 36e5)}</pubDate><description>&lt;p&gt;New rules for &lt;b&gt;student visas&lt;/b&gt;.&lt;/p&gt;&lt;script&gt;bad()&lt;/script&gt;</description></item>
        <item><title>A celebrity bought a phone</title><link>/a/phone</link><pubDate>${at(1 * 36e5)}</pubDate></item>
        <item><title>Very old story about computers</title><link>${host}/a/old</link><pubDate>${at(30 * day)}</pubDate></item>
        <item><title>Not a web link</title><link>javascript:alert(1)</link><pubDate>${at(36e5)}</pubDate></item></channel></rss>`), { etag: '"t1"', 'content-encoding': 'gzip' })
    }
    if (path === '/blog') return send('text/html', `<html><head><link rel="alternate" type="application/atom+xml" href="/blog/atom"></head><body>Hello</body></html>`)
    if (path === '/blog/atom') return send('application/atom+xml', `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>A Blog</title>
        <entry><title type="html">How I plan a week of videos</title><link rel="replies" href="${host}/comments"/><link rel="alternate" href="${host}/a/videos"/><published>${iso(day)}</published><summary>One list, sorted by day.</summary></entry></feed>`)
    if (path === '/channel.xml') return send('text/xml', `<?xml version="1.0"?><feed xmlns:yt="y" xmlns:media="m" xmlns="http://www.w3.org/2005/Atom"><title>My Channel</title>
        ${[['AAAAAAAAAAA', 'How I plan my whole week, in one hour!', 2, n.views ?? 1200, 80], ['BBBBBBBBBBB', 'Old &amp; gold', 40, 5000, 300]].map(([v, t, d, views, likes]) => `<entry><yt:videoId>${v}</yt:videoId><title>${t}</title><published>${iso(d * day)}</published><media:group><media:community><media:starRating count="${likes}"/><media:statistics views="${views}"/></media:community></media:group></entry>`).join('')}
        <entry><yt:videoId>bad id</yt:videoId><title>x</title><published>never</published></entry></feed>`)
    if (path === '/go') return res.writeHead(302, { location: '/tech.xml' }).end()
    if (path === '/inward') return res.writeHead(302, { location: 'http://127.0.0.1:11434/api/tags' }).end()
    if (path === '/loop') return res.writeHead(302, { location: '/loop' }).end()
    if (path === '/plain') return send('text/html', '<html><body>No feed here</body></html>')
    if (path === '/big') return send('text/html', Buffer.alloc(6_000_000, 97))
    if (path.startsWith('/a/')) return send('text/html; charset=utf-8', `<html><body><nav><p>Menu menu menu menu menu menu menu menu</p></nav><article><h2>Story</h2>${(path.includes('visa') ? TEXT.visa : TEXT.local).map(p).join('')}<script>evil()</script></article><footer><p>Cookie text cookie text cookie text cookie</p></footer></body></html>`)
    res.writeHead(404).end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  n.url = `http://127.0.0.1:${server.address().port}`
  n.stop = () => new Promise((r) => { server.closeAllConnections(); server.close(r) })
  return n
}
