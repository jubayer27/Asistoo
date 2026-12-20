import { Bookmark, EyeOff, GraduationCap, Lightbulb, MessageSquare, RefreshCw, Settings2, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { ago, type NewsBox, type NewsItem } from '@shared/news'
import { NewsSettings, NewsStart } from '../components/NewsSettings'
import { AddToLearning } from '../components/AddToLearning'
import { api, useLive, useUi } from '../lib'

export function NewsPage({ saved }: { saved: boolean }) {
  const ui = useUi()
  const setup = useLive(() => api.newsSetup(), [])
  const [box, setBox] = useState<NewsBox>(saved ? 'saved' : 'top')
  const [source, setSource] = useState(''), [editing, setEditing] = useState(false), [learn, setLearn] = useState<NewsItem | null>(null)
  const items = useLive(() => api.listNews({ box, sourceId: source || null }), [box, source])
  const ai = useLive(() => api.aiStatus(), [])
  if (!setup) return null
  if (!setup.sources.length && box !== 'saved') return <NewsStart />
  if (editing) return <NewsSettings setup={setup} close={() => setEditing(false)} />
  const failed = setup.sources.filter((s) => s.enabled && s.error)
  return (
    <div className="page news">
      <header className="head split"><h1>News</h1>
        <div className="tools"><button className="icon" aria-label="Check for news" title="Check for news" disabled={setup.checking} onClick={() => ui.run(() => api.syncNews())}><RefreshCw size={16} className={setup.checking ? 'spin' : ''} /></button>
          <button className="btn small" onClick={() => setEditing(true)}><Settings2 size={14} />Sources and interests</button></div></header>
      <div className="split news-bar"><div className="seg" role="group" aria-label="Show">{(['top', 'latest', 'saved'] as const).map((b) => <button key={b} aria-pressed={box === b} onClick={() => setBox(b)}>{{ top: 'For you', latest: 'Latest', saved: 'Saved' }[b]}</button>)}</div>
        <select aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)}><option value="">All sources</option>{setup.sources.filter((s) => s.enabled).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      {failed.length > 0 && <button className="nudge" onClick={() => setEditing(true)}>{failed.length === 1 ? `${failed[0]!.name} could not be checked` : `${failed.length} sources could not be checked`}</button>}
      {items?.map((i) => <Story key={i.id} item={i} ai={!!ai?.model} learn={() => setLearn(i)} />)}
      {items && !items.length && <p className="none">{box === 'saved' ? 'Stories you save appear here.' : setup.checking ? 'Getting the news…' : 'No stories from the last few days.'}</p>}
      {learn && <AddToLearning title={learn.title} url={learn.url} close={() => setLearn(null)} />}
    </div>
  )
}

function Story({ item: i, ai, learn }: { item: NewsItem; ai: boolean; learn: () => void }) {
  const ui = useUi()
  const [busy, setBusy] = useState(false)
  const idea = () => ui.run(async () => {
    ui.openContent(await api.saveContent({ title: i.title.slice(0, 300), notes: i.summary || i.text, sourceTitle: `${i.title}, ${i.source}`.slice(0, 500), sourceUrl: i.url }))
  })
  return (
    <article className={`story ${i.read ? 'is-read' : ''}`}>
      <StoryLink item={i} />
      <p className="meta">{[i.source, ago(i.published), i.points > 0 && `${i.points} points`, i.also.length > 0 && `also in ${i.also.join(', ')}`].filter(Boolean).join(' · ')}{i.why.length > 0 && <span className="why">{i.why.join(', ')}</span>}</p>
      {(i.summary || i.text) && <p className="sum">{i.summary || (i.text.length > 260 ? `${i.text.slice(0, 260).replace(/\s+\S*$/, '')}…` : i.text)}</p>}
      <div className="acts">
        <button aria-pressed={i.saved} onClick={() => ui.run(() => api.saveNews(i.id, !i.saved))}><Bookmark size={14} fill={i.saved ? 'currentColor' : 'none'} />{i.saved ? 'Saved' : 'Save'}</button>
        {ai && !i.summary && <button disabled={busy} onClick={async () => { setBusy(true); await ui.run(() => api.summariseNews(i.id)); setBusy(false) }}><Sparkles size={14} />{busy ? 'Reading…' : 'Summarise'}</button>}
        <button onClick={learn}><GraduationCap size={14} />Add to learning</button>
        <button onClick={idea}><Lightbulb size={14} />Turn into post</button>
        {i.commentsUrl && i.commentsUrl !== i.url && <a href={i.commentsUrl} target="_blank" rel="noreferrer"><MessageSquare size={14} />{i.comments} comments</a>}
        {!i.saved && <button onClick={() => ui.run(async () => { await api.hideNews(i.id, true); ui.toast({ text: 'Story hidden', undo: () => void ui.run(() => api.hideNews(i.id, false)) }) })}><EyeOff size={14} />Hide</button>}
      </div>
    </article>
  )
}
export function StoryLink({ item }: { item: NewsItem }) {
  return <a className="story-title" href={item.url} target="_blank" rel="noreferrer" onClick={() => void api.readNews(item.id).catch(() => {})}>{item.title}</a>
}
