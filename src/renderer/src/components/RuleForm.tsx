import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ACTIONS, canDo, hasDays, isCard, isMail, TRIGGERS, type Do, type Match, type Names, type Only, type RuleInput, type Trigger, type When } from '@shared/automations'
import { api, useUi } from '../lib'
import { Modal } from './form'

/** Builds a rule: what starts it, which items count, and what is prepared. */
export function RuleForm({ from, names, close }: { from: RuleInput; names: Names; close: () => void }) {
  const ui = useUi(), [r, setR] = useState(from), [match, setMatch] = useState<Match>({ count: 0, names: [] }), [existing, setExisting] = useState(false)
  const { when: w, only: o } = r, { pipelines, labels, templates } = names, p = pipelines.find((x) => x.id === w.pipelineId)
  const setWhen = (x: Partial<When>) => setR((v) => ({ ...v, when: { ...v.when, ...x } })), setOnly = (x: Partial<Only>) => setR((v) => ({ ...v, only: { ...v.only, ...x } }))
  const put = (i: number, s: Do) => setR((v) => ({ ...v, steps: v.steps.map((x, n) => (n === i ? s : x)) }))
  const blank = (k: Do['do']): Do => k === 'draft' ? { do: k, wish: '', templateId: null } : k === 'task' ? { do: k, text: '', inDays: 0 } : k === 'card' ? { do: k, pipelineId: pipelines[0]?.id ?? '' }
    : k === 'stage' ? { do: k, stageId: (p ?? pipelines[0])?.stages[0]?.id ?? '' } : k === 'label' ? { do: k, labelId: labels[0]?.id ?? '' } : { do: k, text: '' }
  const start = (kind: Trigger) => setR((v) => {
    const q = isCard(kind) ? (pipelines.find((x) => x.id === v.when.pipelineId) ?? pipelines[0]) : undefined, steps = v.steps.filter((s) => canDo(kind, s.do) && !(s.do === 'stage' && isCard(kind)))
    return { ...v, when: { kind, days: v.when.days || 3, pipelineId: q?.id ?? null, stageId: kind === 'stage' ? q?.stages[0]?.id ?? null : null, fieldId: kind === 'date' ? q?.fields.find((f) => f.type === 'date')?.id ?? null : null }, steps: steps.length ? steps : [{ do: 'task', text: '', inDays: 0 }] }
  })
  const pick = (pid: string) => { const q = pipelines.find((x) => x.id === pid)!; setWhen({ pipelineId: pid, stageId: w.kind === 'stage' ? q.stages[0]!.id : null, fieldId: w.kind === 'date' ? q.fields.find((f) => f.type === 'date')?.id ?? null : null }); setR((v) => ({ ...v, steps: v.steps.map((s) => (s.do === 'stage' ? { ...s, stageId: q.stages[0]!.id } : s)) })) }
  useEffect(() => { let on = true; const t = setTimeout(() => void api.previewRule(r).then((m) => on && setMatch(m), () => on && setMatch({ count: 0, names: [] })), 250); return () => { on = false; clearTimeout(t) } }, [JSON.stringify([w, o])])
  // Each kind of step is used once, apart from tasks and notifications.
  const kinds = (now?: Do['do']) => ACTIONS.filter(([k]) => k === now || (canDo(w.kind, k) && (k === 'task' || k === 'notify' || !r.steps.some((s) => s.do === k)) && !((k === 'card' || k === 'stage') && !pipelines.length) && !(k === 'label' && !labels.length)))
  const dates = p?.fields.filter((f) => f.type === 'date') ?? [], target = isCard(w.kind) ? (p ? [p] : []) : pipelines
  const who = w.kind === 'met' || w.kind === 'published' ? '{about} is replaced by the title.' : isMail(w.kind) ? '{name} and {about} are replaced by the sender and the subject.' : '{name} is replaced by the person.'
  return <Modal title={from.id ? 'Edit rule' : 'New rule'} close={close}>
    <form className="stack rule-form" onSubmit={(e) => { e.preventDefault(); void ui.run(async () => { await api.saveRule(r, existing); ui.toast({ text: from.id ? 'Rule saved' : 'The rule is on' }); close() }) }}>
      <label>Name<input autoFocus required maxLength={80} placeholder="For example Follow up with students" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} /></label>
      <fieldset><legend>When</legend>
        <select aria-label="What starts it" value={w.kind} onChange={(e) => start(e.target.value as Trigger)}>{TRIGGERS.filter(([k]) => !isCard(k) || pipelines.length).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <div className="grid2">
          {isCard(w.kind) && <label>Pipeline<select value={w.pipelineId ?? ''} onChange={(e) => pick(e.target.value)}>{!p && <option value="">Choose</option>}{pipelines.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
          {isCard(w.kind) && w.kind !== 'date' && <label>Stage<select required={w.kind === 'stage'} value={w.stageId ?? ''} onChange={(e) => setWhen({ stageId: e.target.value || null })}>{w.kind !== 'stage' ? <option value="">Any open stage</option> : !w.stageId && <option value="">Choose</option>}{p?.stages.filter((s) => w.kind === 'stage' || s.kind === 'open').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
          {w.kind === 'date' && <label>Date field<select required value={w.fieldId ?? ''} onChange={(e) => setWhen({ fieldId: e.target.value })}>{!w.fieldId && <option value="">{dates.length ? 'Choose' : 'This pipeline has none'}</option>}{dates.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
          {hasDays(w.kind) && <label>{w.kind === 'date' ? 'Days before' : 'After how many days'}<input type="number" required min={w.kind === 'date' ? 0 : 1} max={365} value={Number.isNaN(w.days) ? '' : w.days} onChange={(e) => setWhen({ days: e.target.valueAsNumber })} /></label>}
        </div>
        {w.kind === 'quiet' && <small>Emails and logged messages, calls and meetings count as contact. Someone with a task planned for later is left alone.</small>}
        {w.kind === 'stuck' && <small>A card with a task planned for later is left alone.</small>}
      </fieldset>
      <fieldset><legend>Only if</legend>
        <div className="grid2">
          {isMail(w.kind) && <><label>{w.kind === 'waiting' ? 'I wrote to' : 'It is from'}<select value={o.pipelineId ? `p:${o.pipelineId}` : o.from} onChange={(e) => { const v = e.target.value; setOnly(v.startsWith('p:') ? { from: 'anyone', pipelineId: v.slice(2) } : { from: v as Only['from'], pipelineId: null }) }}><option value="anyone">Anyone</option><option value="known">Someone in People</option><option value="new">Someone new</option>{w.kind !== 'waiting' && <option value="form">My website form</option>}{pipelines.map((x) => <option key={x.id} value={`p:${x.id}`}>Someone in {x.name}</option>)}</select></label>
            {labels.length > 0 && <label>It has the label<select value={o.labelId ?? ''} onChange={(e) => setOnly({ labelId: e.target.value || null })}><option value="">Any</option>{labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>}</>}
          <label>It mentions one of these<input maxLength={300} placeholder="Any words, for example visa, offer" value={o.words} onChange={(e) => setOnly({ words: e.target.value })} /></label>
        </div>
      </fieldset>
      <fieldset><legend>Then</legend>
        {r.steps.map((s, i) => <div key={i} className="step">
          <select aria-label={`Step ${i + 1}`} value={s.do} onChange={(e) => put(i, blank(e.target.value as Do['do']))}>{kinds(s.do).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          {s.do === 'draft' && <><select aria-label="How" value={s.templateId ?? ''} onChange={(e) => put(i, { ...s, templateId: e.target.value || null })}><option value="">With the local AI</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>{!s.templateId && <input className="wish" aria-label="What the reply should say" maxLength={1000} placeholder="What it should say (optional)" value={s.wish} onChange={(e) => put(i, { ...s, wish: e.target.value })} />}</>}
          {s.do === 'task' && <><input required maxLength={300} aria-label="Task" placeholder="For example Call {name}" value={s.text} onChange={(e) => put(i, { ...s, text: e.target.value })} /><select aria-label="Due" value={s.inDays} onChange={(e) => put(i, { ...s, inDays: Number(e.target.value) })}>{[...new Set([0, 1, 2, 3, 7, 14, s.inDays])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n === 0 ? 'Same day' : n === 1 ? 'Next day' : `In ${n} days`}</option>)}</select></>}
          {s.do === 'card' && <select required aria-label="Pipeline to add to" value={s.pipelineId} onChange={(e) => put(i, { ...s, pipelineId: e.target.value })}>{pipelines.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
          {s.do === 'stage' && <select required aria-label="Stage to move to" value={s.stageId} onChange={(e) => put(i, { ...s, stageId: e.target.value })}>{target.map((x) => <optgroup key={x.id} label={x.name}>{x.stages.map((y) => <option key={y.id} value={y.id}>{y.name}</option>)}</optgroup>)}</select>}
          {s.do === 'label' && <select required aria-label="Label" value={s.labelId} onChange={(e) => put(i, { ...s, labelId: e.target.value })}>{labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>}
          {s.do === 'notify' && <input required maxLength={300} aria-label="Notification" placeholder="For example New email from {name}" value={s.text} onChange={(e) => put(i, { ...s, text: e.target.value })} />}
          <button type="button" className="icon" aria-label="Remove step" disabled={r.steps.length < 2} onClick={() => setR({ ...r, steps: r.steps.filter((_, n) => n !== i) })}><Trash2 size={15} /></button></div>)}
        {r.steps.length < 5 && <button type="button" className="link" onClick={() => setR({ ...r, steps: [...r.steps, blank(kinds()[0]![0])] })}>Add a step</button>}
        {r.steps.some((s) => s.do === 'task' || s.do === 'notify') && <small>{who}</small>}
        {r.steps.some((s) => s.do === 'draft') && <small>The reply is saved as a draft. You check it and send it yourself.</small>}
      </fieldset>
      {match.count > 0 ? <label className="tick"><input type="checkbox" className="box" checked={existing} onChange={(e) => setExisting(e.target.checked)} />Also do this for {match.count === 1 ? 'the one' : `the ${match.count}`} that {match.count === 1 ? 'matches' : 'match'} now: {match.names.join(', ')}{match.count > match.names.length && ` and ${match.count - match.names.length} more`}</label>
        : <small>The rule acts on what happens from now on.</small>}
      <footer><button type="button" className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!r.name.trim()}>{from.id ? 'Save' : 'Turn on'}</button></footer>
    </form></Modal>
}
