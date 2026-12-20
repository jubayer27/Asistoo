import { useState } from 'react'
import { api, useLive, useUi } from '../lib'
import { Modal } from './form'

export function AddToLearning({ title, url, close }: { title: string; url: string; close: () => void }) {
  const ui = useUi()
  const home = useLive(() => api.learning(), [])
  const [pick, setPick] = useState<string | null>(null), [name, setName] = useState('')
  if (!home) return null
  const topics = home.topics.filter((t) => t.status !== 'done'), choice = pick ?? topics[0]?.id ?? 'new'
  return <Modal title="Add to learning" close={close}><form className="stack" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => {
    const id = choice === 'new' ? await api.saveTopic({ name }) : choice
    await api.addResource(id, { title, url })
    close(); ui.toast({ text: `Added to ${choice === 'new' ? name.trim() : topics.find((t) => t.id === choice)!.name}` })
  }) }}>
    <p>{title}</p>
    {topics.length > 0 && <label>Topic<select value={choice} onChange={(e) => setPick(e.target.value)}>{topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}<option value="new">New topic</option></select></label>}
    {choice === 'new' && <label>Name of the topic<input autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} /></label>}
    <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={choice === 'new' && !name.trim()}>Add</button></footer>
  </form></Modal>
}
