import { ArrowLeft, Check, Minus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { TEMPLATES } from '@shared/crm'
import { STEP_NAMES, type SetupState, type SetupStep } from '@shared/setup'
import { Voice } from '../components/AssistantSetup'
import { CloudAiSetup, useCloud } from '../components/CloudAi'
import { GoogleCalendar } from '../components/CalendarSettings'
import { Connect } from '../components/Connect'
import { SaveField } from '../components/form'
import { LocalAiSetup, useLocalAi } from '../components/LocalAi'
import { api, mac, useLive, useUi } from '../lib'
import { DaySettings } from './Settings'

const TITLES: Record<SetupStep, string> = { start: 'Start', ai: 'Local AI', cloud: 'Cloud AI', email: 'Email', calendar: 'Calendar', voice: 'Voice', reminders: 'Reminders', ready: 'Ready' }

/** The guided setup. Every page can be skipped, and everything in it can be changed later in Settings. */
export function Welcome({ state }: { state: SetupState }) {
  const ui = useUi(), [step, setStep] = useState<SetupStep>(state.done ? 'start' : state.step), at = STEP_NAMES.indexOf(step), [picked, setPicked] = useState<string[]>([]), [adding, setAdding] = useState(false)
  const ai = useLocalAi(), far = useCloud(), accounts = useLive(() => api.mailAccounts(), []), cal = useLive(() => api.calendarSetup(), []), voice = useLive(() => api.voiceSetup(), [])
  const title = useRef<HTMLHeadingElement>(null), first = useRef(true)
  useEffect(() => { if (first.current) first.current = false; else title.current?.focus() }, [step])
  if (!ai || !far || !accounts || !cal || !voice) return null
  const hasVoice = voice.models.some((m) => m.ready)
  const done: Record<SetupStep, boolean> = { start: ui.pipelines.length > 0, ai: !!ai.model, cloud: far.on, email: accounts.length > 0, calendar: cal.accounts.length > 0, voice: hasVoice && voice.mic === 'ok', reminders: !!state.atLogin, ready: false }
  // What was chosen on the first page is made once, also when the user goes back and forth.
  const make = async () => { for (const k of picked) if (!ui.pipelines.some((p) => p.name === TEMPLATES[k]!.name)) await api.createPipeline(k); setPicked([]) }
  const go = (to: SetupStep) => ui.run(async () => { await make(); if (!state.done) await api.saveSetup(to, false); setStep(to) })
  const finish = (sample = false) => ui.run(async () => { await make(); if (sample) await api.addSample(); ui.go('today'); await api.saveSetup('ready', true) })
  const next = STEP_NAMES[at + 1], waiting = step === 'ai' ? !!ai.download : step === 'voice' && !!voice.download
  const on = done[step] || waiting || step === 'reminders' || (step === 'start' && picked.length > 0)
  return (
    <div className={`welcome ${mac ? 'mac' : ''}`}>
      <nav className="side" aria-label="Setup steps"><ol>{STEP_NAMES.map((s, i) => <li key={s}><button className="nav" aria-current={s === step ? 'step' : undefined} onClick={() => go(s)}><i className={done[s] ? 'ok' : ''}>{done[s] ? <Check size={13} /> : i + 1}</i>{TITLES[s]}</button></li>)}</ol>
        <span className="grow" /><button className="nav" onClick={() => finish()}>{state.done ? 'Close the guide' : 'Skip the setup'}</button></nav>
      <main><div className="drag" /><div className="page settings" key={step}>
        {step === 'start' && <><header className="head"><h1 ref={title} tabIndex={-1}>Welcome to Asistoo</h1><p>One place for your work, email, calendar, content and learning. Your data is stored encrypted on this computer, and there is no Asistoo account.</p></header>
          <section><h2>What do you want to keep track of?</h2><p>Each choice becomes a pipeline: a board with its own stages and fields. You can change or add pipelines at any time.</p>
            <div className="templates">{Object.entries(TEMPLATES).filter(([k]) => k !== 'blank').map(([k, t]) => { const has = ui.pipelines.some((p) => p.name === t.name), chosen = has || picked.includes(k); return <button key={k} aria-pressed={chosen} disabled={has} onClick={() => setPicked((l) => (chosen ? l.filter((x) => x !== k) : [...l, k]))}><b>{t.name}{chosen && <Check size={15} />}</b><span>{t.about}</span></button> })}</div></section>
          <Country /><Backup /></>}
        {step === 'ai' && <><header className="head"><h1 ref={title} tabIndex={-1}>Local AI</h1><p>An AI model on your own computer can sort your email, draft replies and carry out spoken commands. It is free, works offline and sends nothing to an online AI service. Asistoo also works without it.</p></header><section><LocalAiSetup ai={ai} /></section></>}
        {step === 'cloud' && <><header className="head"><h1 ref={title} tabIndex={-1}>Cloud AI</h1><p>Optional. A bigger AI model on the internet can answer general questions and do web research faster and better. You use your own free key, and private things stay with the AI on this computer.</p></header><section><CloudAiSetup state={far} /></section></>}
        {step === 'email' && <><header className="head"><h1 ref={title} tabIndex={-1}>Email</h1><p>See who waits for a reply and answer from here. Asistoo never sends or deletes an email by itself.</p></header>
          <section>{accounts.map((a) => <p key={a.id} className="good"><Check size={16} />{a.email} is connected</p>)}{!accounts.length || adding ? <Connect done={() => setAdding(false)} /> : <button className="btn small" onClick={() => setAdding(true)}>Add another account</button>}</section></>}
        {step === 'calendar' && <><header className="head"><h1 ref={title} tabIndex={-1}>Calendar</h1><p>The calendar already works on this computer. Connect Google if you want to see the same events on your phone.</p></header><GoogleCalendar /></>}
        {step === 'voice' && <><header className="head"><h1 ref={title} tabIndex={-1}>Voice</h1><p>Talk to Asistoo from any app to add tasks, find things or open what you need.</p></header>
          <section><h2>Microphone</h2>{voice.mic === 'ok' ? <p className="good"><Check size={16} />Asistoo may use the microphone</p> : <div className="notice"><div><b>{voice.mic === 'ask' ? 'Allow the microphone' : 'The microphone is turned off for Asistoo'}</b><p>It listens while the talk window is open, and for its name only if you turn that on. Recordings stay on this computer and are not kept.</p></div><button className="btn primary" onClick={() => ui.run(() => api.allowMic())}>{voice.mic === 'ask' ? 'Allow microphone' : 'Open system settings'}</button></div>}</section><Voice /></>}
        {step === 'reminders' && <><header className="head"><h1 ref={title} tabIndex={-1}>Reminders</h1><p>Asistoo can only remind you while it is open. It may stay open in the background.</p></header>
          <section><h2>Notifications</h2><div className="notice"><div><b>Check that notifications arrive</b><p>{mac ? 'The first time, macOS asks whether Asistoo may send them.' : 'You should see one in the corner of your screen.'}</p></div><div className="tools"><button className="btn primary" onClick={() => ui.run(() => api.testNotification())}>Send a test</button><button className="btn" onClick={() => ui.run(() => api.openNotificationSettings())}>System settings</button></div></div></section>
          {state.atLogin !== null && <section><h2>Opening</h2><label className="tick"><input type="checkbox" className="box" checked={state.atLogin} onChange={(e) => { const on = e.target.checked; void ui.run(() => api.setAtLogin(on)) }} />Open Asistoo when I log in to this computer</label></section>}
          <DaySettings /></>}
        {step === 'ready' && <><header className="head"><h1 ref={title} tabIndex={-1}>{state.done ? 'Your setup' : 'You are ready to start'}</h1><p>You can open this guide again from Settings.</p></header>
          <section className="setup-summary">{([['start', done.start ? ui.pipelines.map((p) => p.name).join(', ') : 'None yet'], ['ai', ai.model ? `Using ${ai.model}` : 'Not set up, so sorting, drafts and spoken commands are limited'], ['cloud', far.on ? `${far.providerName}, using ${far.model}` : 'Not connected. Everything stays on this computer.'], ['email', accounts.map((a) => a.email).join(', ') || 'Not connected'], ['calendar', cal.accounts.map((a) => a.email).join(', ') || 'On this computer only'],
            ['voice', done.voice ? 'Ready' : !hasVoice ? 'No speech model yet' : 'The microphone is not allowed yet']] as [SetupStep, string][]).map(([s, text]) => <div key={s} className="routine">{done[s] ? <Check size={16} /> : <Minus size={16} />}<div><b>{s === 'start' ? 'Pipelines' : TITLES[s]}</b><small>{text}</small></div><button className="link" aria-label={`${done[s] ? 'Change' : 'Set up'} ${s === 'start' ? 'Pipelines' : TITLES[s]}`} onClick={() => go(s)}>{done[s] ? 'Change' : 'Set up'}</button></div>)}</section></>}
      </div></main>
      <footer>{at > 0 && <button className="btn" onClick={() => go(STEP_NAMES[at - 1]!)}><ArrowLeft size={15} />Back</button>}<span className="grow" />
        {waiting && <small>The download continues while you go on.</small>}
        {next ? <button className={`btn ${on ? 'primary' : ''}`} onClick={() => go(next)}>{on ? 'Continue' : 'Skip for now'}</button>
          : <>{!state.done && <button className="btn" onClick={() => finish(true)}>Look around with sample data</button>}<button className="btn primary" onClick={() => finish()}>{state.done ? 'Close' : 'Start using Asistoo'}</button></>}</footer>
    </div>
  )
}

function Country() {
  const ui = useUi(), info = useLive(() => api.info(), [])
  return info ? <section><h2>Phone numbers</h2><p>Your usual country code lets Asistoo open WhatsApp for numbers saved without one.</p><div className="inline"><SaveField label="Country code" placeholder="For example 44" value={info.countryCode} save={(v) => ui.run(() => api.setCountryCode(v))} /></div></section> : null
}
function Backup() {
  const ui = useUi(), [open, setOpen] = useState(false), [pw, setPw] = useState('')
  if (!open) return <button className="link" style={{ marginTop: 26 }} onClick={() => setOpen(true)}>I have a backup from another computer</button>
  return <section><h2>Restore a backup</h2><p>Passwords for email and Google are not part of a backup that moves to another computer, so you connect those again.</p>
    <form className="inline" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { if (await api.restore(pw)) { await api.saveSetup('ai', false); ui.toast({ text: 'Backup restored' }) } }) }}><label>Password for that backup<input type="password" autoFocus autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} /></label><button className="btn" disabled={!pw}>Choose backup file</button></form></section>
}
