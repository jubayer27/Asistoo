export type StageKind = 'open' | 'won' | 'lost'
export type FieldType = 'text' | 'long' | 'number' | 'date' | 'select' | 'check' | 'url'
export type LogKind = 'note' | 'whatsapp' | 'email' | 'call' | 'meeting' | 'stage'
export const LOG_KINDS: [Exclude<LogKind, 'stage'>, string][] = [['note', 'Note'], ['whatsapp', 'WhatsApp'], ['email', 'Email'], ['call', 'Call'], ['meeting', 'Meeting']]
export const FIELD_TYPES: [FieldType, string][] = [['text', 'Short text'], ['long', 'Long text'], ['number', 'Number'], ['date', 'Date'], ['select', 'Choice from a list'], ['check', 'Yes or no'], ['url', 'Web link']]
export const SOURCES = ['WhatsApp', 'Email', 'Website', 'Facebook', 'Referral', 'Phone']

export interface Stage { id: string; pipelineId: string; name: string; kind: StageKind; limitDays: number | null }
/** remind: 'off', 'always', or the id of the stage at which the date stops mattering. */
export interface Field { id: string; pipelineId: string; name: string; type: FieldType; options: string[]; onCard: boolean; remind: string }
export interface Pipeline { id: string; name: string; itemName: string; checklist: string[]; stages: Stage[]; fields: Field[]; openCards: number; cards: number }

export interface Person { id: string; name: string; organisation: string; email: string; phone: string; source: string; about: string; createdAt: string; cards: CardRef[] }
export interface PersonInput { name: string; organisation?: string; email?: string; phone?: string; source?: string; about?: string }
export interface CardRef { id: string; pipelineId: string; pipelineName: string; stageName: string; kind: StageKind }

export interface Card {
  id: string; pipelineId: string; stageId: string; stageSince: string
  person: Omit<Person, 'cards' | 'createdAt'>
  values: Record<string, string>
  next: { title: string; dueDate: string | null; dueTime: string | null } | null
  checksDone: number; checksTotal: number
}
export interface Check { id: string; name: string; done: boolean }
export interface LogEntry { id: string; kind: LogKind; text: string; at: string }
export interface CardDetail extends Card { checks: Check[]; log: LogEntry[]; others: CardRef[]; canUndoMove: boolean }
export interface CardInput { pipelineId: string; stageId?: string; personId?: string; person?: PersonInput; values?: Record<string, string>; message?: string; messageKind?: Exclude<LogKind, 'stage'> }

export type DateOrder = 'ymd' | 'dmy' | 'mdy'
export interface CsvFile { name: string; headers: string[]; rows: number; sample: string[][] }
export interface CsvPlan { pipelineId: string; columns: string[]; dates: DateOrder }
export interface CsvResult { added: number; skipped: number; unnamed: number; problems: number }

