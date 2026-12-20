import { ArrowLeft, Copy, Paperclip, Plus, Send, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { speaking, words, type ContentDetail, type ContentSetup, type Post, type Writing } from '@shared/content'
import { SaveField } from '../components/form'
import { api, useLive, useUi } from '../lib'
import { FileRow, postDay } from './ContentPage'

export function ContentItemPage({ id }: { id: string }) {
  const ui = useUi()
  const c = useLive(() => api.getContent(id), [id]), setup = useLive(() => api.contentSetup(), []), ai = useLive(() => api.aiStatus(), [])
  useEffect(() => { if (c === null) ui.go('content') }, [c])
  return c && setup ? <Detail c={c} setup={setup} ai={!!ai?.model} /> : null
}

function Detail({ c, setup, ai }: { c: ContentDetail; setup: ContentSetup; ai: boolean }) {
  const ui = useUi()
  const [link, setLink] = useState('')
  useEffect(() => { if (c.title === 'New idea') document.querySelector<HTMLTextAreaElement>('.title-field')?.select() }, [])
  const save = (p: object) => ui.run(() => api.saveContent({ id: c.id, ...p }))
  const free = setup.platforms.filter((p) => !c.out.some((o) => o.platform === p.name)), formats = [...new Set([...setup.formats, c.format].filter(Boolean))]
  /** Puts AI text in a field, with a way back. */
  const put = (key: 'hook' | 'outline' | 'script' | 'title', text: string) => ui.run(async () => { const before = c[key]; await api.saveContent({ id: c.id, [key]: text }); if (before) ui.toast({ text: 'Text replaced', undo: () => void save({ [key]: before }) }) })
  return (
    <div className="page wide content-item">
      <button className="back" onClick={() => ui.go('content')}><ArrowLeft size={15} />Content</button>
      <header className="head split"><SaveField bare multiline rows={1} className="title-field" label="Title" maxLength={300} value={c.title} save={(v) => { const t = v.replace(/\s+/g, ' ').trim(); if (t) void save({ title: t }) }} />
        <button className="icon" aria-label="Delete content" title="Delete" onClick={() => ui.run(async () => { await api.deleteContent(c.id); ui.go('content'); ui.toast({ text: 'Content deleted', undo: () => void ui.run(() => api.restoreContent(c.id)) }) })}><Trash2 size={16} /></button></header>
      <div className="two"><div>
        <section><h2>Idea and notes</h2><SaveField bare multiline rows={4} className="long" label="Idea and notes" placeholder="What is it about, who is it for, what must be in it?" value={c.notes} save={(notes) => save({ notes })} />
          {ai && <Help c={c} what="titles" label="Suggest titles" use={(t) => put('title', t)} keep="Title" />}</section>
        <section><h2>Opening line</h2><SaveField bare multiline rows={2} className="long" label="Opening line" placeholder="The first thing people hear or read" maxLength={5000} value={c.hook} save={(hook) => save({ hook })} />
          {ai && <Help c={c} what="hooks" label="Suggest openings" use={(t) => put('hook', t)} keep="Hook" />}</section>
        <section><h2>Outline</h2><SaveField bare multiline rows={4} className="long" label="Outline" value={c.outline} save={(outline) => save({ outline })} />
          {ai && <Help c={c} what="outline" label="Write an outline" use={(t) => put('outline', t)} add={c.outline ? (t) => save({ outline: `${c.outline}\n\n${t}` }) : undefined} />}</section>
        <section><h2>Script<span className="count">{c.script.trim() && `${words(c.script)} words, about ${speaking(c.script)}`}</span></h2><SaveField bare multiline rows={6} className="long" label="Script" value={c.script} save={(script) => save({ script })} />
          {ai && <Help c={c} what="script" label="Write a script" use={(t) => put('script', t)} add={c.script ? (t) => save({ script: `${c.script}\n\n${t}` }) : undefined} />}</section>
        <section><h2>Where it goes out</h2>{c.out.map((p) => <PostCard key={p.id} p={p} c={c} setup={setup} ai={ai} />)}
          <div className="tools left add-place">{free.map((p) => <button key={p.name} className="btn small" onClick={() => ui.run(() => api.savePost({ itemId: c.id, platform: p.name }))}><Plus size={13} />{p.name}</button>)}</div></section>
      </div><div>
        <section className="stack"><h2>Details</h2>
          <label>Stage<select value={c.stageId} onChange={(e) => save({ stageId: e.target.value })}>{setup.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Format<select value={c.format} onChange={(e) => save({ format: e.target.value })}>{formats.map((f) => <option key={f}>{f}</option>)}</select></label>
          <SaveField label="Tags, separated by commas" value={c.tags.join(', ')} save={(v) => save({ tags: v.split(',').map((t) => t.trim().replace(/^#/, '').slice(0, 60)).filter(Boolean).slice(0, 50) })} />
          {c.sourceUrl && <p className="source">Source: <a href={c.sourceUrl} target="_blank" rel="noreferrer">{c.sourceTitle || c.sourceUrl}</a></p>}</section>
        <section><h2>Files and links</h2>{c.files.map((f) => <FileRow key={f.id} f={f} />)}
          <form className="file-add" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { const url = link.match(/https?:\/\/\S+/)?.[0] ?? (link.includes(' ') ? '' : `https://${link.trim()}`); await api.addContentLink(c.id, { title: link.replace(url, '').trim() === link.trim() ? '' : link.replace(url, '').trim(), url }); setLink('') }) }}><input aria-label="Add a link" placeholder="Paste a link" maxLength={2400} value={link} onChange={(e) => setLink(e.target.value)} />{link.trim() && <button className="btn small">Add</button>}</form>
          <button className="btn small" onClick={() => ui.run(() => api.addContentFiles(c.id))}><Paperclip size={13} />Add files</button><p className="soft file-note">Files stay where they are. The app only remembers the place.</p></section>
      </div></div>
    </div>
  )
}

/** Asks the local AI and shows the answer first. Nothing is changed until the user picks it. */
function Help({ c, what, label, platform, use, add, keep }: { c: ContentDetail; what: Writing; label: string; platform?: string; use: (t: string) => unknown; add?: (t: string) => unknown; keep?: string }) {
  const ui = useUi()
  const [out, setOut] = useState<string[] | null>(null), [busy, setBusy] = useState(false), [wish, setWish] = useState('')
  const ask = async () => { setBusy(true); const r = await ui.run(() => api.writeContent(c.id, { what, platform, wish })); setBusy(false); if (r) setOut(r) }
  const list = what === 'titles' || what === 'hooks'
  return <div className="help-ai">
    <div className="tools left"><button className="btn small" disabled={busy} onClick={ask}><Sparkles size={14} />{busy ? 'Writing…' : out ? 'Try again' : label}</button>{(out || busy) && <input aria-label="What should be different?" placeholder="What should be different?" maxLength={1000} value={wish} onChange={(e) => setWish(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !busy) void ask() }} />}{out && <button className="btn small quiet" onClick={() => setOut(null)}>Close</button>}</div>
    {out && (list ? <ul className="steps-found">{out.map((t) => <li key={t}><span>{t}</span>{keep && <button className="link" aria-label={`Save for later: ${t}`} onClick={() => ui.run(async () => { await api.saveSnippet({ kind: keep, text: t }); ui.toast({ text: 'Saved in Library' }) })}>Save for later</button>}<button className="btn small" onClick={() => { use(t); setOut(null) }}>Use</button></li>)}</ul>
      : <div className="ai-text"><p>{out[0]}</p><div className="tools left"><button className="btn small primary" onClick={() => { use(out[0]!); setOut(null) }}>{add ? 'Replace my text' : 'Use this'}</button>{add && <button className="btn small" onClick={() => { add(out[0]!); setOut(null) }}>Add below</button>}</div><small>Check facts and fill in anything marked [add: …].</small></div>)}
  </div>
}

function PostCard({ p, c, setup, ai }: { p: Post; c: ContentDetail; setup: ContentSetup; ai: boolean }) {
  const ui = useUi()
  const place = setup.platforms.find((x) => x.name === p.platform), [text, setText] = useState(p.text), [out, setOut] = useState(false), [url, setUrl] = useState(p.url)
  useEffect(() => setText(p.text), [p.text])
  useEffect(() => setUrl(p.url), [p.url])
  const save = (x: object) => ui.run(() => api.savePost({ id: p.id, ...x })), over = !!place?.limit && text.length > place.limit, gaps = /\[add:/i.test(text)
  const put = (t: string) => ui.run(async () => { const before = p.text; await api.savePost({ id: p.id, text: t }); if (before) ui.toast({ text: 'Text replaced', undo: () => void save({ text: before }) }) })
  const publish = () => ui.run(async () => {
    if (url.trim() !== p.url) await api.savePost({ id: p.id, url })
    const from = await api.publishPost(p.id, true)
    setOut(false)
    ui.toast({ text: from ? 'Everything is out. Moved to finished.' : `Published on ${p.platform}`, undo: () => void ui.run(() => api.publishPost(p.id, false, from)) })
  })
  return <article className="post-card" aria-label={p.platform}>
    <header><b>{p.platform}</b>{p.publishedAt ? <span className="out">Published {postDay({ day: p.day, time: null }).toLowerCase()}</span> : <><input type="date" aria-label={`${p.platform} day`} value={p.day ?? ''} onChange={(e) => save({ day: e.target.value || null })} />{p.day && <input type="time" aria-label={`${p.platform} time`} value={p.time ?? ''} onChange={(e) => save({ time: e.target.value || null })} />}</>}
      <button className="icon" aria-label={`Remove ${p.platform}`} onClick={() => ui.run(async () => { await api.deletePost(p.id); ui.toast({ text: `${p.platform} removed`, undo: () => void ui.run(async () => { const id = await api.savePost({ itemId: c.id, platform: p.platform, text: p.text, day: p.day, time: p.time, url: p.url, views: p.views, likes: p.likes, comments: p.comments }); if (p.publishedAt) await api.publishPost(id, true) }) }) })}><Trash2 size={14} /></button></header>
    <textarea className="long" aria-label={`${p.platform} text`} placeholder={p.platform === 'YouTube' ? 'Video description' : 'Post text'} rows={3} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => { if (text !== p.text) void save({ text }) }} />
    {(place?.limit || gaps) && <small className={over || gaps ? 'now' : ''}>{place?.limit && `${text.length.toLocaleString()} of ${place.limit.toLocaleString()} characters`}{gaps && ' Fill in the parts marked [add: …].'}</small>}
    {ai && !p.publishedAt && <Help c={c} what="post" platform={p.platform} label={`Write the ${p.platform === 'YouTube' ? 'description' : 'post'}`} use={put} add={p.text ? (t) => save({ text: `${p.text}\n\n${t}` }) : undefined} />}
    {p.publishedAt ? <><SaveField bare label={`${p.platform} link`} placeholder="Link to the published post" value={p.url} save={(v) => save({ url: v })} /><div className="tools left">{p.url && <a className="btn small" href={p.url} target="_blank" rel="noreferrer">Open</a>}<button className="btn small" onClick={() => ui.run(() => api.publishPost(p.id, false))}>Not published</button>{p.views !== null && <small>{p.views.toLocaleString()} views{p.likes !== null && `, ${p.likes.toLocaleString()} likes`}</small>}</div></>
      : out ? <form className="publish" onSubmit={(e) => { e.preventDefault(); void publish() }}><input autoFocus aria-label={`Link to the ${p.platform} post`} placeholder="Link to the post, if you have it" value={url} onChange={(e) => setUrl(e.target.value)} /><button className="btn small primary">Mark as published</button><button type="button" className="btn small" onClick={() => setOut(false)}>Cancel</button></form>
      : <div className="tools left"><button className="btn small" disabled={!text.trim()} onClick={() => ui.run(async () => { await navigator.clipboard.writeText(text); if (place?.url) window.open(place.url); ui.toast({ text: place?.url ? `Text copied. Paste it on ${p.platform}.` : 'Text copied' }); setOut(true) })}>{place?.url ? <Send size={13} /> : <Copy size={13} />}{place?.url ? `Copy and open ${p.platform}` : 'Copy text'}</button><button className="btn small" onClick={() => setOut(true)}>I published it</button></div>}
  </article>
}
