import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

interface Props { value: string; save: (v: string) => unknown; label: string; multiline?: boolean; type?: string; placeholder?: string; list?: string; maxLength?: number; bare?: boolean; className?: string; rows?: number; min?: number; max?: number; step?: string }
/** A text field that saves when you leave it, press Enter, or the screen goes away. */
export function SaveField({ value, save, label, multiline, bare, className, rows, ...rest }: Props) {
  const [text, setText] = useState(value)
  const ref = useRef({ text, value, save })
  ref.current = { text, value, save }
  useEffect(() => setText(value), [value])
  const commit = () => { const r = ref.current; if (r.text !== r.value) r.save(r.text) }
  useEffect(() => {
    window.addEventListener('pagehide', commit)
    return () => { window.removeEventListener('pagehide', commit); commit() }
  }, [])
  const common = { ...rest, className, value: text, onBlur: commit, 'aria-label': bare ? label : undefined }
  const input = multiline
    ? <textarea {...common} rows={rows ?? 2} onChange={(e) => setText(e.target.value)} />
    : <input {...common} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
  return bare ? input : <label>{label}{input}</label>
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId()
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} className="modal" aria-labelledby={id} onClose={close}>
      <header><h2 id={id}>{title}</h2><button type="button" className="icon" aria-label="Close" onClick={close}><X size={17} /></button></header>
      {children}
    </dialog>
  )
}
