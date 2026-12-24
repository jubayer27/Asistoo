import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { MAIL_DAYS, type MailAccount } from '@shared/mail'
import { api, useLive, useUi } from '../lib'
import { Connect } from './Connect'
import { LocalAiSettings } from './LocalAi'
import { SaveField } from './form'

export function MailSettings() {
  const ui = useUi()
  const accounts = useLive(() => api.mailAccounts(), []), labels = useLive(() => api.mailLabels(), []), templates = useLive(() => api.mailTemplates(), []), prefs = useLive(() => api.mailPrefs(), [])
  const [adding, setAdding] = useState(false)
  if (!accounts) return null
  return <>
    <section><h2>Email accounts</h2>
      {accounts.map((a) => <Account key={a.id} a={a} />)}
      {adding || !accounts.length ? <Connect done={() => setAdding(false)} /> : <button className="btn small" onClick={() => setAdding(true)}>Add another account</button>}
    </section>
    {accounts.length > 0 && <>
      {prefs && <section><h2>What is kept from email</h2><p>Asistoo only looks at recent email. Older email stays in your mailbox. Conversations with an open task, a draft or an answer you wait for stay here longer.</p>
        <div className="inline"><label>Email of the last<select value={prefs.days} onChange={(e) => { const days = Number(e.target.value); void ui.run(() => api.setMailPrefs({ days })) }}>{MAIL_DAYS.map((n) => <option key={n} value={n}>{n} {n === 1 ? 'day' : 'days'}</option>)}</select></label></div>
        <label className="tick" style={{ marginTop: 14 }}><input type="checkbox" className="box" checked={prefs.tasks} onChange={(e) => { const tasks = e.target.checked; void ui.run(() => api.setMailPrefs({ tasks })) }} /> Make tasks and notes from email that needs them, with the local AI</label></section>}
      <section><h2>Email labels</h2><p>Describe what belongs under each label. The local AI uses this to sort new email. A linked pipeline is suggested when you add the sender.</p>
        <div className="rows">{labels?.map((l) => <div key={l.id} className="set-row">
          <SaveField bare className="label-name" label="Label name" maxLength={80} value={l.name} save={(v) => ui.run(() => api.saveMailLabel({ id: l.id, name: v, hint: l.hint, pipelineId: l.pipelineId }))} />
          <SaveField bare className="name" label={`What belongs in ${l.name}`} maxLength={500} placeholder="What belongs here" value={l.hint} save={(v) => ui.run(() => api.saveMailLabel({ id: l.id, name: l.name, hint: v, pipelineId: l.pipelineId }))} />
          <select aria-label={`Pipeline for ${l.name}`} value={l.pipelineId ?? ''} onChange={(e) => ui.run(() => api.saveMailLabel({ id: l.id, name: l.name, hint: l.hint, pipelineId: e.target.value || null }))}><option value="">No pipeline</option>{ui.pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <button className="icon" aria-label={`Delete label ${l.name}`} onClick={() => ui.run(() => api.deleteMailLabel(l.id))}><Trash2 size={14} /></button></div>)}</div>
        <button className="btn small" onClick={() => ui.run(() => { let n = 'New label'; for (let i = 2; labels?.some((l) => l.name === n); i++) n = `New label ${i}`; return api.saveMailLabel({ name: n, hint: '', pipelineId: null }) })}>Add label</button>
      </section>
      <section><h2>Reply templates</h2><p>Write {'{first name}'}, {'{name}'} or {'{my name}'} where the name should go.</p>
        <div className="rows">{templates?.map((t) => <div key={t.id} className="set-row">
          <SaveField bare className="name" label="Template name" maxLength={80} value={t.name} save={(v) => ui.run(() => api.saveMailTemplate({ ...t, name: v }))} />
          <button className="icon" aria-label={`Delete template ${t.name}`} onClick={() => ui.run(async () => { await api.deleteMailTemplate(t.id); ui.toast({ text: 'Template deleted', undo: () => void ui.run(() => api.saveMailTemplate({ name: t.name, body: t.body })) }) })}><Trash2 size={14} /></button>
          <SaveField bare multiline rows={4} className="full" label={`Text of ${t.name}`} placeholder="Hello {first name}," value={t.body} save={(v) => ui.run(() => api.saveMailTemplate({ ...t, body: v }))} /></div>)}</div>
        <button className="btn small" onClick={() => ui.run(() => api.saveMailTemplate({ name: 'New template', body: '' }))}>Add template</button>
      </section>
    </>}
    <LocalAiSettings />
  </>
}

function Account({ a }: { a: MailAccount }) {
  const ui = useUi()
  const [sure, setSure] = useState(false)
  return (
    <div className="account">
      <div className="split"><b>{a.email}</b><small className={a.state === 'error' || a.state === 'signin' ? 'late' : ''}>{a.state === 'syncing' ? 'Checking…' : a.error || (a.lastSync ? `Checked ${new Date(a.lastSync).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Not checked yet')}</small></div>
      {a.state === 'signin' ? <Connect again={a} /> : <div className="fields">
        <SaveField label="Your name" maxLength={120} value={a.name} save={(v) => ui.run(() => api.updateMailAccount(a.id, { name: v }))} />
        <SaveField label="Signature" multiline value={a.signature} save={(v) => ui.run(() => api.updateMailAccount(a.id, { signature: v }))} />
        <SaveField label="How you write" multiline placeholder="For the AI. For example: friendly, short sentences, British spelling" value={a.style} save={(v) => ui.run(() => api.updateMailAccount(a.id, { style: v }))} /></div>}
      {sure ? <div className="ask late">Its email and drafts are removed from this computer. Your mailbox is not changed.<button className="btn small danger" onClick={() => ui.run(() => api.removeMailAccount(a.id))}>Disconnect</button><button className="btn small" onClick={() => setSure(false)}>Cancel</button></div>
        : <button className="btn small" onClick={() => setSure(true)}>Disconnect</button>}
    </div>
  )
}
