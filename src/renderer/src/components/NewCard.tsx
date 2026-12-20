import { useRef, useState } from 'react'
import { cleanValue, SOURCES, type Field, type Person, type PersonInput, type Pipeline } from '@shared/crm'
import { parseEnquiry } from '@shared/enquiry'
import { api, useLive, useUi } from '../lib'
import { Modal } from './form'

export function ValueInput({ field, value, onChange }: { field: Field; value: string; onChange: (v: string) => void }) {
  if (field.type === 'select') return <select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Not set</option>{field.options.map((o) => <option key={o}>{o}</option>)}</select>
  if (field.type === 'check') return <input type="checkbox" className="box" checked={value === '1'} onChange={(e) => onChange(e.target.checked ? '1' : '')} />
  return <input type={field.type === 'date' ? 'date' : 'text'} inputMode={field.type === 'number' ? 'decimal' : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
}

const BLANK: Required<Omit<PersonInput, 'about'>> = { name: '', organisation: '', email: '', phone: '', source: '' }
export function NewCard({ pipeline, person, from, stay, close }: { pipeline: Pipeline; person?: Person; from?: { name: string; email: string; source: string; text: string }; stay?: boolean; close: () => void }) {
  const ui = useUi()
  // An email already tells us who wrote it; its text can still fill the other fields.
  const [first] = useState(() => {
    const e = from && parseEnquiry(from.text, pipeline.fields)
    return {
      form: from ? { ...BLANK, name: from.name, email: from.email, source: from.source, phone: e!.person.phone ?? '', organisation: e!.person.organisation ?? '' } : BLANK,
      values: Object.fromEntries(e ? pipeline.fields.flatMap((f) => { const v = cleanValue(f, e.values[f.id] ?? ''); return v ? [[f.id, v]] : [] }) : []) as Record<string, string>
    }
  })
  const [message, setMessage] = useState(from?.text ?? '')
  const [form, setForm] = useState(first.form)
  const [values, setValues] = useState(first.values)
  const [stageId, setStage] = useState(pipeline.stages.find((s) => s.kind === 'open')!.id)
  const [chosen, setChosen] = useState<Person | undefined>(person)
  const [busy, setBusy] = useState(false)
  const typed = useRef(new Set<string>())
  const matches = useLive(() => chosen ? Promise.resolve([]) : api.matchPeople({ email: form.email.trim().slice(0, 300), phone: form.phone.trim().slice(0, 300) }), [form.email, form.phone, chosen])
  const set = (k: keyof typeof BLANK, v: string) => { typed.current.add(k); setForm((f) => ({ ...f, [k]: v })) }
  const read = (text: string) => {
    setMessage(text)
    const e = parseEnquiry(text.slice(0, 50_000), pipeline.fields)
    // Suggestions never overwrite something typed by hand.
    setForm((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typed.current.has(k) ? v : e.person[k as keyof typeof BLANK] ?? ''])) as typeof BLANK)
    setValues((old) => {
      const next = { ...old }
      for (const f of pipeline.fields) if (!typed.current.has(f.id)) next[f.id] = cleanValue(f, e.values[f.id] ?? '') ?? ''
      return next
    })
  }
  const shown = pipeline.fields.filter((f) => f.type !== 'long' && (f.onCard || values[f.id]))
  const here = chosen?.cards.filter((c) => c.pipelineId === pipeline.id) ?? []
  const submit = async () => {
    setBusy(true)
    const id = await ui.run(() => api.createCard({
      pipelineId: pipeline.id, stageId, values: Object.fromEntries(Object.entries(values).filter(([, v]) => v)), message: message.trim() || undefined,
      messageKind: from ? 'email' : form.source === 'WhatsApp' ? 'whatsapp' : form.source === 'Email' ? 'email' : 'note',
      ...(chosen ? { personId: chosen.id } : { person: form })
    }))
    setBusy(false)
    if (id) { close(); if (stay) ui.toast({ text: `${chosen?.name ?? form.name} added to ${pipeline.name}` }); else ui.openCard(id) }
  }
  return (
    <Modal title={`New ${pipeline.itemName}`} close={close}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        {!person && !from && <label>Paste a WhatsApp message, email or website form, if you have one
          <textarea rows={3} value={message} maxLength={50_000} onChange={(e) => read(e.target.value)} placeholder="Contact details are filled in for you to check. The text is saved in the history." /></label>}
        {chosen ? <div className="chosen"><span><b>{chosen.name}</b> {[chosen.organisation, chosen.email, chosen.phone].filter(Boolean).join(', ')}</span>{!person && <button type="button" className="btn small" onClick={() => setChosen(undefined)}>Change</button>}</div> : <>
          <div className="grid2">
            <label>Name<input autoFocus={false} required maxLength={200} value={form.name} onChange={(e) => set('name', e.target.value)} /></label>
            <label>Organisation<input maxLength={300} value={form.organisation} onChange={(e) => set('organisation', e.target.value)} /></label>
            <label>Phone or WhatsApp<input maxLength={60} value={form.phone} onChange={(e) => set('phone', e.target.value)} /></label>
            <label>Email<input maxLength={300} value={form.email} onChange={(e) => set('email', e.target.value)} /></label>
            <label>Came from<input list="sources" maxLength={80} value={form.source} onChange={(e) => set('source', e.target.value)} /></label>
            <label>Stage<select value={stageId} onChange={(e) => setStage(e.target.value)}>{pipeline.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          </div>
          <datalist id="sources">{SOURCES.map((s) => <option key={s}>{s}</option>)}</datalist>
          {matches?.map((m) => <div key={m.id} className="chosen notice"><span>You already have <b>{m.name}</b> with this contact{m.cards[0] && `, in ${m.cards.map((c) => `${c.pipelineName}: ${c.stageName}`).join(' and ')}`}.</span><button type="button" className="btn small" onClick={() => setChosen(m)}>Use {m.name}</button></div>)}
        </>}
        {here.length > 0 && <p className="soft">Already in {pipeline.name}: {here.map((c) => c.stageName).join(', ')}. This adds one more card.</p>}
        {shown.length > 0 && <div className="grid2">{shown.map((f) => <label key={f.id}>{f.name}<ValueInput field={f} value={values[f.id] ?? ''} onChange={(v) => { typed.current.add(f.id); setValues((o) => ({ ...o, [f.id]: v })) }} /></label>)}</div>}
        <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={busy || (!chosen && !form.name.trim())}>Add {pipeline.itemName}</button></footer>
      </form>
    </Modal>
  )
}
