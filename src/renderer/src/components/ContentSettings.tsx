import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import type { ContentPrefs, ContentSetup, ContentStage, Platform } from '@shared/content'
import { api, useUi } from '../lib'
import { Modal, SaveField } from './form'

export function ContentSettings({ setup, close }: { setup: ContentSetup; close: () => void }) {
  const ui = useUi()
  const [stage, setStage] = useState(''), [format, setFormat] = useState(''), [place, setPlace] = useState(''), [gone, setGone] = useState<ContentStage | null>(null)
  const prefs: ContentPrefs = { platforms: setup.platforms, formats: setup.formats, voice: setup.voice }, save = (p: Partial<ContentPrefs>) => ui.run(() => api.setContentPrefs({ ...prefs, ...p }))
  const swap = (i: number, by: number) => { const ids = setup.stages.map((s) => s.id); [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!]; void ui.run(() => api.orderContentStages(ids)) }
  const setAt = (i: number, p: Partial<Platform>) => save({ platforms: setup.platforms.map((x, n) => (n === i ? { ...x, ...p } : x)) })
  return (
    <div className="page settings">
      <button className="back" onClick={close}><ArrowLeft size={15} />Content</button>
      <header className="head"><h1>Customize content</h1></header>
      <section><h2>Your voice</h2><p>Who you are, who you speak to and how you like to sound. The local AI uses this when it writes.</p><SaveField bare multiline rows={4} className="voice" label="Your voice" maxLength={4000} placeholder="For example: I help students study abroad. Simple, friendly English. No big promises." value={setup.voice} save={(voice) => save({ voice })} /></section>
      <section><h2>Stages</h2><p>The columns of your board. Tick the ones that mean the work is finished.</p>
        <div className="rows">{setup.stages.map((s, i) => <div key={s.id} className="set-row"><SaveField bare className="name" label="Stage name" maxLength={60} value={s.name} save={(name) => ui.run(() => api.saveContentStage({ id: s.id, name, done: s.done }))} />
          <label className="tick"><input type="checkbox" className="box" checked={s.done} onChange={(e) => { const done = e.target.checked; void ui.run(() => api.saveContentStage({ id: s.id, name: s.name, done })) }} />Finished</label>
          <button className="icon" aria-label={`Move ${s.name} up`} disabled={!i} onClick={() => swap(i, -1)}><ArrowUp size={15} /></button><button className="icon" aria-label={`Move ${s.name} down`} disabled={i === setup.stages.length - 1} onClick={() => swap(i, 1)}><ArrowDown size={15} /></button>
          <button className="icon" aria-label={`Delete ${s.name}`} onClick={() => (s.count ? setGone(s) : void ui.run(() => api.deleteContentStage(s.id, null)))}><Trash2 size={15} /></button></div>)}</div>
        <Add label="New stage" value={stage} set={setStage} add={() => ui.run(async () => { await api.saveContentStage({ name: stage, done: false }); setStage('') })} /></section>
      <section><h2>Places</h2><p>Where your content goes out. The address opens when you copy a post.</p>
        <div className="rows">{setup.platforms.map((p, i) => <div key={p.name} className="set-row place"><SaveField bare className="name" label="Place name" maxLength={60} value={p.name} save={(name) => setAt(i, { name })} /><SaveField bare label={`${p.name} address`} placeholder="https://" value={p.url} save={(url) => setAt(i, { url })} /><SaveField bare className="limit" label={`${p.name} character limit`} placeholder="No limit" value={p.limit ? String(p.limit) : ''} save={(v) => setAt(i, { limit: Number(v.replace(/[\s,]/g, '')) || null })} />
          <button className="icon" aria-label={`Delete ${p.name}`} onClick={() => ui.run(async () => { await api.setContentPrefs({ ...prefs, platforms: setup.platforms.filter((x) => x !== p) }); ui.toast({ text: `${p.name} removed`, undo: () => void save({}) }) })}><Trash2 size={15} /></button></div>)}</div>
        <Add label="New place" value={place} set={setPlace} add={() => ui.run(async () => { await api.setContentPrefs({ ...prefs, platforms: [...setup.platforms, { name: place, url: '', limit: null }] }); setPlace('') })} /></section>
      <section><h2>Formats</h2><div className="files">{setup.formats.map((f) => <span key={f} className="file">{f}<button aria-label={`Remove ${f}`} onClick={() => save({ formats: setup.formats.filter((x) => x !== f) })}><X size={13} /></button></span>)}</div>
        <Add label="New format" value={format} set={setFormat} add={() => ui.run(async () => { await api.setContentPrefs({ ...prefs, formats: [...setup.formats, format] }); setFormat('') })} /></section>
      {gone && <MoveStage s={gone} others={setup.stages.filter((s) => s.id !== gone.id)} close={() => setGone(null)} />}
    </div>
  )
}
const Add = ({ label, value, set, add }: { label: string; value: string; set: (v: string) => void; add: () => void }) => <form className="inline add-row" onSubmit={(e) => { e.preventDefault(); if (value.trim()) add() }}><input aria-label={label} placeholder={label} maxLength={60} value={value} onChange={(e) => set(e.target.value)} /><button className="btn small" disabled={!value.trim()}><Plus size={13} />Add</button></form>
function MoveStage({ s, others, close }: { s: ContentStage; others: ContentStage[]; close: () => void }) {
  const ui = useUi()
  const [to, setTo] = useState(others[0]?.id ?? '')
  return <Modal title={`Delete ${s.name}?`} close={close}><form className="stack" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.deleteContentStage(s.id, to); close() }) }}><label>Move its {s.count} {s.count === 1 ? 'piece' : 'pieces'} to<select value={to} onChange={(e) => setTo(e.target.value)}>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
    <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn danger">Delete stage</button></footer></form></Modal>
}
