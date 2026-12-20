import { Archive, CalendarPlus, Check, ExternalLink, FileText, Paperclip, PenLine, RefreshCw, Reply, Sparkles, Undo2, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Draft, MailAccount, MailBox, MailLabel, ThreadDetail, ThreadRow } from '@shared/mail'
import { dayLabel, timeLabel, toDay, toTime } from '@shared/dates'
import { Composer, size } from '../components/Composer'
import { NewCard } from '../components/NewCard'
import { Connect } from '../components/Connect'
import { api, useLive, useUi } from '../lib'

const BOXES: [MailBox, string][] = [['reply', 'Needs reply'], ['waiting', 'Waiting'], ['inbox', 'Inbox'], ['all', 'All mail']]
export const when = (iso: string) => { const d = new Date(iso), day = toDay(d), today = toDay(new Date()); return day === today ? timeLabel(toTime(d)) : dayLabel(day, today) }
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

/** Shows links as their full address, so nobody is misled about where they go. */
export function Linked({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s<>"')\]]+)/g).map((p, i) => i % 2 ? <a key={i} href={p} target="_blank" rel="noreferrer">{p}</a> : p)}</>
}

export function MailPage({ selected, compose }: { selected: string | null; compose: { to: string; name: string; text?: string } | null }) {
  const ui = useUi()
  const accounts = useLive(() => api.mailAccounts(), [])
  const labels = useLive(() => api.mailLabels(), [])
  const [box, setBox] = useState<MailBox>('reply')
  const [labelId, setLabel] = useState(''), [accountId, setAccount] = useState('')
  const threads = useLive(() => api.listMail({ box, labelId: labelId || null, accountId: accountId || null }), [box, labelId, accountId])
  const loaded = useLive(() => selected ? api.getThread(selected) : Promise.resolve(null), [selected])
  // Never show the previous conversation while the next one loads: its buttons would act on the wrong email.
  const thread = loaded?.id === selected ? loaded : null
  const [fresh, setFresh] = useState<{ draft: Draft; name: string; saved: boolean } | null>(null)
  const [offer, setOffer] = useState('')
  const write = (to = '', name = '') => ui.run(async () => {
    const old = await api.newDraft(), a = accounts![0]!
    const blank = { accountId: a.id, threadId: null, to, cc: '', subject: '', body: a.signature ? `\n\n${a.signature}` : '', remindDays: 3 }
    setFresh({ draft: old && (!to || old.to === to) ? old : blank, name, saved: !!old })
  })
  useEffect(() => { if (compose && accounts?.length) { setOffer(compose.text ?? ''); void write(compose.to, compose.name) } }, [compose, !!accounts?.length])
  useEffect(() => { if (selected) { setFresh(null); void ui.run(() => api.openThread(selected)) } }, [selected])
  if (!accounts) return null
  if (!accounts.length) return <div className="page"><header className="head"><h1>Connect your email</h1><p>Read, sort and answer email here. Messages are stored only on this computer.</p></header><Connect /></div>
  const trouble = accounts.filter((a) => a.state === 'error' || a.state === 'signin')
  return (
    <div className="mail">
      <div className="mail-list">
        <header className="head split"><h1>Email</h1><div className="tools">
          <button className="icon" aria-label="Check for new email" title="Check for new email" onClick={() => ui.run(() => api.syncMail())}><RefreshCw size={16} className={accounts.some((a) => a.state === 'syncing') ? 'spin' : ''} /></button>
          <button className="btn small" onClick={() => { ui.openEmail(null); void write() }}><PenLine size={14} />Write</button></div></header>
        <div className="seg" role="group" aria-label="Show">{BOXES.map(([k, l]) => <button key={k} aria-pressed={box === k} onClick={() => setBox(k)}>{l}</button>)}</div>
        <div className="mail-filters"><select aria-label="Label" value={labelId} onChange={(e) => setLabel(e.target.value)}><option value="">All labels</option>{labels?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          {accounts.length > 1 && <select aria-label="Account" value={accountId} onChange={(e) => setAccount(e.target.value)}><option value="">All accounts</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}</select>}</div>
        {trouble.map((a) => <Trouble key={a.id} account={a} />)}
        <div className="note-scroll">
          {threads?.map((t) => <Row key={t.id} t={t} labels={labels ?? []} on={t.id === selected} />)}
          {threads && !threads.length && <p className="none">{accounts.some((a) => a.state === 'syncing' && !a.lastSync) ? 'Downloading the last 60 days…' : { reply: 'Every email is answered.', waiting: 'You are not waiting for anyone.', inbox: 'Your inbox is empty.', all: 'No email here.' }[box]}</p>}
        </div>
      </div>
      {fresh ? <div className="thread"><h1>New email</h1><Composer key={fresh.draft.to} start={fresh.draft} name={fresh.name} saved={fresh.saved} close={() => setFresh(null)} add={offer} added={() => setOffer('')} /></div>
        : thread ? <Thread key={thread.id} t={thread} labels={labels ?? []} /> : <div className="editor blank"><p>{selected ? '' : 'Choose an email to read it.'}</p></div>}
    </div>
  )
}

function Trouble({ account }: { account: MailAccount }) {
  const ui = useUi()
  return <div className="trouble"><b>{account.email}</b><span>{account.error}</span>{account.state === 'signin' && <button className="btn small" onClick={() => ui.go('settings')}>Open Settings</button>}</div>
}

function Row({ t, labels, on }: { t: ThreadRow; labels: MailLabel[]; on: boolean }) {
  const ui = useUi()
  const label = labels.find((l) => l.id === t.labelId)
  return (
    <button className={`note-item mail-item ${t.unread ? 'unread' : ''}`} aria-current={on} onClick={() => ui.openEmail(t.id)}>
      <b><span>{t.name}</span>{t.hasFiles && <Paperclip size={12} aria-label="Has files" />}<small>{when(t.date)}</small></b>
      <span className="subject">{t.subject}{t.count > 1 && ` (${t.count})`}</span>
      <span>{t.summary || t.snippet}</span>
      <small>{[t.isForm && 'Website form', label?.name, t.state === 'reply' && t.days > 0 && `Unanswered ${days(t.days)}`, t.state === 'waiting' && (t.days ? `Waiting ${days(t.days)}` : 'Sent today')].filter(Boolean).join(', ')}</small>
    </button>
  )
}

function Thread({ t, labels }: { t: ThreadDetail; labels: MailLabel[] }) {
  const ui = useUi()
  const ai = useLive(() => api.aiStatus(), [])
  const accounts = useLive(() => api.mailAccounts(), [])
  const [writing, setWriting] = useState(!!t.draft)
  const [offer, setOffer] = useState('')
  const [addTo, setAddTo] = useState('')
  const [busy, setBusy] = useState(false)
  const label = labels.find((l) => l.id === t.labelId), target = ui.pipelines.find((p) => p.id === addTo), likely = ui.pipelines.find((p) => p.id === label?.pipelineId)
  const signature = accounts?.find((a) => a.id === t.accountId)?.signature
  const start: Draft = t.draft ?? { accountId: t.accountId, threadId: t.id, ...t.reply, body: signature ? `\n\n${signature}` : '', remindDays: 3 }
  const inbound = t.messages.findLast((m) => !m.mine)
  const done = (x: boolean) => ui.run(async () => { await api.setHandled(t.id, x); if (x) ui.toast({ text: 'Marked as done', undo: () => void ui.run(() => api.setHandled(t.id, false)) }) })
  const archive = () => ui.run(async () => { await api.archiveThread(t.id); ui.openEmail(null); ui.toast({ text: 'Archived', undo: () => void ui.run(() => api.unarchiveThread(t.id)) }) })
  return (
    <div className="thread">
      <header><h1>{t.subject}</h1>
        <div className="thread-bar">
          <select aria-label="Label" value={t.labelId ?? ''} onChange={(e) => ui.run(() => api.setMailLabel(t.id, e.target.value || null))}><option value="">No label</option>{labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          {t.state !== 'none' && <button className="btn small" onClick={() => done(true)}><Check size={14} />{t.state === 'reply' ? 'No reply needed' : 'Stop waiting'}</button>}
          {t.inInbox && <button className="btn small" onClick={archive}><Archive size={14} />Archive</button>}
          {ai?.model && (t.count > 1 || (inbound?.text.length ?? 0) > 600) && <button className="btn small" disabled={busy} onClick={async () => { setBusy(true); await ui.run(() => api.summarise(t.id)); setBusy(false) }}><Sparkles size={14} />{busy ? 'Reading…' : 'Summarise'}</button>}
          <button className="btn small" onClick={() => ui.schedule({ title: t.subject.replace(/^((re|fwd?):\s*)+/i, ''), name: t.name, email: t.email, personId: t.person?.id, offer: (text) => { setOffer(text); setWriting(true) } })}><CalendarPlus size={14} />Schedule</button>
          {t.webUrl && <a className="icon" href={t.webUrl} target="_blank" rel="noreferrer" title="Open in Gmail" aria-label="Open in Gmail"><ExternalLink size={15} /></a>}
        </div>
      </header>
      {t.summary && <p className="summary"><Sparkles size={14} aria-label="AI summary" />{t.summary}</p>}
      <div className="contact">
        {t.person ? <><span>{t.person.name} is in your contacts</span>{t.cards.map((c) => <button key={c.id} className="btn small" onClick={() => ui.openCard(c.id)}>{c.pipelineName}: {c.stageName}</button>)}</>
          : t.email && ui.pipelines.length > 0 && <>{likely && <button className="btn small primary" onClick={() => setAddTo(likely.id)}><UserPlus size={14} />Add to {likely.name}</button>}
            <select aria-label="Add this person to a pipeline" value="" onChange={(e) => setAddTo(e.target.value)}><option value="">{likely ? 'Somewhere else…' : `Add ${t.name} to…`}</option>{ui.pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></>}
      </div>
      <ol className="messages">{t.messages.map((m) => (
        <li key={m.id} className={m.mine ? 'mine' : ''}>
          <header><b>{m.mine ? 'You' : m.fromName}</b>{!m.mine && m.fromName !== m.fromEmail && <small>{m.fromEmail}</small>}<time>{dayLabel(toDay(new Date(m.date)), toDay(new Date()))} {timeLabel(toTime(new Date(m.date)))}</time></header>
          <p><Linked text={m.text || 'This message has no text. Open it in your mailbox to see it.'} /></p>
          {m.files.length > 0 && <div className="files">{m.files.map((f) => <button key={f.part} className="file" onClick={() => ui.run(async () => { if (await api.saveFile(m.id, f.part)) ui.toast({ text: `${f.name} saved` }) })}><FileText size={14} />{f.name}<small>{size(f.size)}</small></button>)}</div>}
          {m.quoted && <details><summary>Earlier messages</summary><p>{m.quoted}</p></details>}
        </li>
      ))}</ol>
      {writing ? accounts && <Composer start={start} name={t.name} saved={!!t.draft} close={() => setWriting(false)} add={offer} added={() => setOffer('')} /> : <button className="btn primary" onClick={() => setWriting(true)}>{t.draft ? <Undo2 size={14} /> : <Reply size={14} />}{t.draft ? 'Continue draft' : 'Reply'}</button>}
      {target && <NewCard pipeline={target} from={{ name: t.name === t.email ? '' : t.name, email: t.email, source: t.isForm ? 'Website' : 'Email', text: inbound?.text ?? '' }} stay close={() => setAddTo('')} />}
    </div>
  )
}
