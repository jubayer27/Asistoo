import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { Person } from '@shared/crm'
import { NewCard } from '../components/NewCard'
import { ContactButtons, PersonForm, PersonMail, PersonMeetings } from '../components/PersonForm'
import { api, useLive, useUi } from '../lib'

export function People({ selected }: { selected: string | null }) {
  const ui = useUi()
  const people = useLive(() => api.listPeople(), [])
  const [find, setFind] = useState('')
  const q = find.trim().toLowerCase()
  const shown = (people ?? []).filter((p) => !q || [p.name, p.organisation, p.email, p.phone].some((v) => v.toLowerCase().includes(q)))
  const person = people?.find((p) => p.id === selected)
  return (
    <div className="notes">
      <div className="note-list">
        <header className="head"><h1>People</h1></header>
        <input type="search" className="tag-filter" placeholder="Find a person" aria-label="Find a person" value={find} onChange={(e) => setFind(e.target.value)} />
        <div className="note-scroll">
          {shown.map((p) => <button key={p.id} className="note-item" aria-current={p.id === selected} onClick={() => ui.openPerson(p.id)}><b>{p.name}</b><span>{p.organisation || p.email || p.phone || 'No contact details'}</span><small>{p.cards.map((c) => c.stageName).join(', ')}</small></button>)}
          {people && !people.length && <p className="none">People appear here when you add them to a pipeline.</p>}
        </div>
      </div>
      {person ? <Detail key={person.id} person={person} /> : <div className="editor blank"><p>{people?.length ? 'Choose a person to see everything about them.' : 'No people yet.'}</p></div>}
    </div>
  )
}

function Detail({ person }: { person: Person }) {
  const ui = useUi()
  const [addTo, setAddTo] = useState('')
  const target = ui.pipelines.find((p) => p.id === addTo)
  const { cards: _, createdAt: __, ...contact } = person
  return (
    <div className="editor person">
      <header className="head split"><h1>{person.name}</h1><div className="tools"><ContactButtons person={contact} />
        <button className="icon" title="Delete person" aria-label="Delete person" onClick={() => ui.run(async () => { await api.deletePerson(person.id); ui.toast({ text: `${person.name} deleted. Erased for good after 30 days.`, undo: () => void ui.run(() => api.restorePerson(person.id)) }) })}><Trash2 size={16} /></button></div></header>
      <PersonForm person={contact} />
      <section><h2>In your pipelines</h2>
        {person.cards.map((o) => <button key={o.id} className="linked" onClick={() => ui.openCard(o.id)}><span>{o.pipelineName}</span><small>{o.stageName}</small></button>)}
        <select aria-label={`Add ${person.name} to a pipeline`} value="" onChange={(e) => setAddTo(e.target.value)}><option value="">Add {person.name} to…</option>{ui.pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      </section>
      <PersonMeetings id={person.id} />
      <PersonMail email={person.email} />
      {target && <NewCard pipeline={target} person={person} close={() => setAddTo('')} />}
    </div>
  )
}
