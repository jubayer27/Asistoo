import { FolderOpen, Paperclip, X } from 'lucide-react'
import type { AttachTo } from '@shared/files'
import { api, useLive, useUi } from '../lib'

/** The files that belong to a task, meeting, note or person. They stay where they are on the computer. */
export function Attached({ kind, id }: { kind: AttachTo; id: string }) {
  const ui = useUi(), list = useLive(() => api.attachments(kind, id), [kind, id])
  return <div className="files-of" role="group" aria-label="Files">
    {list?.map((f) => <div key={f.id}><Paperclip size={14} />{f.missing ? <span className="soft">{f.name} was moved or deleted</span> : <button className="link" title={f.name} onClick={() => ui.run(() => api.openAttachment(f.id))}>{f.name}</button>}
      {!f.missing && <button className="icon" aria-label={`Show ${f.name} in its folder`} title="Show in its folder" onClick={() => ui.run(() => api.showAttachment(f.id))}><FolderOpen size={14} /></button>}
      <button className="icon" aria-label={`Take ${f.name} off`} title="Take off. The file stays on your computer." onClick={() => ui.run(() => api.removeAttachment(f.id))}><X size={14} /></button></div>)}
    <div><button className="btn small quiet" onClick={() => ui.run(() => api.attachFiles(kind, id))}><Paperclip size={14} />Attach a file</button></div>
  </div>
}
