import type { Ref } from './assistant'
import type { Pipeline } from './crm'
import type { MailLabel, MailTemplate } from './mail'

export type Trigger = 'arrived' | 'unanswered' | 'waiting' | 'stage' | 'stuck' | 'quiet' | 'date' | 'met' | 'published'
export const TRIGGERS: [Trigger, string][] = [
  ['arrived', 'An email arrives'], ['unanswered', 'An email waits for my reply'], ['waiting', 'Someone has not replied to my email'],
  ['stage', 'A card enters a stage'], ['stuck', 'A card stays in a stage'], ['quiet', 'There is no contact with someone'], ['date', 'A date on a card is near'],
  ['met', 'A meeting ends'], ['published', 'I publish a post']
]
export const isMail = (t: Trigger) => t === 'arrived' || t === 'unanswered' || t === 'waiting'
export const isCard = (t: Trigger) => t === 'stage' || t === 'stuck' || t === 'quiet' || t === 'date'
export const hasDays = (t: Trigger) => t === 'unanswered' || t === 'waiting' || t === 'stuck' || t === 'quiet' || t === 'date'

export interface When { kind: Trigger; days: number; pipelineId: string | null; stageId: string | null; fieldId: string | null }
/** Extra conditions. from and labelId only count for email. */
export interface Only { from: 'anyone' | 'known' | 'new' | 'form'; pipelineId: string | null; labelId: string | null; words: string }
export type Do =
  | { do: 'draft'; wish: string; templateId: string | null }
  | { do: 'task'; text: string; inDays: number }
  | { do: 'card'; pipelineId: string }
  | { do: 'stage'; stageId: string }
  | { do: 'label'; labelId: string }
  | { do: 'notify'; text: string }
export const ACTIONS: [Do['do'], string][] = [['draft', 'Prepare a reply'], ['task', 'Add a task'], ['card', 'Add the sender to a pipeline'], ['stage', 'Move the card'], ['label', 'Label the email'], ['notify', 'Show a notification']]
export const canDo = (t: Trigger, d: Do['do']) => d === 'task' || d === 'notify' || (d === 'stage' ? isMail(t) || isCard(t) : isMail(t))

export interface RuleInput { id?: string; name: string; when: When; only: Only; steps: Do[] }
export interface Rule extends RuleInput { id: string; on: boolean; problem: string; runs: number; lastRun: string | null }
export interface Activity { id: string; at: string; by: string; texts: string[]; ref: Ref | null; state: 'done' | 'undone' | 'failed'; canUndo: boolean }
export interface AutomationHome { rules: Rule[]; activity: Activity[] }
export interface Match { count: number; names: string[] }
/** A reply that a rule has prepared and nobody has sent or discarded yet. */
export interface Ready { threadId: string; name: string; subject: string; by: string }

const WHEN: When = { kind: 'arrived', days: 3, pipelineId: null, stageId: null, fieldId: null }
export const ANYONE: Only = { from: 'anyone', pipelineId: null, labelId: null, words: '' }
export const blankRule = (): RuleInput => ({ name: '', when: WHEN, only: ANYONE, steps: [{ do: 'task', text: 'Reply to {name}', inDays: 0 }] })

