import { useState } from 'react'
import { GMAIL, type MailAccount } from '@shared/mail'
import { api, useUi } from '../lib'

export function Connect({ again, done }: { again?: MailAccount; done?: () => void }) {
  const ui = useUi()
  const [gmail, setGmail] = useState(!again || again.imapHost === GMAIL.imapHost)
  const [f, setF] = useState({ email: again?.email ?? '', name: again?.name ?? '', password: '', imapHost: again?.imapHost ?? '', imapPort: again?.imapPort ?? 993, smtpHost: again?.smtpHost ?? '', smtpPort: again?.smtpPort ?? 465 })
  const [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f, v: string | number) => setF((o) => ({ ...o, [k]: v }))
  return (
    <form className="stack connect" onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true)
      const ok = await ui.run(async () => { await api.connectMail({ ...f, email: f.email.trim(), ...(gmail ? GMAIL : {}) }); return true })
      setBusy(false)
      if (ok) { setF((o) => ({ ...o, password: '' })); ui.toast({ text: `${f.email} connected` }); done?.() }
    }}>
      {!again && <div className="seg" role="group" aria-label="Email service"><button type="button" aria-pressed={gmail} onClick={() => setGmail(true)}>Gmail or Google Workspace</button><button type="button" aria-pressed={!gmail} onClick={() => setGmail(false)}>Another service</button></div>}
      {gmail && <ol className="steps"><li>Turn on 2-Step Verification in your Google account, if it is off.</li><li><a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">Create an app password</a> and name it Asistoo.</li><li>Paste the 16 letters below. Your normal Google password will not work.</li></ol>}
      <div className="grid2">
        <label>Email address<input type="email" required readOnly={!!again} value={f.email} onChange={(e) => set('email', e.target.value)} /></label>
        <label>Your name, as people see it<input maxLength={120} value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
        <label>{gmail ? 'App password' : 'Password'}<input type="password" required autoComplete="off" value={f.password} onChange={(e) => set('password', e.target.value)} /></label>
      </div>
      {!gmail && <div className="grid2">
        <label>Incoming server (IMAP)<input required placeholder="imap.example.com" value={f.imapHost} onChange={(e) => set('imapHost', e.target.value)} /></label>
        <label>Incoming port<input type="number" required value={f.imapPort} onChange={(e) => set('imapPort', Number(e.target.value))} /></label>
        <label>Outgoing server (SMTP)<input required placeholder="smtp.example.com" value={f.smtpHost} onChange={(e) => set('smtpHost', e.target.value)} /></label>
        <label>Outgoing port<input type="number" required value={f.smtpPort} onChange={(e) => set('smtpPort', Number(e.target.value))} /></label>
      </div>}
      <p className="soft">The password is locked with this computer's secure storage. It is only sent to your mail server, and you can cancel an app password in your Google account at any time.</p>
      <footer><button className="btn primary" disabled={busy}>{busy ? 'Checking…' : again ? 'Reconnect' : 'Connect email'}</button></footer>
    </form>
  )
}
