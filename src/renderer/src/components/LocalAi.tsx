import { Check, Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { LocalAi } from '@shared/setup'
import { api, useLive, useUi } from '../lib'

/** The state of Ollama, checked again every few seconds so that installing or starting it shows by itself. */
export function useLocalAi(): LocalAi | undefined {
  const [turn, setTurn] = useState(0), ai = useLive(() => api.localAi(), [turn])
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) setTurn((n) => n + 1) }, 3000); return () => clearInterval(t) }, [])
  return ai
}

/** Installing Ollama, starting it and downloading a model. */
export function LocalAiSetup({ ai }: { ai: LocalAi }) {
  const ui = useUi(), [asked, setAsked] = useState(false)
  useEffect(() => { if (ai.running) setAsked(false) }, [ai.running])
  if (!ai.running) return ai.installed
    ? <div className="notice"><div><b>Ollama is installed but not running</b><p>{asked ? 'Starting it. This can take a few seconds.' : 'Start it to use the AI features.'}</p></div><button className="btn primary" disabled={asked} onClick={() => { setAsked(true); setTimeout(() => setAsked(false), 20_000); void ui.run(() => api.startOllama()) }}>Start Ollama</button></div>
    : <div className="notice"><div><b>Ollama is not installed</b><p>Ollama is a free program that runs AI models on your own computer. Download it, open the file and follow its steps. This page continues by itself when it is running.</p></div><a className="btn primary" href="https://ollama.com/download" target="_blank" rel="noreferrer"><Download size={15} />Get Ollama</a></div>
  return <>
    <p className="good"><Check size={16} />Ollama is running{ai.model ? `, using ${ai.model}` : ai.off ? '. AI is turned off.' : '. Download a model to start.'}</p>
    <div className="rows">{ai.models.map((m) => { const busy = ai.download?.name === m.name; return <div key={m.name} className="routine">
      <div><b>{m.name}{m.recommended && <em className="tag">Best for this computer</em>}</b><small>{m.about} {(m.mb / 1000).toFixed(1)} GB.</small>{busy && <progress aria-label={`Downloading ${m.name}`} max={100} value={ai.download!.percent} />}</div>
      {busy ? <><span className="soft" role="status">{ai.download!.note === 'Downloading' ? `${ai.download!.percent}%` : ai.download!.note}</span><button className="btn small" onClick={() => ui.run(() => api.cancelModel())}>Cancel</button></>
        : m.ready ? <span className="soft">Downloaded</span>
          : <button className={`btn small ${m.recommended && !ai.model ? 'primary' : ''}`} aria-label={`Download ${m.name}`} disabled={!!ai.download} onClick={() => ui.run(() => api.downloadModel(m.name))}><Download size={14} />Download</button>}</div> })}</div>
    {ai.error && <p className="late" role="alert">{ai.error}</p>}
  </>
}

export function LocalAiSettings() {
  const ui = useUi(), ai = useLocalAi(), s = useLive(() => api.aiStatus(), [ai?.running, ai?.model])
  if (!ai || !s) return null
  return <section><h2>Local AI</h2><p>Sorts email, summarises, drafts replies and runs the assistant with Ollama on this computer. It never sends anything to an online AI service. It can be wrong, so check its drafts.</p>
    <LocalAiSetup ai={ai} />
    <div className="inline" style={{ marginTop: 14 }}><label>Model in use<select value={s.setting} onChange={(e) => ui.run(() => api.setAiModel(e.target.value))}><option value="auto">Choose for me</option><option value="off">Off</option>{[...new Set([...s.models, ...(['auto', 'off'].includes(s.setting) ? [] : [s.setting])])].map((m) => <option key={m}>{m}</option>)}</select></label></div>
    {s.setting === 'off' && <small>AI is off. Everything else still works.</small>}
  </section>
}