/** Ready-made rules that fit the pipelines this user has. They are only suggestions until the user saves one. */
export function readyMade(pipelines: Pipeline[]): RuleInput[] {
  const first = pipelines[0], dated = pipelines.flatMap((p) => p.fields.filter((f) => f.type === 'date').map((f) => ({ p, f })))[0]
  return [
    { name: 'Follow up when someone goes quiet', when: { ...WHEN, kind: 'waiting', days: 3 }, only: { ...ANYONE, from: 'known' }, steps: [{ do: 'draft', wish: 'They have not replied. Write a short, friendly follow-up.', templateId: null }] },
    ...(first ? [{ name: 'Handle new website enquiries', when: { ...WHEN, kind: 'arrived' as const }, only: { ...ANYONE, from: 'form' as const }, steps: [{ do: 'draft' as const, wish: 'Thank them for the enquiry and ask for the details that are still missing.', templateId: null }, { do: 'card' as const, pipelineId: first.id }] },
      { name: `Message a ${first.itemName} after a week without contact`, when: { ...WHEN, kind: 'quiet' as const, days: 7, pipelineId: first.id }, only: ANYONE, steps: [{ do: 'task' as const, text: 'Message {name}', inDays: 0 }] }] : []),
    { name: 'Prepare a reply when I am slow', when: { ...WHEN, kind: 'unanswered', days: 1 }, only: { ...ANYONE, from: 'known' }, steps: [{ do: 'draft', wish: '', templateId: null }] },
    ...(dated ? [{ name: `Prepare for ${dated.f.name.toLowerCase()}`, when: { ...WHEN, kind: 'date' as const, days: 14, pipelineId: dated.p.id, fieldId: dated.f.id }, only: ANYONE, steps: [{ do: 'task' as const, text: `Check {name} before the ${dated.f.name.toLowerCase()}`, inDays: 0 }] }] : []),
    { name: 'Write up every meeting', when: { ...WHEN, kind: 'met' }, only: ANYONE, steps: [{ do: 'task', text: 'Write down the next steps from {about}', inDays: 0 }] },
    { name: 'Answer comments after publishing', when: { ...WHEN, kind: 'published' }, only: ANYONE, steps: [{ do: 'task', text: 'Answer comments on {about}', inDays: 1 }] }
  ]
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`
export interface Names { pipelines: Pipeline[]; labels: Pick<MailLabel, 'id' | 'name'>[]; templates: Pick<MailTemplate, 'id' | 'name'>[] }
/** The rule in one sentence. */
export function describe(r: RuleInput, n: Names): string {
  const { when: w, only: o } = r, p = n.pipelines.find((x) => x.id === w.pipelineId), stages = n.pipelines.flatMap((x) => x.stages), stage = stages.find((s) => s.id === w.stageId), item = p ? p.itemName : 'card'
  const who = { anyone: 'someone', known: 'someone in People', new: 'someone new', form: 'the website form' }[o.from], whoIn = o.pipelineId ? `someone in ${n.pipelines.find((x) => x.id === o.pipelineId)?.name ?? 'a deleted pipeline'}` : who
  const label = o.labelId ? ` labelled ${n.labels.find((l) => l.id === o.labelId)?.name ?? 'with a deleted label'}` : ''
  const when = {
    arrived: `When an email${label} arrives from ${whoIn}`, unanswered: `When an email${label} from ${whoIn} waits ${days(w.days)} for my reply`, waiting: `When ${whoIn} has not replied to my email${label} for ${days(w.days)}`,
    stage: `When a ${item} enters ${stage?.name ?? 'a deleted stage'}`, stuck: `When a ${item} stays in ${stage?.name ?? 'the same stage'} for ${days(w.days)}`, quiet: `When there is no contact with a ${item}${stage ? ` in ${stage.name}` : ''} for ${days(w.days)}`,
    date: `When ${p?.fields.find((f) => f.id === w.fieldId)?.name ?? 'a deleted field'} is ${days(w.days)} away`, met: 'When a meeting with other people ends', published: 'When I publish a post'
  }[w.kind]
  const steps = r.steps.map((s) => s.do === 'draft' ? `prepare a reply${s.templateId ? ` from ${n.templates.find((t) => t.id === s.templateId)?.name ?? 'a deleted template'}` : ''}`
    : s.do === 'task' ? `add the task "${s.text}"` : s.do === 'card' ? `add them to ${n.pipelines.find((x) => x.id === s.pipelineId)?.name ?? 'a deleted pipeline'}`
      : s.do === 'stage' ? `move the card to ${stages.find((x) => x.id === s.stageId)?.name ?? 'a deleted stage'}` : s.do === 'label' ? `label it ${n.labels.find((l) => l.id === s.labelId)?.name ?? 'with a deleted label'}` : 'show a notification')
  const list = steps.length > 1 ? `${steps.slice(0, -1).join(', ')} and ${steps.at(-1)}` : steps[0]
  return `${when}${o.words.trim() ? ` and mentions ${o.words.trim()}` : ''}, ${list}.`
}