interface Template {
  name: string; itemName: string; about: string
  /** Tells the local AI which emails belong here. */
  mail?: string
  stages: [name: string, limitDays: number | null, kind?: StageKind][]
  fields: { name: string; type: FieldType; options?: string[]; onCard?: boolean; remindUntil?: string | true }[]
  checklist: string[]
}
/** Starting points only. Everything in them can be changed after the pipeline is made. */
export const TEMPLATES: Record<string, Template> = {
  students: {
    name: 'Students', itemName: 'student', about: 'From first enquiry to enrolment', mail: 'Someone asking about studying, courses, admission or a visa for themselves or their child',
    stages: [['Enquiry', 2], ['Counselling', 5], ['Documents', 10], ['Applied', 21], ['Offer', 10], ['Visa', 30], ['Enrolled', null, 'won'], ['Not proceeding', null, 'lost']],
    fields: [{ name: 'Preferred country', type: 'text', onCard: true }, { name: 'Intake', type: 'text', onCard: true }, { name: 'Course interest', type: 'text' }, { name: 'Last qualification', type: 'text' }, { name: 'English test', type: 'text' }, { name: 'Budget', type: 'text' }],
    checklist: ['Passport', 'Academic transcripts', 'English test result', 'Personal statement', 'References', 'Financial documents']
  },
  applications: {
    name: 'Applications', itemName: 'application', about: 'One card for each university a student applies to', mail: 'News from a university or portal about an application, offer or decision',
    stages: [['Preparing', 7], ['Submitted', 21], ['Conditional offer', 10], ['Unconditional offer', 10], ['Accepted', null, 'won'], ['Rejected or withdrawn', null, 'lost']],
    fields: [{ name: 'University', type: 'text', onCard: true }, { name: 'Course', type: 'text', onCard: true }, { name: 'Intake', type: 'text' }, { name: 'Application deadline', type: 'date', onCard: true, remindUntil: 'Submitted' }, { name: 'Application ID', type: 'text' }, { name: 'Portal', type: 'url' }],
    checklist: ['Application form', 'Transcripts uploaded', 'Personal statement uploaded', 'References uploaded', 'Application fee']
  },
  partners: {
    name: 'B2B partners', itemName: 'partner', about: 'Agencies, institutions and other businesses', mail: 'An agency, institution or company about a partnership, commission or cooperation',
    stages: [['New lead', 2], ['Contacted', 5], ['Meeting', 7], ['Agreement', 10], ['Active partner', null, 'won'], ['Not a fit', null, 'lost']],
    fields: [{ name: 'Country', type: 'text', onCard: true }, { name: 'Partner type', type: 'select', options: ['Agency', 'Institution', 'Service provider', 'Other'], onCard: true }, { name: 'Website', type: 'url' }, { name: 'Commission terms', type: 'long' }, { name: 'Agreement expires', type: 'date', remindUntil: true }],
    checklist: ['Company registration', 'Signed agreement', 'Payment details']
  },
  clients: {
    name: 'Clients', itemName: 'client', about: 'For freelancers and service businesses', mail: 'A client or possible client about a project, quote or invoice',
    stages: [['Lead', 3], ['Proposal', 5], ['In progress', null], ['Invoiced', 14], ['Paid', null, 'won'], ['Lost', null, 'lost']],
    fields: [{ name: 'Project', type: 'text', onCard: true }, { name: 'Value', type: 'number', onCard: true }, { name: 'Delivery date', type: 'date', onCard: true, remindUntil: 'Invoiced' }],
    checklist: ['Proposal sent', 'Contract signed', 'Invoice sent']
  },
  jobs: {
    name: 'Job search', itemName: 'job', about: 'Track the roles you apply for', mail: 'An employer or recruiter about a job or interview',
    stages: [['Saved', 5], ['Applied', 14], ['Interview', 7], ['Offer', 5], ['Accepted', null, 'won'], ['Closed', null, 'lost']],
    fields: [{ name: 'Role', type: 'text', onCard: true }, { name: 'Closing date', type: 'date', onCard: true, remindUntil: 'Applied' }, { name: 'Link', type: 'url' }],
    checklist: ['CV tailored', 'Cover letter']
  },
  blank: { name: 'New pipeline', itemName: 'item', about: 'Start with three stages and build your own', stages: [['To do', null], ['In progress', null], ['Done', null, 'won']], fields: [], checklist: [] }
}

const pad = (n: string) => n.padStart(2, '0')
export function parseDate(text: string, order: DateOrder): string | null {
  const m = text.trim().match(/^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:[T ].*)?$/)
  if (!m) return null
  const iso = m[1]!.length === 4
  let [y, mo, d] = iso ? [m[1]!, m[2]!, m[3]!] : order === 'mdy' ? [m[3]!, m[1]!, m[2]!] : [m[3]!, m[2]!, m[1]!]
  if (y.length === 2) y = `20${y}`
  if (y.length !== 4) return null
  const date = new Date(Number(y), Number(mo) - 1, Number(d))
  return date.getMonth() === Number(mo) - 1 && date.getDate() === Number(d) ? `${y}-${pad(mo)}-${pad(d)}` : null
}

/** Cleans a value for its field. Returns null when it does not fit; an empty string clears the field. */
export function cleanValue(field: Pick<Field, 'type' | 'options'>, raw: string, order: DateOrder = 'ymd'): string | null {
  const v = raw.trim()
  if (!v) return ''
  switch (field.type) {
    case 'number': { const n = v.replace(/[\s,]/g, ''); return /^-?\d+(\.\d+)?$/.test(n) ? n : null }
    case 'date': return parseDate(v, order)
    case 'select': return field.options.find((o) => o.toLowerCase() === v.toLowerCase()) ?? null
    case 'check': return /^(1|yes|y|true|done|x)$/i.test(v) ? '1' : /^(0|no|n|false)$/i.test(v) ? '' : null
    case 'url': {
      const full = /^[a-z][a-z\d+.-]*:/i.test(v) ? v : `https://${v}`
      try { const u = new URL(full); return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? full : null } catch { return null }
    }
    default: return v
  }
}
