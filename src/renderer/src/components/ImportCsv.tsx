import { useState } from 'react'
import type { CsvFile, DateOrder, Pipeline } from '@shared/crm'
import { matchLabel } from '@shared/enquiry'
import { api, useUi } from '../lib'
import { Modal } from './form'

export function ImportCsv({ pipeline, file, close }: { pipeline: Pipeline; file: CsvFile; close: () => void }) {
  const ui = useUi()
  const [columns, setColumns] = useState<string[]>(() => {
    const used = new Set<string>()
    return file.headers.map((h) => {
      const k = h.trim().toLowerCase()
      const t = k === 'stage' || k === 'status' ? 'stage' : /^(notes?|comments?|message)$/.test(k) ? 'log' : matchLabel(h, pipeline.fields) ?? ''
      if (used.has(t)) return ''
      used.add(t)
      return t
    })
  })
  const [dates, setDates] = useState<DateOrder | ''>('')
  const [busy, setBusy] = useState(false)
  const hasDate = pipeline.fields.some((f) => f.type === 'date' && columns.includes(f.id))
  const named = columns.includes('name') || columns.includes('organisation')
  const go = async () => {
    setBusy(true)
    const r = await ui.run(() => api.csvImport({ pipelineId: pipeline.id, columns, dates: dates || 'ymd' }))
    setBusy(false)
    if (!r) return
    close()
    ui.toast({ text: [`${r.added} added`, r.skipped && `${r.skipped} already here`, r.unnamed && `${r.unnamed} without a name left out`, r.problems && `${r.problems} with details to check in their history`].filter(Boolean).join(', ') })
  }
  return (
    <Modal title={`Import into ${pipeline.name}`} close={close}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void go() }}>
        <p className="soft">{file.name} has {file.rows} {file.rows === 1 ? 'row' : 'rows'}. Choose where each column goes.</p>
        <div className="map">{file.headers.map((h, i) => (
          <label key={i}><span><b>{h || `Column ${i + 1}`}</b><small>{file.sample.map((r) => r[i]).filter(Boolean).join(', ').slice(0, 60) || 'Empty'}</small></span>
            <select value={columns[i]} onChange={(e) => setColumns((c) => c.map((x, j) => (j === i ? e.target.value : x)))}>
              <option value="">Leave out</option><option value="name">Name</option><option value="organisation">Organisation</option><option value="email">Email</option><option value="phone">Phone</option><option value="source">Came from</option><option value="stage">Stage</option>
              {pipeline.fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}<option value="log">History note</option>
            </select></label>
        ))}</div>
        {hasDate && <label>How are dates written in this file?<select required value={dates} onChange={(e) => setDates(e.target.value as DateOrder)}><option value="">Choose one</option><option value="dmy">Day first, like 31/12/2026</option><option value="mdy">Month first, like 12/31/2026</option><option value="ymd">Year first, like 2026-12-31</option></select></label>}
        {!named && <p className="late">Choose which column holds the name.</p>}
        <p className="soft">People you already have are matched by email or phone. Anything that does not fit is kept as a note on the card.</p>
        <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={busy || !named || (hasDate && !dates)}>Import {file.rows} {file.rows === 1 ? 'row' : 'rows'}</button></footer>
      </form>
    </Modal>
  )
}
