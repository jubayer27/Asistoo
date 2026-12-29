/** Pages people describe themselves. They are put together only from these parts, so nothing the AI writes is ever run. */
export const PARTS = {
  folders: { name: 'Folders', about: 'Things sorted into folders: texts, links and files' },
  tasks: { name: 'To-do list', about: 'Things to do, with dates and reminders' },
  calendar: { name: 'Calendar', about: 'Everything on this page that has a date' },
  board: { name: 'Board', about: 'Cards that move from one step to the next' },
  table: { name: 'Table', about: 'Rows and columns, with totals and averages' },
  notes: { name: 'Notes', about: 'One long text' },
  links: { name: 'Links', about: 'Websites you need often' },
  progress: { name: 'Progress', about: 'A number that grows towards a goal' },
  habit: { name: 'Every day', about: 'Things to tick off each day' }
} as const
export type PartKind = keyof typeof PARTS
export const KINDS_OF_PART = Object.keys(PARTS) as PartKind[]
export type ColumnType = 'text' | 'number' | 'date' | 'check'
/** A folder, a step of a board or a column of a table. */
export interface Group { id: string; name: string; type?: ColumnType }
export interface SpaceItem { id: string; partId: string; groupId: string; title: string; body: string; url: string; day: string | null; time: string | null; doneAt: string | null; values: Record<string, string>; taskId: string | null }
export interface SpacePart { id: string; kind: PartKind; name: string; groups: Group[]; text: string; goal: number; have: number; unit: string; items: SpaceItem[] }
export interface Space { id: string; name: string; about: string; open: number; lastAt: string }
export interface SpaceDetail extends Space { parts: SpacePart[]; /** When one thing was asked for, that thing. */ focus: string | null }
export interface SpaceItemInput { id?: string; partId?: string; groupId?: string; title?: string; body?: string; url?: string; day?: string | null; time?: string | null; done?: boolean; values?: Record<string, string> }
/** What is to be built. */
export interface PlannedPart { kind: PartKind; name: string; names: string[]; goal?: number; unit?: string }
export interface SpacePlan { name: string; parts: PlannedPart[]; /** Folders that still need a name from the user. */ nameless?: number }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], N = `(\\d{1,2}|${NUMBERS.slice(1).join('|')}|a couple of|a few|several)`
const num = (s?: string) => (!s ? 0 : /couple/i.test(s) ? 2 : /few|several/i.test(s) ? 3 : /^\d/.test(s) ? Number(s) : NUMBERS.indexOf(s.toLowerCase()))
export const columnType = (name: string): ColumnType => (/\b(?:paid|done|bought|sent|finished|applied|attended|present|received|read|passed|booked)\b/i.test(name) ? 'check' : /\b(?:date|day|deadline|due|when|birthday|start|end)\b/i.test(name) ? 'date'
  : /\b(?:grades?|marks?|scores?|points?|credits?|price|cost|amount|budget|paid|fee|total|pages?|hours?|minutes|weight|reps|sets|distance|km|kg|kilometers|calories|age|number|quantity|percent|percentage|salary|income|expense|rating|steps)\b/i.test(name) ? 'number' : 'text')

