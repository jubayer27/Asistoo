import { Check, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { CLOUD_USES, PROVIDERS, type CloudState } from '@shared/cloud'
import { api, useLive, useUi } from '../lib'

export const useCloud = (): CloudState | undefined => useLive(() => api.cloud(), [])

/** Connecting a service with the user's own key, and what it may be used for. */
export function CloudAiSetup({ state: s }: { state: CloudState }) {
  const ui = useUi(), [id, setId] = useState('nvidia'), [key, setKey] = useState(''), [url, setUrl] = useState(''), [busy, setBusy] = useState(false), p = PROVIDERS.find((x) => x.id === id)!
  const act = async (f: () => Promise<unknown>) => { setBusy(true); await ui.run(f); setBusy(false) }
  if (!s.provider) return <>
    <div className="notice"><div><b>What stays on this computer</b><p>Email, people, students, money, files, notes, tasks, calendar, your screen and what Asistoo remembers about you. Fixed rules decide this, and when they are not sure, the question stays here too.</p></div></div>
    <form className="stack cloud-form" onSubmit={(e) => { e.preventDefault(); void act(async () => { await api.connectCloud({ provider: id, key, ...(id === 'other' && { url }) }); setKey(''); ui.toast({ text: `${p.name} is connected` }) }) }}>
      <label>Service<select value={id} onChange={(e) => setId(e.target.value)}>{PROVIDERS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><small>{p.about}</small></label>
      {id === 'other' && <label>Address<input value={url} placeholder="https://example.com/v1" onChange={(e) => setUrl(e.target.value)} /></label>}
      <label>API key<input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} /><small>It is stored encrypted on this computer and only sent to {id === 'other' ? 'this address' : p.name}.</small></label>
      <div className="tools"><button className="btn primary" disabled={busy || !key.trim() || (id === 'other' && !url.trim())}>{busy ? 'Trying the models…' : 'Connect'}</button>{p.keys && <a className="btn" href={p.keys} target="_blank" rel="noreferrer"><ExternalLink size={14} />Get a key from {p.name}</a>}</div>
      <small>The service has its own terms about what it does with the questions it gets. Read them before you connect.</small>
    </form></>
  return <>
    <p className="good">{s.on && <Check size={16} />}{s.on ? `${s.providerName} is connected, using ${s.model}${s.speed ? `. A short answer took ${(s.speed / 1000).toFixed(1)} seconds` : ''}.` : `${s.providerName} is connected but turned off.`}</p>
    {s.problem && <p className="late" role="alert">{s.problem}. The local AI answers for now.</p>}
    <label className="tick"><input type="checkbox" className="box" checked={s.on} onChange={(e) => { const on = e.target.checked; void act(() => api.setCloud({ on })) }} />Use the cloud AI</label>
    <div className="picks">{CLOUD_USES.map(([k, name, about]) => <label key={k} className="tick"><input type="checkbox" className="box" disabled={!s.on} checked={s.uses[k]} onChange={(e) => { const on = e.target.checked; void act(() => api.setCloud({ uses: { ...s.uses, [k]: on } })) }} /><span>{name}<small>{about}</small></span></label>)}</div>
    <div className="inline"><label>Cloud model<select disabled={busy} value={s.setting} onChange={(e) => { const model = e.target.value; void act(() => api.setCloud({ model })) }}><option value="auto">Choose for me</option>{s.models.map((m) => <option key={m}>{m}</option>)}</select></label>{busy && <small role="status">Trying it…</small>}</div>
    <p><small>Email, people, money, files, notes, tasks, calendar, your screen and memories always stay with the local AI.</small></p>
    <button className="btn small" onClick={() => act(() => api.forgetCloud())}>Disconnect and delete the key</button>
  </>
}

export function CloudAiSettings() {
  const ui = useUi(), s = useCloud()
  if (!s) return null
  return <section><h2>Cloud AI</h2><p>Optional. A bigger AI model on the internet for general questions and web research, with your own key. Your private data stays with the local AI.</p>
    <CloudAiSetup state={s} />
    {s.sent.length > 0 && <details className="cloud-sent"><summary>What was sent lately</summary><ul>{s.sent.map((x, i) => <li key={i}><span>{x.text}</span><small>{new Date(x.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}, {CLOUD_USES.find((u) => u[0] === x.use)![1].toLowerCase()}, {x.ok ? `${(x.ms / 1000).toFixed(1)} s` : 'failed, done by the local AI'}</small></li>)}</ul><button className="btn small" onClick={() => ui.run(() => api.clearCloudSent())}>Clear this list</button></details>}
  </section>
}
