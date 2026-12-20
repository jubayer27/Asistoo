import { Paperclip, Send, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { fillTemplate, findGaps, type Draft, type PickedFile } from '@shared/mail'
import { api, useLive, useUi } from '../lib'

export const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)

/** Writes a reply or a new email. What you type is saved as a draft until it is sent or thrown away. */
export function Composer({ start, name, close, saved, add, added }: { start: Draft; name: string; close: () => void; saved: boolean; /** Text to put into the message once. */ add?: string; added?: () => void }) {
  const ui = useUi()
  const accounts = useLive(() => api.mailAccounts(), [])
  const templates = useLive(() => api.mailTemplates(), [])
  const ai = useLive(() => api.aiStatus(), [])
  const [d, setD] = useState(start)
  const [cc, setCc] = useState(!!start.cc)
  const [wish, setWish] = useState('')
  const [files, setFiles] = useState<PickedFile[]>([])
  const [busy, setBusy] = useState<'' | 'send' | 'draft'>('')
  const [gapsOk, setGapsOk] = useState(false)
  const body = useRef<HTMLTextAreaElement>(null)
  const ref = useRef({ d, dirty: saved, gone: false })
  ref.current.d = d
  const save = () => { const r = ref.current; if (r.dirty && !r.gone) return ui.run(() => api.saveDraft(r.d)) }
  const set = (p: Partial<Draft>) => { ref.current.dirty = true; setGapsOk(false); setD((o) => ({ ...o, ...p })) }
  useEffect(() => { const t = setTimeout(save, 500); return () => clearTimeout(t) }, [d])
  useEffect(() => { window.addEventListener('pagehide', save); return () => { window.removeEventListener('pagehide', save); void save() } }, [])
  const account = accounts?.find((a) => a.id === d.accountId)
  /** Puts text above the signature and keeps anything already written. */
  const insert = (text: string) => {
    const sig = account?.signature ? `\n\n${account.signature}` : '', own = sig && d.body.endsWith(account!.signature) ? d.body.slice(0, -account!.signature.length).trim() : d.body.trim()
    set({ body: [own, text.trim()].filter(Boolean).join('\n\n') + sig })
  }
  // The signature is only known once the accounts have loaded, and the text goes above it.
  useEffect(() => { if (add && accounts) { insert(add); added?.(); body.current?.focus() } }, [add, !!accounts])
  const gaps = findGaps(d.body)
  const send = async () => {
    if (gaps.length && !gapsOk) { setGapsOk(true); return }
    setBusy('send')
    const ok = await ui.run(async () => { await save(); await api.sendMail({ ...d, files: files.map((f) => f.id) }); ref.current.gone = true; return true })
    setBusy('')
    if (ok) { close(); ui.toast({ text: `Sent to ${d.to}` }) }
  }
  const discard = () => ui.run(async () => {
    const kept = ref.current.dirty ? d : null
    ref.current.gone = true
    await api.deleteDraft(d.threadId)
    close()
    if (kept?.body.trim()) ui.toast({ text: 'Draft deleted', undo: () => void ui.run(() => api.saveDraft(kept)) })
  })
  return (
    <form className="composer" aria-label={d.threadId ? 'Reply' : 'New email'} onSubmit={(e) => { e.preventDefault(); void send() }}>
      <div className="lines">
        {!d.threadId && accounts && accounts.length > 1 && <label>From<select value={d.accountId} onChange={(e) => set({ accountId: e.target.value })}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}</select></label>}
        <div className="to-line"><label>To<input value={d.to} onChange={(e) => set({ to: e.target.value })} /></label>{!cc && <button type="button" className="link" onClick={() => setCc(true)}>Cc</button>}</div>
        {cc && <label>Cc<input value={d.cc} onChange={(e) => set({ cc: e.target.value })} /></label>}
        <label>Subject<input value={d.subject} maxLength={500} onChange={(e) => set({ subject: e.target.value })} /></label>
      </div>
      {d.threadId && ai?.model && <div className="ask-ai"><Sparkles size={15} aria-hidden />
        <input aria-label="What should the reply say?" placeholder="What should it say? For example: yes, and ask for the passport" value={wish} onChange={(e) => setWish(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.parentElement!.querySelector('button')!.click() } }} />
        <button type="button" className="btn small" disabled={!!busy} onClick={async () => { setBusy('draft'); const t = await ui.run(() => api.aiDraft(d.threadId!, wish)); setBusy(''); if (t) { insert(t); body.current?.focus() } }}>{busy === 'draft' ? 'Writing…' : 'Write a draft'}</button></div>}
      <textarea ref={body} className="body" aria-label="Message" value={d.body} rows={9} onChange={(e) => set({ body: e.target.value })} />
      {files.length > 0 && <div className="files">{files.map((f) => <span key={f.id} className="file">{f.name}<small>{size(f.size)}</small><button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))}><X size={13} /></button></span>)}</div>}
      {gaps.length > 0 && <p className={gapsOk ? 'late' : 'now'}>{gapsOk ? 'This still has gaps to fill. Press Send again to send it as it is: ' : 'Fill in before sending: '}{gaps.join(' ')}</p>}
      <footer>
        <button className="btn primary" disabled={!!busy || !d.to.trim() || !d.body.trim()}><Send size={14} />{busy === 'send' ? 'Sending…' : 'Send'}</button>
        <button type="button" className="icon" title="Attach files" aria-label="Attach files" onClick={() => ui.run(async () => { const f = await api.pickFiles(); setFiles((x) => [...x, ...f]) })}><Paperclip size={16} /></button>
        {templates && templates.length > 0 && <select aria-label="Insert a template" value="" onChange={(e) => { const t = templates.find((x) => x.id === e.target.value); if (t) insert(fillTemplate(t.body, name, account?.name ?? '')) }}><option value="">Template</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
        <label className="remind"><input type="checkbox" className="box" checked={d.remindDays !== null} onChange={(e) => set({ remindDays: e.target.checked ? 3 : null })} />Remind me if no reply{d.remindDays !== null && <> in <input type="number" min={1} max={90} aria-label="Days to wait" value={d.remindDays} onChange={(e) => set({ remindDays: Math.min(90, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} /> {d.remindDays === 1 ? 'day' : 'days'}</>}</label>
        <span className="grow" /><button type="button" className="btn small" onClick={() => { void save(); close() }}>Close</button><button type="button" className="icon" title="Discard draft" aria-label="Discard draft" onClick={discard}><Trash2 size={15} /></button>
      </footer>
    </form>
  )
}
