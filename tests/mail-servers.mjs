// Local mail servers with made-up messages, for tests only. Nothing leaves this computer.
import hoodiecrow from 'hoodiecrow-imap'
import { simpleParser } from 'mailparser'
import { SMTPServer } from 'smtp-server'

export const ME = 'me@example.com', PASSWORD = 'test-only'
export const eml = ({ from, to = ME, subject, id, refs, daysAgo = 0, text, headers = '' }) => ({
  raw: `From: ${from}\r\nTo: ${to}\r\nSubject: ${subject}\r\nMessage-ID: <${id}>\r\n${refs ? `In-Reply-To: <${refs}>\r\nReferences: <${refs}>\r\n` : ''}Date: ${new Date(Date.now() - daysAgo * 864e5).toUTCString()}\r\n${headers}${headers.includes('Content-Type') ? '' : 'Content-Type: text/plain; charset=utf-8\r\n'}\r\n${text.replace(/\r?\n/g, '\r\n')}`,
  internaldate: imapDate(new Date(Date.now() - daysAgo * 864e5))
})
const two = (n) => String(n).padStart(2, '0')
const imapDate = (d) => `${two(d.getUTCDate())}-${d.toLocaleString('en', { month: 'short', timeZone: 'UTC' })}-${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} +0000`

export const inbox = () => [
  eml({ from: 'Nadia Sample <nadia@example.com>', subject: 'My transcript', id: 'n1', daysAgo: 2, headers: 'Content-Type: multipart/mixed; boundary=b\r\n', text: '--b\nContent-Type: text/plain; charset=utf-8\n\nHello, here is my transcript. When is the deadline?\n--b\nContent-Type: application/pdf; name="transcript.pdf"\nContent-Disposition: attachment; filename="transcript.pdf"\nContent-Transfer-Encoding: base64\n\nJVBERi10ZXN0\n--b--\n' }),
  eml({ from: 'Website <noreply@site.example>', subject: 'New contact form', id: 'f1', text: 'Name: Tania Akter\nEmail: tania@example.com\nPhone: 07700 900199\nPreferred country: Canada\nMessage: I want to study nursing.' }),
  eml({ from: 'Agency <hello@agency.example>', subject: 'Partnership', id: 'a1', daysAgo: 1, text: 'We are an agency in Nepal and would like to send students through you. What commission do you offer?' }),
  eml({ from: 'News <news@shop.example>', subject: 'Big sale', id: 's1', headers: 'List-Unsubscribe: <mailto:x@shop.example>\r\n', text: 'Everything must go' }),
  eml({ from: 'Old <old@example.com>', subject: 'Old question', id: 'o1', daysAgo: 30, text: 'Are you there?' })
]
export const sent = () => [eml({ from: ME, to: 'li@example.com', subject: 'Your offer', id: 'l1', daysAgo: 5, text: 'Did you accept the offer?' })]

export async function startServers(storage = {}) {
  const imap = hoodiecrow({
    plugins: ['ID', 'UIDPLUS', 'SPECIAL-USE', 'MOVE', 'NAMESPACE'], users: { [ME]: { password: PASSWORD } },
    storage: { INBOX: { messages: storage.inbox ?? inbox() }, '': { separator: '/', folders: { Sent: { 'special-use': '\\Sent', messages: storage.sent ?? sent() }, Archive: { 'special-use': '\\Archive' } } } }
  })
  const outbox = []
  const smtp = new SMTPServer({
    authOptional: false, allowInsecureAuth: true, disabledCommands: ['STARTTLS'], logger: false,
    onAuth: (a, _s, done) => done(a.username === ME && a.password === PASSWORD ? null : new Error('Invalid login'), { user: ME }),
    onData: (stream, session, done) => { simpleParser(stream).then((mail) => { outbox.push({ mail, to: session.envelope.rcptTo.map((r) => r.address) }); done() }, done) }
  })
  await new Promise((ok) => imap.listen(0, ok))
  await new Promise((ok) => smtp.listen(0, '127.0.0.1', ok))
  return {
    imap, outbox, imapPort: imap.server.address().port, smtpPort: smtp.server.address().port,
    deliver: (m) => imap.appendMessage('INBOX', [], m.internaldate, m.raw),
    stop: () => Promise.race([Promise.all([new Promise((ok) => imap.close(ok)), new Promise((ok) => smtp.close(ok))]), new Promise((ok) => setTimeout(ok, 500))])
  }
}
