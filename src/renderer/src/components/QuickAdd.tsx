import { Plus } from 'lucide-react'
import { useState } from 'react'
import { parseCapture } from '@shared/capture'
import { dayLabel, timeLabel, toDay } from '@shared/dates'
import type { TaskInput } from '@shared/types'
import { api, useUi } from '../lib'
import { PRIORITY } from './TaskRow'

export function describe(t: TaskInput) {
  return [t.dueDate && dayLabel(t.dueDate, toDay(new Date())), t.dueTime && timeLabel(t.dueTime), t.priority ? `${PRIORITY[t.priority]} priority` : ''].filter(Boolean).join(', ')
}

export function QuickAdd({ extra, placeholder = 'Add a task, like "Call Rahim tomorrow 4pm"', autoFocus }: { extra?: Partial<TaskInput>; placeholder?: string; autoFocus?: boolean }) {
  const ui = useUi()
  const [text, setText] = useState('')
  const parsed = text.trim() ? parseCapture(text) : null
  const hint = parsed && describe(parsed)
  return (
    <form className="quick" onSubmit={async (e) => {
      e.preventDefault()
      if (!parsed) return
      if (await ui.run(() => api.createTask({ ...extra, ...parsed }))) setText('')
    }}>
      <Plus size={16} aria-hidden />
      <input autoFocus={autoFocus} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label="Add a task" maxLength={500} />
      {hint && <span className="hint">{hint}</span>}
      {parsed && <button className="btn small primary">Add task</button>}
    </form>
  )
}