/** Words that name a part. The first one that fits counts. */
const WORDS: [PartKind, RegExp][] = [
  ['folders', /\b(?:sub)?folders?\b|\bcategor(?:y|ies)\b|ফোল্ডার/i],
  ['calendar', /ক্যালেন্ডার|\bcalend[ae]rs?\b|\bschedule\b|\btimeline\b|\btimetable\b/i],
  ['board', /\bboards?\b|\bkanban\b|\bpipelines?\b|\bstages\b/i],
  ['habit', /\bhabits?\b|\bevery ?day\b|\bdaily (?:check|routine|tracker|goals?|ticks?)\b|\bstreaks?\b/i],
  ['progress', /\bprogress\b|\bgoal\b|\btarget\b|\bcounter\b/i],
  ['tasks', /\bto-? ?dos?\b(?: lists?)?|\btasks?\b(?: lists?)?|\bcheck ?lists?\b|\bdeadlines?\b|\breminders?\b|\bassignments?\b|\bhome ?work\b|টাস্ক|কাজের তালিকা/i],
  ['table', /\btables?\b|\bspread ?sheets?\b|\bcolumns?\b|\bgrades?\b|\bmarks\b|\bbudget\b|\bexpenses?\b|\bcosts\b|\battendance\b|\bguest list\b|\bresults\b|\bprices\b|টেবিল|নম্বর/i],
  ['links', /\blinks?\b|\bwebsites\b|\bbookmarks?\b/i],
  ['notes', /\bnotes?\b|\bnotebook\b|\bdiary\b|\bjournal\b|নোট/i]
]
export const kindIn = (s: string): PartKind | null => WORDS.find(([, r]) => r.test(s))?.[0] ?? null
/** "maths, physics and chemistry" */
export const namesIn = (s: string): string[] => s.split(/\s*(?:,|;|\band\b|&|\bthen\b)\s*/i).map((x) => x.replace(/^(?:the|a|an|one|called|named|for|my|also|with|like)\s+/i, '').replace(/^(?:the|a|an|for|called)\s+/i, '').replace(/^["“']|["”'.]$/g, '').trim()).filter((x) => x && x.length <= 60 && !/^(?:etc|so on|more|others?|stuff|things)$/i.test(x)).map(cap)

/** What the user said about one part, with certainty. */
export interface Wish { kinds: PartKind[]; folders: number; names: string[]; columns: string[]; stages: string[]; /** Wants ideas too. */ open: boolean; about: string }
const STOP = '(?=[.;]|$|,? (?:and |plus |also |with |then )*(?:a|an|one|my|some|also|with|plus|to|where|so|in|inside|the|please) |,? (?:and )?(?:calendar|notes|links|grades|progress))'
const listAfter = (s: string, word: string) => {
  const m = s.match(new RegExp(`\\b(?:${word})(?: (?:called|named|for|like|such as|as|with the names?))?\\s*:?\\s+(?:my )?(.{2,200}?)${STOP}`, 'i'))
  const l = m && /called|named|for|like|such as|:/.test(m[0].slice(0, m[0].length - m[1]!.length)) ? namesIn(m[1]!).filter((x) => !kindIn(x) || /^(?:assignments?|homework|notes|results|deadlines|grades|marks)$/i.test(x)) : []
  // "With columns date, amount and paid" needs no "called", a list of folders does: "three folders and a calendar".
  const bare = !l.length && /column|stage|step/.test(word) && m ? namesIn(m[1]!.replace(/^(?:with )?(?:the )?(?:stages|steps|columns) (?:called |named )?/i, '')) : []
  if (bare.length > 1 && bare.every((x) => x.split(' ').length <= 3)) return bare
  return l.length > 1 || (l.length === 1 && l[0]!.split(' ').length <= 3 && !/^(?:me|it|them|this|that|each|every|all|everything)\b/i.test(l[0]!)) ? l : []
}
export function wished(raw: string): Wish {
  const s = raw.replace(/[’]/g, "'").replace(/(এক|দুই|তিন|চার|পাঁচ|ছয়)(?:টা|টি)\s+ফোল্ডার/g, (_, n) => `${['এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়'].indexOf(n) + 1} folders`).replace(/\s+/g, ' ').trim(), many = s.match(new RegExp(`\\b${N}\\s+(?:\\w+\\s+)?(?:different |separate |new |main )?folders?\\b`, 'i')) ?? s.match(new RegExp(`\\bfolders? for (?:my |the |all |these )?${N}\\b`, 'i')) ?? s.match(new RegExp(`\\b${N} (?:courses|subjects|classes|modules|clients|projects)\\b`, 'i'))
  const names = listAfter(s, 'folders?|categories'), columns = listAfter(s, 'columns?|table with'), stages = listAfter(s, 'stages|steps|board')
  // A name of a folder such as "Notes" is not a wish for notes.
  let rest = s
  for (const n of [...names, ...columns, ...stages]) rest = rest.replace(new RegExp(`(?<![\\p{L}\\p{M}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{M}])`, 'iu'), ' ')
  const kinds = WORDS.filter(([, r]) => r.test(rest)).map(([k]) => k).filter((k) => k !== 'table' || /table|sheet|column|grade|marks|budget|expense|cost|attendance|guest list|result|price|টেবিল|নম্বর/i.test(rest))
  if (columns.length && !kinds.includes('table')) kinds.push('table')
  if (stages.length && !kinds.includes('board')) kinds.push('board')
  return { kinds, folders: Math.min(12, names.length || num(many?.[1])), names, columns, stages, open: /\b(?:more|other|others|etc|and so on|anything|whatever|useful|everything|features|all i need|what i need|complete|full)\b/i.test(s), about: s }
}

/** Good starts for what people keep track of most. Used without an AI, and to fill what it forgets. */
const USUAL: [RegExp, string, PlannedPart[]][] = [
  [/পড়াশোনা|পড়াশোনা|কোর্স|\b(?:courses?|stud(?:y|ies|ents?|ying)|home ?work|subjects?|class(?:es)?|semester|university|college|school|lectures?|exams?|degree|modules?)\b/i, 'My courses', [{ kind: 'folders', name: 'Folders', names: ['Lectures', 'Assignments', 'Exams', 'Reading', 'Projects', 'Notes'] }, { kind: 'tasks', name: 'Deadlines', names: [] }, { kind: 'calendar', name: 'Calendar', names: [] }, { kind: 'table', name: 'Grades', names: ['Course', 'Work', 'Grade', 'Weight'] }]],
  [/\b(?:gym|work ?outs?|fitness|training|exercises?|weight|running|diet|health)\b/i, 'Training', [{ kind: 'habit', name: 'Every day', names: ['Train', 'Drink enough water', 'Sleep 8 hours'] }, { kind: 'table', name: 'Workouts', names: ['Exercise', 'Date', 'Sets', 'Reps', 'Weight'] }, { kind: 'calendar', name: 'Calendar', names: [] }]],
  [/\b(?:books?|reading|novels?)\b/i, 'Reading', [{ kind: 'board', name: 'Books', names: ['Want to read', 'Reading', 'Finished'] }, { kind: 'progress', name: 'Books this year', names: [], goal: 12, unit: 'books' }, { kind: 'notes', name: 'Thoughts', names: [] }]],
  [/\b(?:trip|travel|holiday|vacation|tour|umrah|hajj|visit)\b/i, 'Trip', [{ kind: 'tasks', name: 'Before I go', names: ['Check the passport', 'Book the flight', 'Book a place to stay'] }, { kind: 'calendar', name: 'Days', names: [] }, { kind: 'table', name: 'Costs', names: ['What', 'Date', 'Amount', 'Paid'] }, { kind: 'folders', name: 'Papers', names: ['Tickets', 'Hotel', 'Ideas'] }]],
  [/\b(?:wedding|party|event|birthday|seminar|conference|fair)\b/i, 'Event', [{ kind: 'tasks', name: 'To do', names: [] }, { kind: 'table', name: 'Guests', names: ['Name', 'Invited by', 'Number', 'Coming'] }, { kind: 'table', name: 'Budget', names: ['What', 'Amount', 'Paid'] }, { kind: 'calendar', name: 'Calendar', names: [] }]],
  [/\b(?:jobs?|internships?|applications?|scholarships?|universities|career)\b/i, 'Applications', [{ kind: 'board', name: 'Applications', names: ['To apply', 'Applied', 'Interview', 'Answer'] }, { kind: 'tasks', name: 'To do', names: [] }, { kind: 'folders', name: 'Papers', names: ['CV', 'Letters', 'Certificates'] }, { kind: 'calendar', name: 'Calendar', names: [] }]],
  [/\b(?:money|budget|expenses?|savings?|bills?|finance|debts?|loans?)\b/i, 'Budget', [{ kind: 'table', name: 'Costs', names: ['What', 'Date', 'Amount', 'Paid'] }, { kind: 'progress', name: 'Savings', names: [], goal: 1000, unit: '' }, { kind: 'calendar', name: 'Calendar', names: [] }]],
  [/\b(?:clients?|customers?|orders?|sales|freelanc\w+|business|shop)\b/i, 'Clients', [{ kind: 'board', name: 'Work', names: ['New', 'In progress', 'Waiting', 'Finished'] }, { kind: 'table', name: 'Payments', names: ['Client', 'Date', 'Amount', 'Paid'] }, { kind: 'tasks', name: 'To do', names: [] }, { kind: 'calendar', name: 'Calendar', names: [] }]],
  [/\b(?:recipes?|cook(?:ing)?|meals?|food|kitchen)\b/i, 'Kitchen', [{ kind: 'folders', name: 'Recipes', names: ['Breakfast', 'Main dishes', 'Sweets'] }, { kind: 'calendar', name: 'Meal plan', names: [] }, { kind: 'tasks', name: 'To buy', names: [] }]],
  [/\b(?:prayers?|salah|namaz|quran|ramadan|habits?|routine|self ?care)\b/i, 'Every day', [{ kind: 'habit', name: 'Every day', names: [] }, { kind: 'progress', name: 'Progress', names: [], goal: 30, unit: 'days' }, { kind: 'notes', name: 'Notes', names: [] }]]
]
const STAGES = ['To do', 'Doing', 'Done'], COLUMNS = ['Name', 'Date', 'Status']
export const usual = (about: string) => { const u = /\bhabits?\b/i.test(about) ? USUAL.at(-1) : USUAL.find(([r]) => r.test(about)); return u ? { name: u[1], parts: u[2] } : { name: '', parts: [{ kind: 'tasks', name: 'To do', names: [] }, { kind: 'calendar', name: 'Calendar', names: [] }, { kind: 'folders', name: 'Folders', names: ['Important', 'Ideas', 'Archive'] }, { kind: 'notes', name: 'Notes', names: [] }] as PlannedPart[] } }
/** A name from the words: "to track my gym workouts" becomes "Gym workouts". */
export function nameIn(raw: string): string {
  const s = raw.replace(/’/g, "'").replace(/[.!?]+$/, ''), m = s.match(/\b(?:called|named|name it|call it)\s+["“']?([^"”',.;]{2,50}?)["”']?(?=\s+(?:with|where|that|which|and)\b|[,.;]|$)/i)
  if (m && !/\b(?:folders?|columns?|stages?|board|table)\b[^,.]{0,14}$/i.test(s.slice(0, m.index))) return cap(m[1]!.trim())
  const t = s.match(/\b(?:tracks?|tracking|manag(?:e|ing)|organi[sz](?:e|ing)|follow(?:ing)?|plan(?:ning)?|keep(?:ing)? track of)\s+(?:of )?(?:all )?(?:my |our |the )?([\p{L}\p{M} '-]{3,40}?)(?=\s+(?:with|where|that|which|in|into|like|and|inside|by|using|for|page|platform|app|system)\b|[,.;]|$)/iu)?.[1]
    ?? s.match(/\b(?:(?:create|make|build|need|want|set up|design)(?: me)? )?(?:a|an|my) ([\p{L}\p{M} '-]{3,40}?) (?:track(?:er|ing)|page|dashboard|workspace|organi[sz]er|planner|hub|platform|interface|system|space)\b/iu)?.[1]
    ?? s.match(/\b(?:page|tracker|dashboard|workspace|platform|interface|planner|system|space|organi[sz]er|hub) (?:for|about|of) (?:all )?(?:my |our |the )?([\p{L}\p{M} '-]{3,40}?)(?=\s+(?:with|where|that|which|in|into|like|and|inside|by|using)\b|[,.;]|$)/iu)?.[1]
  const n = (t ?? '').replace(/^(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:different )?/i, '').replace(/\b(?:new|own|personal|simple|nice|different|little|small|good|complete|full|page|platform)\b/gi, '').replace(/\s+/g, ' ').trim()
  return n.length > 2 && !/^(?:it|them|this|that|everything|things|stuff|course|study|class|subject|student|habit|daily)$/i.test(n) ? cap(n) : ''
}

/** Puts together what was said, what the AI suggests and what is usual. What was said always wins. */
/** Tables that belong to a word. */
const TABLES: [RegExp, string, string[]][] = [
  [/\bgrades?\b|\bmarks\b/i, 'Grades', ['Course', 'Work', 'Grade', 'Weight']], [/\battendance\b/i, 'Attendance', ['Name', 'Date', 'Present']], [/\bguests?\b/i, 'Guests', ['Name', 'Number', 'Coming']],
  [/\bbudget\b/i, 'Budget', ['What', 'Amount', 'Paid']], [/\bexpenses?\b|\bcosts\b/i, 'Costs', ['What', 'Date', 'Amount', 'Paid']], [/\bpayments?\b/i, 'Payments', ['Client', 'Date', 'Amount', 'Paid']]
]
/** Whether the words alone are enough. Then the page is there at once, and better than what a small AI thinks of. */
export const clear = (wish: string) => !!usual(wish).name && wish.split(/\s+/).length <= 40
export function settle(wish: string, ai: SpacePlan | null, known: string[] = []): SpacePlan {
  const w = wished(wish), u = usual(wish), said = flat(wish), exact = w.kinds.length + +(w.folders > 0 && !w.kinds.includes('folders')) >= 2 && !w.open
  const inWish = (p: PlannedPart) => flat(p.name).split(' ').some((x) => x.length > 3 && ` ${said} `.includes(` ${x}`)) && !/^(?:my|folders?|list)$/i.test(p.name)
  const clean = (l: string[]) => [...new Map(l.map((x) => cap(x.replace(/\s+/g, ' ').trim()).slice(0, 60)).filter(Boolean).map((x) => [flat(x), x])).values()]
  const told = Number(wish.match(/\b\d[\d,.]*\b/)?.[0]?.replace(/,/g, '') ?? 0), ideas = (ai?.parts ?? []).map((p) => ({ ...p, name: !/[|,/]/.test(p.name) ? p.name : p.kind === 'table' ? nameIn(wish) || ai!.name : PARTS[p.kind].name, ...(p.kind === 'progress' && (p.goal !== told || !told) && { goal: 100, unit: '%' }) }))
  // What is usual for this subject comes first. The AI adds what is not there.
  let parts = (u.name && (w.open || w.kinds.length < 2) ? [...u.parts, ...ideas.filter((p) => !u.parts.some((q) => q.kind === p.kind)).slice(0, 1)] : ideas.length ? ideas : w.open || w.kinds.length < 2 ? u.parts : []).map((p) => ({ ...p, names: clean(p.names) }))
  if (exact) parts = parts.filter((p) => w.kinds.includes(p.kind) || inWish(p))
  if (w.folders && !w.kinds.includes('folders')) w.kinds.push('folders')
  const add = (k: PartKind) => {
    const from = u.parts.find((p) => p.kind === k)
    const word = { table: '(?:table|sheet)', board: 'board', tasks: '(?:to-?do )?list' }[k as string], own = word && (wish.match(new RegExp(`\\b(?:a|an|my|the) ([\\p{L}\\p{M}]{3,20}) ${word}\\b`, 'iu'))?.[1] ?? wish.match(new RegExp(`\\b${word} (?:for|of) (?:the |my |all )*([\\p{L}\\p{M}]{3,20})\\b`, 'iu'))?.[1])
    parts.push(from ? { ...from } : { kind: k, name: own && !kindIn(own) && !/^(?:new|big|small|good|nice|simple|to|do)$/i.test(own) ? own : PARTS[k].name, names: [], ...(k === 'progress' && { goal: 10, unit: '' }) })
  }
  for (const k of w.kinds) if (!parts.some((p) => p.kind === k)) add(k)
  const tables = TABLES.filter(([r]) => r.test(wish) && w.kinds.includes('table'))
  for (const [r, name, names] of tables) if (!parts.some((p) => p.kind === 'table' && r.test(`${p.name} ${p.names.join(' ')}`))) {
    parts = parts.filter((p) => !(p.kind === 'progress' && r.test(p.name)) && !(p.kind === 'table' && (/^table$/i.test(p.name) || (u.parts.some((q) => q.name === p.name) && !tables.some(([q]) => q.test(p.name)))) && !w.open))
    parts.push({ kind: 'table', name, names })
  }
  if (told && u.parts.some((p) => p.kind === 'progress')) for (const p of parts) if (p.kind === 'progress' && /\bgoal\b|\btarget\b|\bsave\b/i.test(wish)) p.goal = told
  let nameless = 0
  const f = parts.find((p) => p.kind === 'folders')
  if (f) {
    const each = wish.match(/\b(courses|subjects|classes|modules|clients|projects)\b/i)?.[1]?.toLowerCase(), one = each && { courses: 'Course', subjects: 'Subject', classes: 'Class', modules: 'Module', clients: 'Client', projects: 'Project' }[each], real = f.names.filter((n) => flat(n).split(' ').some((x) => x.length > 2 && ` ${said} `.includes(` ${x} `)) && !/^(?:course|subject|class|module|client|project|folder)s?(?: \w{1,2})?$/i.test(n))
    if (w.names.length) f.names = w.names
    // A folder for each of several courses: only the user, or the courses that are already here, know their names.
    else if (one && w.folders && real.length < w.folders) { const have = each !== 'clients' && each !== 'projects' ? known : []; f.names = have.length === w.folders ? have : (nameless = w.folders, Array.from({ length: w.folders }, (_, i) => `${one} ${i + 1}`)) }
    else {
      const n = w.folders || Math.min(ai ? 6 : 3, f.names.length) || 3, more = [...f.names, ...(u.parts.find((p) => p.kind === 'folders')?.names ?? []), ...['Important', 'Ideas', 'Archive']]
      f.names = clean(more).slice(0, n); while (f.names.length < n) f.names.push(`Folder ${f.names.length + 1}`)
    }
  }
  const h = parts.find((p) => p.kind === 'habit'), daily = h && w.kinds.length === 1 ? namesIn(wish.match(/\b(?:with|for|like|such as|:) (?:my )?([^.;]+)$/i)?.[1] ?? '').filter((n) => !kindIn(n) && n.split(' ').length <= 4) : []
  if (h && daily.length > 1) h.names = daily
  const b = parts.find((p) => p.kind === 'board'), t = parts.find((p) => p.kind === 'table')
  if (b && w.stages.length > 1) b.names = w.stages
  if (t && w.columns.length) t.names = w.columns
  for (const p of parts) {
    if (p.kind === 'board' && p.names.length < 2) p.names = u.parts.find((x) => x.kind === 'board')?.names ?? STAGES
    if (p.kind === 'table') { if (!p.names.length) p.names = u.parts.find((x) => x.kind === 'table')?.names ?? COLUMNS; if (columnType(p.names[0]!) !== 'text') p.names = [cap(p.name.replace(/s$/, '')), ...p.names] }
    if (p.kind === 'progress') p.goal = p.goal && p.goal > 0 ? Math.min(1e6, p.goal) : 10
    if (['calendar', 'notes', 'links', 'progress'].includes(p.kind)) p.names = []
    // First entries are only right when the user named them.
    if (p.kind === 'tasks' && ai) p.names = p.names.filter((n) => flat(n).split(' ').filter((x) => x.length > 3).every((x) => said.includes(x)) && flat(n).split(' ').length > 1)
    p.names = clean(p.names).slice(0, 12); p.name = cap((p.name || PARTS[p.kind].name).trim()).slice(0, 60)
  }
  // Only one calendar and one set of folders. Of the others the same name does not come twice.
  parts = parts.filter((p, i) => !parts.slice(0, i).some((q) => q.kind === p.kind && (['calendar', 'folders', 'habit', 'notes'].includes(p.kind) || flat(q.name) === flat(p.name)))).slice(0, 8)
  if (!parts.length) parts = u.parts
  // What is used all the time stands on top, wide things come after it.
  const rank: PartKind[] = ['folders', 'tasks', 'habit', 'progress', 'board', 'calendar', 'table', 'notes', 'links']
  parts.sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind))
  return { name: (nameIn(wish) || (ai?.name && !/^(?:my )?(?:page|new page|tracker)$/i.test(ai.name) ? ai.name : '') || u.name || 'My page').slice(0, 60), parts, ...(nameless && { nameless }) }
}
export const partWords = (p: { kind: PartKind; name: string; names: string[] }) => {
  const l = p.names, list = l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? ''
  return p.kind === 'folders' ? `${l.length === 1 ? 'a folder' : `${NUMBERS[l.length] ?? l.length} folders`} (${list})` : p.kind === 'calendar' ? 'a calendar' : p.kind === 'notes' ? 'a place for notes' : p.kind === 'links' ? 'a list of links' : p.kind === 'tasks' ? (/deadlines$/i.test(p.name) ? 'your deadlines' : `a to-do list${/^(?:to-?do|to do|tasks)/i.test(p.name) ? '' : ` called ${p.name}`}`) : p.kind === 'board' ? `a board (${l.join(', ')})` : p.kind === 'table' ? (/^table$/i.test(p.name) ? 'a table' : `a table for ${/^\p{Lu}[^\p{Lu}]*$/u.test(p.name) ? p.name.toLowerCase() : p.name}`) : p.kind === 'progress' ? 'a progress bar' : 'daily ticks'
}

const STRONG = '(?:page|tracker|tracking (?:page|platform|system|app|tool|interface|dashboard)|interface|dashboard|workspace|organi[sz]er|platform|hub)', WEAK = '(?:planner|system|space|section|portal|place|app|tool|program)'
const MAKE = "(?:(?:i|we)(?:'d| would)? (?:also )?(?:want|need|like|wish)(?: you)?(?: to)?(?: (?:have|create|make|build|get|design|set up))?|(?:create|make|build|set up|design|generate|prepare)(?: for)?(?: me| us)?)"
const NEW = new RegExp(`^${MAKE} (?:a |an |another |my |my own |our |one |some )+(?:new )?(?:.{0,80}? )?(${STRONG}|${WEAK})\\b(.*)$`, 'i')
/** A new page of one's own: "create a course tracking platform with three folders and a calendar". */
export function newSpace(raw: string): string | null {
  const s = raw.trim().replace(/’/g, "'").replace(/[.!?]+$/, '').replace(/^(?:(?:okay|ok|so|now|well|please|suppose|for example|let's say|imagine|hey)[, ]+|(?:can|could|will|would) you (?:please )?|(?:let's|let us) )+/i, '')
  // Another request in the same breath is done by itself.
  if (/(?:,| and| then) (?:then |also |please )*(?:remind|open|send|play|call|email|message|text|tell|turn|search|write to|add (?:a |an )?(?:task|reminder|note|event|meeting))\b/i.test(s)) return null
  // Something else is made, and the page is only mentioned in it.
  if (/^\w+(?: me)? (?:a |an |the |new )*(?:note|task|reminder|meeting|event|email|routine|automation|rule|project|call|timer|alarm|post|video|script)\b/i.test(s)) return null
  if (/\b(?:web ?page|website|web ?site|landing page|home ?page|facebook|instagram|linkedin|youtube|wikipedia|google|word|pdf|document|this page|that page|page number|pages long|one page|meeting|weather|flight)\b/i.test(s.replace(/\b(?:for|about|of|with|track|manage|organi[sz]e) (?:my |our )(?:\w+ )?(?:website|web ?site|facebook|instagram|linkedin|youtube|word|pdfs?|meetings|flights)\b/gi, '')) && !/\b(?:inside|in) (?:the |this |my )?(?:app|application|asistoo|assistant)\b/i.test(s)) return null
  if (new RegExp(`^${MAKE} .{0,40}\\b(?:place|somewhere|something|spot|system|app|space) (?:(?:where|that|so that|which|in which) (?:i|we) (?:can |could )?|to |for |that (?:lets|helps) me (?:to )?)?(?:keep(?:ing)? (?:an eye on|track of)|track(?:ing)?|manag(?:e|ing)|organi[sz](?:e|ing)) `, 'i').test(s)) return s
  const m = s.match(NEW), w = wished(s), inside = /\b(?:inside|in|within) (?:the |this |my |your )?(?:app|application|asistoo|assistant)\b/i.test(s)
  if (m && (new RegExp(`^${STRONG}$`, 'i').test(m[1]!) || w.kinds.length || inside)) return s
  if (/(?:পেজ|পেইজ|ট্র্যাকার|ড্যাশবোর্ড|প্ল্যাটফর্ম)/.test(s) && /বানা|তৈরি|চাই|লাগবে|দরকার/.test(s) && !/ফেসবুক|ওয়েব/.test(s)) return s
  // Without a word such as "page": more than one part must be named, and folders, a board or a table among them.
  const all = new Set([...w.kinds, ...(w.folders ? ['folders'] : [])])
  if (new RegExp(`^(?:${MAKE}|(?:organi[sz]e|put|sort|track|manage)) `, 'i').test(s) && all.size >= 2 && ['folders', 'board', 'table'].some((k) => all.has(k)) && !/\b(?:open|show|move|delete|downloads?|desktop|files? (?:in|on|from)|email|send|call|tell|remind)\b/i.test(s)) return s
  return null
}
