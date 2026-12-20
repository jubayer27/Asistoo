import { useState } from 'react'
import { addDays, toDay } from '@shared/dates'
import type { Task, TaskFilter } from '@shared/types'
import { Goals } from '../components/Agent'
import { QuickAdd } from '../components/QuickAdd'
import { TaskRow } from '../components/TaskRow'
import { api, useLive, useUi } from '../lib'

export function Tasks() {
  const ui = useUi()
  const [filter, setFilter] = useState<TaskFilter>('open')
  const [area, setArea] = useState<string>('')
  const agent = useLive(() => api.agent(), [])
  const all = useLive(() => api.listTasks(filter), [filter])
  const active = ui.areas.some((a) => a.id === area) ? area : ''
  const tasks = (all ?? []).filter((t) => !active || t.areaId === active)
  const today = toDay(new Date()), week = addDays(today, 7)
  const groups: [string, Task[]][] = filter === 'done' ? [['Done', tasks]] : [
    ['Late', tasks.filter((t) => t.dueDate && t.dueDate < today)],
    ['Today', tasks.filter((t) => t.dueDate === today)],
    ['Next 7 days', tasks.filter((t) => t.dueDate && t.dueDate > today && t.dueDate <= week)],
    ['Later', tasks.filter((t) => t.dueDate && t.dueDate > week)],
    ['No date', tasks.filter((t) => !t.dueDate)]
  ]
  return (
    <div className="page">
      <header className="head split"><h1>Tasks</h1>
        <div className="seg" role="group" aria-label="Show">{(['open', 'done'] as const).map((f) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f === 'open' ? 'Open' : 'Done'}</button>)}</div>
      </header>
      <QuickAdd extra={active ? { areaId: active } : undefined} />
      <div className="chips" role="group" aria-label="Filter by area">
        <button aria-pressed={!active} onClick={() => setArea('')}>All areas</button>
        {ui.areas.map((a) => <button key={a.id} aria-pressed={active === a.id} onClick={() => setArea(a.id)}><i style={{ background: a.color }} />{a.name}</button>)}
      </div>
      {filter === 'open' && !active && agent && agent.goals.length > 0 && <Goals goals={agent.goals} />}
      {groups.filter(([, list]) => list.length).map(([name, list]) => <section key={name}><h2>{name}<span className="count">{list.length}</span></h2>{list.map((t) => <TaskRow key={t.id} task={t} />)}</section>)}
      {filter === 'open' && !active && agent && !agent.goals.length && <Goals goals={[]} />}
      {all && !tasks.length && <p className="none">{filter === 'done' ? 'Finished tasks will appear here.' : 'No open tasks here.'}</p>}
    </div>
  )
}
