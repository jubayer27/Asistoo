import { ArrowLeft, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { STARTERS, type NewsSetup, type NewsSource } from '@shared/news'
import { api, useUi } from '../lib'
import { SaveField } from './form'

const GROUPS = [...new Set(STARTERS.map((s) => s.group))]
function Starters({ have, picked, toggle }: { have: string[]; picked: string[]; toggle: (url: string) => void }) {
  return <div className="starters">{GROUPS.map((g) => { const list = STARTERS.filter((s) => s.group === g && !have.includes(s.url)); return list.length > 0 && <fieldset key={g}><legend>{g}</legend>{list.map((s) => <label key={s.url} className="tick"><input type="checkbox" className="box" checked={picked.includes(s.url)} onChange={() => toggle(s.url)} />{s.name}</label>)}</fieldset> })}</div>
}
const flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

export function NewsStart() {
  const ui = useUi()
  const [picked, setPicked] = useState<string[]>([]), [words, setWords] = useState('')
  return (
    <div className="page news">
      <header className="head"><h1>News</h1><p>Choose what to follow. Only the sites you pick are contacted, directly from this computer.</p></header>
      <form onSubmit={(e) => { e.preventDefault(); void ui.run(async () => {
        const interests = split(words)
        if (interests.length) await api.setNewsPrefs({ interests, muted: [], summaries: true })
        await api.addNewsStarters(picked)
      }) }}>
        <Starters have={[]} picked={picked} toggle={(u) => setPicked((p) => flip(p, u))} />
        <label className="wide">What are you interested in?<input value={words} placeholder="For example: local AI, student visa, YouTube" onChange={(e) => setWords(e.target.value)} /></label>
        <p className="soft">Stories that mention these words come first. You can add other sites and blogs later.</p>
        <button className="btn primary" disabled={!picked.length}>Get the news</button>
      </form>
      <section><h2>Or add your own</h2><AddSource /></section>
    </div>
  )
}
const split = (s: string) => s.split(/[,\n]/).map((x) => x.trim().slice(0, 60)).filter(Boolean)

function AddSource() {
  const ui = useUi()
  const [address, setAddress] = useState(''), [busy, setBusy] = useState(false)
  return <form className="inline" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const name = await ui.run(() => api.addNewsSource(address)); setBusy(false); if (name) { setAddress(''); ui.toast({ text: `Added ${name}` }) } }}>
    <label className="wide">Blog, YouTube channel, GitHub project or RSS address<input value={address} placeholder="github.com/ollama/ollama" onChange={(e) => setAddress(e.target.value)} /></label>
    <button className="btn" disabled={busy || !address.trim()}>{busy ? 'Looking…' : 'Add source'}</button></form>
}

export function NewsSettings({ setup, close }: { setup: NewsSetup; close: () => void }) {
  const ui = useUi()
  const prefs = { interests: setup.interests, muted: setup.muted, summaries: setup.summaries }, have = setup.sources.map((s) => s.url)
  return (
    <div className="page settings news">
      <button className="back" onClick={close}><ArrowLeft size={15} />News</button>
      <header className="head"><h1>Sources and interests</h1></header>
      <Words title="Interests" about="Stories that mention these come first." list={setup.interests} save={(interests) => ui.run(() => api.setNewsPrefs({ ...prefs, interests }))} />
      <Words title="Not interested" about="Stories that mention these are left out." list={setup.muted} save={(muted) => ui.run(() => api.setNewsPrefs({ ...prefs, muted }))} />
      <section><h2>Sources</h2><div className="rows">{setup.sources.map((s) => <Source key={s.id} s={s} />)}</div><AddSource />
        {STARTERS.some((s) => !have.includes(s.url)) && <details><summary>Suggestions</summary><Starters have={have} picked={[]} toggle={(u) => void ui.run(() => api.addNewsStarters([u]))} /></details>}</section>
      <section><h2>Summaries</h2><label className="tick"><input type="checkbox" className="box" checked={setup.summaries} onChange={(e) => { const summaries = e.target.checked; void ui.run(() => api.setNewsPrefs({ ...prefs, summaries })) }} />Prepare summaries of the top stories with the local AI</label>
        <p className="soft">The app opens those articles to read them. Summaries can be wrong, so check the story before you share it.</p></section>
    </div>
  )
}
function Words({ title, about, list, save }: { title: string; about: string; list: string[]; save: (l: string[]) => void }) {
  const [text, setText] = useState('')
  return <section><h2>{title}</h2><p>{about}</p>
    {list.length > 0 && <div className="files">{list.map((w) => <span key={w} className="file">{w}<button type="button" aria-label={`Remove ${w}`} onClick={() => save(list.filter((x) => x !== w))}><X size={13} /></button></span>)}</div>}
    <form className="inline" onSubmit={(e) => { e.preventDefault(); const add = split(text); if (add.length) { save([...list, ...add]); setText('') } }}><input aria-label={`Add to ${title.toLowerCase()}`} placeholder="A word or phrase" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn small" disabled={!text.trim()}>Add</button></form></section>
}
function Source({ s }: { s: NewsSource }) {
  const ui = useUi()
  const [sure, setSure] = useState(false)
  return <div className="set-row"><input type="checkbox" className="box" aria-label={`Follow ${s.name}`} checked={s.enabled} onChange={(e) => { const enabled = e.target.checked; void ui.run(() => api.setNewsSource(s.id, { enabled })) }} />
    <SaveField bare className="name" label="Source name" maxLength={120} value={s.name} save={(name) => ui.run(() => api.setNewsSource(s.id, { name }))} />
    <small className={s.error ? 'late' : ''}>{s.error || `${s.count} ${s.count === 1 ? 'story' : 'stories'}`}</small>
    {sure ? <><button className="btn small danger" onClick={() => ui.run(() => api.removeNewsSource(s.id))}>Remove</button><button className="btn small" onClick={() => setSure(false)}>Cancel</button></> : <button className="icon" aria-label={`Remove ${s.name}`} onClick={() => setSure(true)}><Trash2 size={15} /></button>}</div>
}
