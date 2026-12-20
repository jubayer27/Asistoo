import { FileText, Repeat, UserRound } from 'lucide-react'
import { dayLabel, timeLabel, toDay } from '@shared/dates'
import type { Task } from '@shared/types'
import { api, useUi } from '../lib'

export const PRIORITY = ['None', 'Low', 'Medium', 'High'] as const

export function Check({ task }: { task: Task }) {
  const ui = useUi()
  const toggle = () => ui.run(async () => {
    await api.setTaskDone(task.id, !task.completedAt)
    if (!task.completedAt) ui.toast({ text: 'Task done', undo: () => void ui.run(() => api.setTaskDone(task.id, false)) })
  })
  return <input type="checkbox" className={`check p${task.priority}`} checked={!!task.completedAt} onChange={toggle} aria-label={`Mark "${task.title}" ${task.completedAt ? 'not done' : 'done'}`} />
}

export function TaskRow({ task, showDate = true, showHigh = true, showCard = true }: { task: Task; showDate?: boolean; showHigh?: boolean; showCard?: boolean }) {
  const ui = useUi()
  const area = ui.areas.find((a) => a.id === task.areaId)
  const today = toDay(new Date())
  return (
    <div className={`row ${task.completedAt ? 'is-done' : ''}`}>
      <Check task={task} />
      <button className="row-main" onClick={() => ui.openTask(task.id)}>
        <span className="row-title">{task.title}</span>
        {showHigh && task.priority === 3 && <span className="high">High</span>}
        {task.noteId && <FileText size={14} aria-label="Has a linked note" />}
        {task.repeat !== 'none' && <Repeat size={14} aria-label={`Repeats ${task.repeat}`} />}
        <span className="row-meta">
          {showCard && task.card && <span className="area"><UserRound size={13} />{task.card.name}</span>}
          {area && <span className="area"><i style={{ background: area.color }} />{area.name}</span>}
          {showDate && task.dueDate && <span className={!task.completedAt && task.dueDate < today ? 'late' : ''}>{dayLabel(task.dueDate, today)}{task.dueTime && ` ${timeLabel(task.dueTime)}`}</span>}
        </span>
      </button>
    </div>
  )
}
