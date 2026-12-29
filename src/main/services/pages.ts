import { z } from 'zod'
import { named, spokenWhen } from '@shared/assistant'
import { parseCapture } from '@shared/capture'
import { dayLabel, timeLabel, toDay } from '@shared/dates'
import { clear, columnType, kindIn, namesIn, newSpace, PARTS, partWords, settle, wished, type PartKind, type Space, type SpaceDetail, type SpaceItem, type SpacePart, type SpacePlan } from '@shared/spaces'
import type { ExtrasHost } from './extras'
import type { Parts, Plan } from './assistant'

type Args = Record<string, unknown>
const quoted = (s: string) => `"${s.length > 90 ? `${s.slice(0, 88)}…` : s}"`, cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), low = (s: string) => s.toLowerCase()
const listed = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? '')
const PAGE = '(?:page|tracker|platform|dashboard|workspace|planner|organi[sz]er|interface|hub|space)', END = new RegExp(`\\s+${PAGE}$`, 'i')
const bare = (s: string) => s.trim().replace(/^(?:to |in |on )?(?:the |my |our |this )+/i, '').replace(END, '').trim()
const HERE = new RegExp(`^(?:here|it|this|that|there|(?:this|that|the|my) ${PAGE})$`, 'i')
const GROUP = '(?:folder|column|stage|step|list|board|table|section|part|tab)'
const WHERE = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth']

/** Building pages, and working with them, by talking. */
export class Pages {
  constructor(private p: Parts, private h: Pick<ExtrasHost, 'one' | 'now' | 'signal' | 'tell'>) {}
  static TOOLS = ['space']
  /** The assistant has just asked what the folders are called, or what the page is for. */
  private asked: { what: 'names'; space: string; part: string; n: number; at: number } | { what: 'wish'; at: number } | null = null
  private get all() { if (!this.p.spaces) throw new Error('That is not available here'); return this.p.spaces }

  /** A page by its name. Only certain matches. */
  private page(said: string): Space | null {
    const l = this.p.spaces?.list() ?? [], s = bare(said)
    if (HERE.test(said.trim())) return this.p.spaces?.last() ?? null
    const exact = l.filter((x) => low(bare(x.name)) === low(s))
    if (exact.length === 1) return exact[0]!
    const near = s.length > 2 ? named(s, l, (x) => bare(x.name)) : []
    return near.length === 1 ? near[0]! : null
  }
  /** For "open my courses page". */
  find(said: string, sure: boolean): Space | null {
    const l = this.p.spaces?.list() ?? [], x = l.filter((y) => low(y.name) === low(said.trim()) || low(bare(y.name)) === low(bare(said)))
    return x.length === 1 ? x[0]! : sure && !END.test(said) ? null : this.page(said)
  }
  /** A folder, column or part. On the page that was looked at last first, then on the others. */
  private spot(said: string, on?: Space | null): { space: Space; part: SpacePart; group: string } | null {
    const s = said.trim().replace(/^(?:the |my )+/i, ''), name = s.replace(new RegExp(`\\s+${GROUP}$`, 'i'), '').replace(new RegExp(`^${GROUP}\\s+(?=\\S)`, 'i'), (m) => (/^(?:part|step)/i.test(m) ? m : '')).trim(), last = this.p.spaces?.last(), l = on ? [on] : [...(this.p.spaces?.list() ?? [])].sort((a, b) => +(b.id === last?.id) - +(a.id === last?.id))
    if (name.length < 2) return null
    const first = name.match(new RegExp(`^(${WHERE.join('|')})$`, 'i')) ?? s.match(new RegExp(`^(${WHERE.join('|')}) (?:folder|column|stage|step)$`, 'i')), nth = first ? WHERE.indexOf(first[1]!.toLowerCase()) : -1
    for (const x of l) {
      const d = this.all.get(x.id)!, spots = d.parts.flatMap((part) => [...(part.kind === 'table' ? [] : part.groups.map((g) => ({ space: x, part, group: g.id, name: g.name }))), { space: x, part, group: '', name: part.name }])
      if (nth >= 0) { const part = d.parts.find((p) => (/folder/i.test(s) ? p.kind === 'folders' : ['folders', 'board'].includes(p.kind))), g = part?.groups[nth]; if (g) return { space: x, part: part!, group: g.id }; continue }
      const hit = spots.filter((y) => low(y.name) === low(name) || low(y.name) === low(s)), near = hit.length ? hit : named(name, spots.filter((y) => y.name.length > 2), (y) => y.name)
      if (near.length) return near[0]!
      const k = new RegExp(`^(?:to-?do list|tasks?|calendar|notes|links|board|table|progress)$`, 'i').test(s) ? kindIn(s) : null, part = k && d.parts.find((p) => p.kind === k)
      if (part) return { space: x, part, group: '' }
    }
    return null
  }
  private entries(l: Space[]) { return l.flatMap((space) => this.all.get(space.id)!.parts.flatMap((part) => part.items.map((item) => ({ space, part, item })))) }
  /** Something on a page that has no task of its own, for "mark the passport as done". */
  open(said: string): { item: SpaceItem; space: Space } | null {
    const l = this.p.spaces ? this.entries(this.p.spaces.list()).filter((x) => !x.item.taskId && !x.item.doneAt && ['tasks', 'board', 'folders'].includes(x.part.kind)) : [], hit = named(said, l, (x) => x.item.title)
    return hit.length === 1 ? hit[0]! : null
  }

  /** Something else was said, so the question is over. */
  over() { this.asked = null }
  /** What a sentence means for the pages, or null when it is not about them. */
  read(raw: string): { tool: 'space'; args: Args } | null {
    if (!this.p.spaces) return null
    const s = raw.trim().replace(/’/g, "'").replace(/[.!?]+$/, '').replace(/^(?:(?:please|now|okay|ok|so|and|also|then|can you|could you|i want you to|i want to|let's)[, ]+)+/i, ''), cmd = (args: Args) => ({ tool: 'space' as const, args }), ago = this.asked ? this.h.now().getTime() - this.asked.at : 0
    const asked = this.asked && ago < 10 * 60_000 ? this.asked : null
    if (asked?.what === 'wish' && !/^(?:no|nothing|cancel|stop|never ?mind|forget it|later)\b/i.test(s) && s.split(' ').length > 1) return cmd({ do: 'new', wish: newSpace(s) ?? `A page for ${s.replace(/^(?:for|about|to|it'?s for|it should be for) /i, '')}` })
    if (asked?.what === 'names') {
      const names = namesIn(s.replace(/^(?:they(?:'re| are)(?: called)?|call them|name them|the names are|it'?s|yes)[,:]? /i, ''))
      if (names.length === asked.n && names.every((n) => n.split(' ').length <= 5) && !/^(?:open|add|show|what|remind|delete|create|make|play|call (?!them))\b/i.test(s)) return cmd({ do: 'names', page: asked.space, part: asked.part, names })
    }
    // "Put the rent on that page for Friday": the day belongs to the thing.
    const mid = s.match(new RegExp(`^((?:add|put|save|write) .{2,200}?) ((?:on|to|onto|into|in) (?:that|this|the|my) (?:.{1,40} )?${PAGE}) ((?:for |on |by |at )?(?:the |next |this )?(?:today|tomorrow|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day|week|month|\\d|first|second|third|january|february|march|april|may|june|july|august|september|october|november|december).{0,40})$`, 'i'))
    if (mid && this.p.spaces.list().length) return this.read(`${mid[1]} ${mid[3]} ${mid[2]}`)
    // "My courses page also needs a table"
    const lacks = s.match(new RegExp(`^((?:my |the |this |that ).{0,40}?${PAGE}) (?:also |still )?(?:needs|should (?:also )?(?:have|get)|could use) (.{3,200})$`, 'i'))
    if (lacks && this.p.spaces.list().length && this.page(lacks[1]!)) return this.read(`add ${lacks[2]} to ${lacks[1]}`)
    const wish = newSpace(s), on = wish && s.match(/ (?:on|to|in|into) ((?:my |the |this |that )[^,]{2,60}|here)$/i)?.[1]
    // "I would like a board on my courses page" is about the page that is there.
    if (wish && !(on && (END.test(on) || HERE.test(on)) && this.page(on))) return cmd({ do: 'new', wish })
    if (!this.p.spaces.list().length) return null
    let m: RegExpMatchArray | null
    if ((m = s.match(new RegExp(`^(?:which|what|show(?: me)?|list) (?:my |own |all )*(?:pages|trackers|workspaces|dashboards)(?: do i have| have i (?:made|got))?$`, 'i')))) return cmd({ do: 'list' })
    // "Rename the first folder to Physics"
    if ((m = s.match(/^(?:rename|change the name of|call) (.{2,60}?) (?:to|into|as) (.{2,60})$/i) ?? s.match(new RegExp(`^(?:call|name) ((?:the |my )?(?:${WHERE.join('|')}|last)? ?${GROUP}(?: \\d+)?) (.{2,60})$`, 'i')))) {
      const page = END.test(m[1]!) || HERE.test(m[1]!) ? this.page(m[1]!) : null, spot = page ? null : this.spot(m[1]!)
      if (page || spot) return cmd({ do: 'rename', what: m[1], to: cap(m[2]!.trim().replace(/^["“]|["”]$/g, '')) })
    }
    // "Delete the exams folder", "remove the calendar from my courses page"
    if ((m = s.match(new RegExp(`^(?:delete|remove|take (?:off|away)|get rid of) (.{2,60}?)(?: (?:from|on|in|of) (.{2,60}))?$`, 'i')))) {
      const on = m[2] ? this.page(m[2]) : null
      if (!m[2] && new RegExp(`\\b${PAGE}$`, 'i').test(m[1]!) && this.page(m[1]!)) return cmd({ do: 'remove', what: 'page', page: m[1] })
      if ((on || (!m[2] && new RegExp(`\\b${GROUP}$`, 'i').test(m[1]!))) && this.spot(m[1]!, on)) return cmd({ do: 'remove', what: m[1], page: m[2] ?? '' })
      const e = on && named(bare(m[1]!), this.entries([on]), (x) => x.item.title)
      if (e?.length === 1) return cmd({ do: 'drop', item: e[0]!.item.id })
    }
    // "What is in the physics folder?", "how is my courses page going?"
    if ((m = s.match(/^(?:what(?:'s| is| are| do i have)|show me what(?:'s| is)|read(?: me)?|tell me what(?:'s| is)|list)(?: everything| all)? (?:in|on|inside|under)? ?(.{2,60})$/i))) {
      const w = m[1]!, page = END.test(w) || HERE.test(w) ? this.page(w) : null, spot = !page && (new RegExp(`\\b${GROUP}$`, 'i').test(w) || /\b(?:in|on|inside|under)\b/i.test(s)) ? this.spot(w) : null
      if (page || spot) return cmd({ do: 'read', what: w })
    }
    if ((m = s.match(/^how (?:is|are) (?:it going (?:with|on) )?(.{2,60}?)(?: going| doing| looking)?$/i)) && END.test(m[1]!) && this.page(m[1]!)) return cmd({ do: 'read', what: m[1] })
    // "Add 20 pages to my reading progress", "set savings to 400"
    if ((m = s.match(/^(?:add|log|plus) (\d+(?:\.\d+)?)(?: [\p{L}]+)? (?:to|on|for|in) (.{2,60})$/iu) ?? s.match(/^(?:set|put|change|update) (.{2,60}?) (?:to|at|on) (\d+(?:\.\d+)?)(?: [\p{L}]+)?$/iu))) {
      const set = !/^\d/.test(m[1]!), spot = this.spot(set ? m[1]! : m[2]!)
      if (spot?.part.kind === 'progress') return cmd({ do: 'count', part: spot.part.id, n: Number(set ? m[2] : m[1]), set })
    }
    // "Move the essay to Doing"
    if ((m = s.match(/^(?:move|put|drag|shift) (.{2,80}?) (?:to|into|in|under) (.{2,60})$/i))) {
      const to = this.spot(m[2]!)
      if (to?.group) { const e = named(bare(m[1]!), this.entries([to.space]).filter((x) => x.part.id === to.part.id), (x) => x.item.title); if (e.length === 1) return cmd({ do: 'move', item: e[0]!.item.id, group: to.group }) }
    }
    // "I did my prayer today"
    if ((m = s.match(/^(?:i (?:did|have done|finished|completed|just did)|tick(?: off)?|check(?: off)?|mark) (?:my |the )?(.{2,60}?)(?: (?:as )?(?:done|today|for today|off))*$/i))) {
      const e = named(m[1]!, this.entries(this.p.spaces.list()).filter((x) => x.part.kind === 'habit'), (x) => x.item.title)
      if (e.length === 1) return cmd({ do: 'tick', item: e[0]!.item.id })
    }
    if ((m = s.match(/^(?:show|open|go to|take me to|bring up)(?: me)? (.{2,60})$/i)) && END.test(m[1]!) && this.page(m[1]!)) return cmd({ do: 'open', page: this.page(m[1]!)!.id })
    // The to-do list, the shopping list and the folders of the computer were here first. A page has to be named for its own.
    if (/\b(?:to-? ?do|tasks?|shopping|grocery) ?lists?$|\b(?:my|the) (?:tasks|to-? ?dos?|list)$|\blist of things to do$|\b(?:on|in|to|into) (?:the |my )?(?:desktop|documents|downloads|computer|mac|pc|laptop|finder)(?: folder)?$/i.test(s)) return null
    const verb = s.match(/^(?:add|put|save|write|create|make|insert|include|note(?: down)?|give me|(?:can|could|may) i (?:also )?(?:have|get)|i(?:'d| would)? (?:also )?(?:want|need|like)(?: to (?:have|add|put|see))?)(?: also)? /i)?.[0], rest = verb ? s.slice(verb.length) : ''
    // "An essay on Friday to my courses page": the last word that can lead to a place counts first.
    for (const at of verb ? [...rest.matchAll(/,? (?:to|in|into|on|onto|under|inside|at) (?=[^,]{2,60}$)|(?= (?:here|there)$)/gi)].reverse() : []) {
      const what = rest.slice(0, at.index).trim(), to = rest.slice(at.index + at[0].length).trim(), page = this.page(to), certain = page && (END.test(to) || HERE.test(to)), spot = certain ? null : this.spot(to)
      if (what.length < 2) continue
      // A new folder, column or part
      if ((certain || (page && !spot)) && page) {
        const g = what.match(/^(?:a |an |another |one more |the |new )*(folder|column|stage|step)s? (?:called |named |for )?["“']?(.{1,120}?)["”']?$/i)
        if (g) return cmd({ do: 'group', page: page.id, kind: /folder/i.test(g[1]!) ? 'folders' : /column/i.test(g[1]!) ? 'table' : 'board', names: namesIn(g[2]!) })
        if (/^(?:something|anything) for\b/i.test(what) || /^(?:a|an|another|one more|some|my|the|\w+ (?:different )?folders)\b/i.test(what) && (kindIn(what) || /\b(?:tracker|section|part|chart|list|place for)\b/i.test(what))) return cmd({ do: 'part', page: page.id, wish: what })
        return cmd({ do: 'item', page: page.id, text: what })
      }
      if (spot && spot.part.kind !== 'progress') return cmd({ do: 'item', page: spot.space.id, part: spot.part.id, group: spot.group, text: what })
    }
    if ((m = s.match(/^(?:add|create|make)(?: me)? (?:a |an |another )?(?:new )?(folder|column|stage) (?:called |named |for )["“']?(.{1,60}?)["”']?$/i))) {
      const last = this.p.spaces.last(), k = /folder/i.test(m[1]!) ? 'folders' : /column/i.test(m[1]!) ? 'table' : 'board'
      // Without a page it could also be a folder of the computer, so only right after a page was used.
      if (last && this.h.now().getTime() - Date.parse(last.lastAt) < 15 * 60_000 && this.all.get(last.id)!.parts.some((p) => p.kind === k)) return cmd({ do: 'group', page: last.id, kind: k, names: namesIn(m[2]!) })
    }
    return null
  }

  private async design(wish: string): Promise<SpacePlan> {
    const topics = /\b(?:courses|subjects|classes|modules)\b/i.test(wish) ? this.p.learning.home().topics.map((t) => t.name) : []
    return settle(wish, clear(wish) ? null : await this.p.ai.designSpace(wish).catch(() => { this.h.signal().throwIfAborted(); return null }), topics)
  }
  /** Also used by the page where a wish is typed. */
  async build(wish: string): Promise<{ id: string; plan: SpacePlan; nameless: { part: string; n: number } | null }> {
    const plan = await this.design(wish)
    this.h.signal().throwIfAborted()
    const id = this.all.build(plan, wish), part = plan.nameless ? this.all.get(id)!.parts.find((p) => p.kind === 'folders') : null
    return { id, plan, nameless: part ? { part: part.id, n: plan.nameless! } : null }
  }
  private on(raw: Args): SpaceDetail {
    const s = String(raw.page ?? ''), x = this.all.list().find((y) => y.id === s) ?? (s ? this.page(s) : this.all.last())
    if (!x) throw new Error(this.all.list().length ? `Which page do you mean: ${this.all.list().slice(0, 4).map((y) => y.name).join(', ')}?` : 'You have no page of your own yet. Say what you need, for example: "create a course tracker with three folders and a calendar"')
    return this.all.get(x.id)!
  }
  private when(raw: string): { title: string; day: string | null; time: string | null } { const said = raw.replace(/\b(?:for |on |by )?the (first|second|third|\d+(?:st|nd|rd|th)) of (?=(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/gi, (_, n: string) => `on ${{ first: 1, second: 2, third: 3 }[n.toLowerCase()] ?? parseInt(n)} `), t = parseCapture(spokenWhen(said, this.h.now()), this.h.now()); return { title: cap((t.title || raw).trim().replace(/ (?:for|on|by|at)$/i, '').replace(/^(?:an?|the|my) (?=\S)/i, '')), day: t.dueDate ?? null, time: t.dueTime ?? null } }
  private label(x: { day: string | null; time: string | null }) { return x.day ? `, ${dayLabel(x.day, toDay(this.h.now())).replace(/^(?:Today|Tomorrow|Yesterday)/, low)}${x.time ? ` at ${timeLabel(x.time)}` : ''}` : '' }

  async plan(raw: Args): Promise<Plan> {
    const all = this.all, what = z.enum(['new', 'names', 'list', 'rename', 'remove', 'drop', 'read', 'count', 'move', 'tick', 'group', 'part', 'item', 'done', 'open']).catch('list').parse(raw.do)
    switch (what) {
      case 'new': {
        const wish = z.coerce.string().trim().max(3000).parse(raw.wish ?? raw.text ?? ''), w = wished(wish)
        // "Create a new page" says nothing about what it is for.
        if (!w.kinds.length && !w.folders && !/\b(?:for|track\w*|manag\w+|organi[sz]\w*|called|named|about|with|plan\w*)\b/i.test(wish) && !settle(wish, null).name.replace(/^My page$/, '')) { this.asked = { what: 'wish', at: this.h.now().getTime() }; throw new Error('Gladly. What is the page for, and what should be on it? For example: "my courses, with a folder for each one, a calendar and my grades".') }
        return { args: { do: 'new', wish }, ask: `Build a page: ${quoted(wish)}`, said: 'Built your page', run: async () => {
          const r = await this.build(wish), d = all.get(r.id)!, f = d.parts.find((p) => p.kind === 'folders'), t = d.parts.find((p) => p.kind === 'tasks')
          if (r.nameless) this.asked = { what: 'names', space: r.id, part: r.nameless.part, n: r.nameless.n, at: this.h.now().getTime() }
          const noun = f?.groups[0]?.name.match(/^(Course|Subject|Class|Module|Client|Project) 1$/)?.[1]?.toLowerCase(), next = r.nameless ? `What are the ${r.nameless.n} ${noun ? (noun === 'class' ? 'classes' : `${noun}s`) : 'folders'} called?` : t ? t.name === 'Deadlines' ? 'You can say, for example, "add an essay for Friday to the deadlines".' : `Say what you want to add, for example "add something for Friday to this page".` : f ? `You can say, for example, "add chapter one to the ${f.groups[0]!.name} folder".` : 'Tell me when something should be different.'
          return { go: { space: r.id }, undo: { do: 'deleteSpace', args: [r.id] }, say: `Your page "${d.name}" is ready, with ${listed(r.plan.parts.map(partWords))}. ${next}` }
        } }
      }
      case 'names': {
        const d = this.on(raw), part = d.parts.find((p) => p.id === raw.part), names = z.array(z.string()).parse(raw.names).map((n) => cap(n).slice(0, 60)), old = part?.groups.slice(0, names.length)
        if (!part || !old?.length) throw new Error('Those folders no longer exist')
        return { ask: `Name the folders ${listed(names)}`, said: `Lovely, the folders are now called ${listed(names)}`, run: async () => { old.forEach((g, i) => all.saveGroup({ partId: part.id, id: g.id, name: names[i]! })); return { go: { space: d.id }, undo: { do: 'groupNames', args: [part.id, old.map((g) => [g.id, g.name])] } } } }
      }
      case 'list': return this.h.tell(() => { const l = all.list(); return l.length ? `You have ${l.length === 1 ? 'one page' : `${l.length} pages`} of your own: ${listed(l.map((x) => x.name))}.` : 'You have no page of your own yet. Tell me what you want to keep track of, and I will build one.' })
      case 'open': { const d = this.on(raw); return { args: { do: 'open', page: d.id }, ask: `Open ${d.name}`, said: `Opened ${d.name}`, run: async () => ({ go: { space: d.id } }) } }
      case 'rename': {
        const w = String(raw.what ?? ''), to = z.string().trim().min(1, 'What should it be called?').max(60).parse(raw.to), page = END.test(w) || HERE.test(w) || !w ? this.page(w || 'this') : null, spot = page ? null : this.spot(w)
        if (page) return { ask: `Rename the page "${page.name}" to "${to}"`, said: `The page is now called "${to}"`, run: async () => { all.save({ id: page.id, name: to }); return { go: { space: page.id }, undo: { do: 'spaceName', args: [page.id, page.name] } } } }
        if (!spot) throw new Error(`I could not find ${quoted(w)} on your pages.`)
        const old = spot.part.groups.find((g) => g.id === spot.group)?.name ?? spot.part.name
        return { ask: `Rename "${old}" to "${to}"`, said: `"${old}" is now called "${to}"`, run: async () => { if (spot.group) all.saveGroup({ partId: spot.part.id, id: spot.group, name: to }); else all.savePart({ id: spot.part.id, name: to }); return { go: { space: spot.space.id }, undo: spot.group ? { do: 'groupNames', args: [spot.part.id, [[spot.group, old]]] } : { do: 'partName', args: [spot.part.id, old] } } } }
      }
      case 'remove': {
        if (raw.what === 'page') { const d = this.on(raw), n = d.parts.reduce((s, p) => s + p.items.length, 0); return { args: { do: 'remove', what: 'page', page: d.id }, ask_first: true, ask: `Delete the page "${d.name}"${n ? ` with the ${n} ${n === 1 ? 'thing' : 'things'} on it` : ''}`, said: `Deleted the page "${d.name}"`, run: async () => { all.remove(d.id); return { undo: { do: 'restoreSpace', args: [d.id] } } } } }
        const spot = this.spot(String(raw.what), raw.page ? this.page(String(raw.page)) : null)
        if (!spot) throw new Error(`I could not find ${quoted(String(raw.what))} on your pages.`)
        const g = spot.part.groups.find((x) => x.id === spot.group), n = g ? spot.part.items.filter((x) => x.groupId === g.id).length : spot.part.items.length, name = g ? `the ${spot.part.kind === 'folders' ? 'folder' : 'step'} "${g.name}"` : `"${spot.part.name}"`
        return { args: { ...raw, page: raw.page || spot.space.name }, ask_first: n > 0, ask: `Remove ${name} from ${spot.space.name}${n ? ` with the ${n} ${n === 1 ? 'thing' : 'things'} in it` : ''}`, said: `Removed ${name} from ${spot.space.name}`, run: async () => { if (g) all.saveGroup({ partId: spot.part.id, id: g.id, gone: true }); else all.removePart(spot.part.id); return { go: { space: spot.space.id }, undo: g ? { do: 'groupBack', args: [spot.part.id, g.id] } : { do: 'restorePart', args: [spot.part.id] } } } }
      }
      case 'drop': case 'move': case 'tick': case 'done': {
        const e = this.entries(all.list()).find((x) => x.item.id === raw.item)
        if (!e) throw new Error('That no longer exists')
        const { item, part, space } = e, t = quoted(item.title)
        if (what === 'drop') return { ask: `Remove ${t} from ${space.name}`, said: `Removed ${t} from ${space.name}`, run: async () => { all.removeItem(item.id); return { undo: { do: 'restoreItem', args: [item.id] } } } }
        if (what === 'done') return { ask: `Mark ${t} as done`, said: `Marked ${t} as done`, run: async () => { all.saveItem({ id: item.id, done: true }); return { undo: { do: 'spaceItem', args: [{ id: item.id, done: false }] } } } }
        if (what === 'tick') { const today = toDay(this.h.now()); return { ask: `Tick ${t} for today`, said: `Ticked ${t} for today`, run: async () => { all.tick(item.id, today, true); return { undo: { do: 'untick', args: [item.id, today] } } } } }
        const g = part.groups.find((x) => x.id === raw.group)
        if (!g) throw new Error('That step no longer exists')
        return { ask: `Move ${t} to "${g.name}"`, said: `Moved ${t} to "${g.name}"`, run: async () => { all.saveItem({ id: item.id, groupId: g.id }); return { go: { space: space.id }, undo: { do: 'spaceItem', args: [{ id: item.id, groupId: item.groupId, done: !!item.doneAt }] } } } }
      }
      case 'count': {
        const s = all.list().map((x) => ({ x, part: all.get(x.id)!.parts.find((p) => p.id === raw.part) })).find((x) => x.part), n = z.coerce.number().min(0).max(1e9).parse(raw.n)
        if (!s?.part) throw new Error('That no longer exists')
        const { part } = s, now = Math.round((raw.set ? n : part.have + n) * 100) / 100, unit = part.unit ? ` ${part.unit}` : ''
        return { ask: `Set "${part.name}" to ${now}${unit}`, said: `"${part.name}" is now at ${now} of ${part.goal}${unit}${now >= part.goal ? '. You reached your goal' : ''}`, run: async () => { all.savePart({ id: part.id, have: now }); return { undo: { do: 'partHaveNow', args: [part.id, part.have] } } } }
      }
      case 'group': {
        const d = this.on(raw), k = z.enum(['folders', 'board', 'table']).catch('folders').parse(raw.kind), names = z.array(z.string()).min(1, 'What should it be called?').parse(raw.names).map((n) => cap(n).slice(0, 60)), part = d.parts.find((p) => p.kind === k), word = k === 'folders' ? 'folder' : k === 'table' ? 'column' : 'step'
        const label = `the ${word}${names.length > 1 ? 's' : ''} ${listed(names.map(quoted))}`
        return { args: { do: 'group', page: d.id, kind: k, names }, ask: `Add ${label} to ${d.name}`, said: `Added ${label} to ${d.name}`, run: async () => {
          if (!part) { const pid = all.addPart(d.id, { kind: k, name: PARTS[k].name, names }); return { go: { space: d.id }, undo: { do: 'deletePart', args: [pid] } } }
          const ids = names.map((n) => all.saveGroup({ partId: part.id, name: n, ...(k === 'table' && { type: columnType(n) }) })); return { go: { space: d.id }, undo: { do: 'groupsGone', args: [part.id, ids] } }
        } }
      }
      case 'part': {
        const d = this.on(raw), wish = z.coerce.string().trim().min(2, 'What should I add?').max(500).parse(raw.wish ?? raw.text), w = wished(wish), k = w.kinds[0] ?? (/\blist\b/i.test(wish) ? 'tasks' : null)
        const only = (kind: PartKind): SpacePlan['parts'][number] => settle(wish, { name: '', parts: [] }).parts.find((p) => p.kind === kind) ?? { kind, name: PARTS[kind].name, names: [] }
        return { args: { do: 'part', page: d.id, wish }, ask: `Add ${wish} to ${d.name}`, said: `Added it to ${d.name}`, run: async () => {
          // Plain parts need no thinking. For "something for my attendance" the AI chooses.
          const sure = k && (['calendar', 'notes', 'links'].includes(k) || w.names.length || w.columns.length || w.stages.length), got = sure ? null : await this.p.ai.designSpace(`One single part for the page "${d.name}": ${wish}`).catch(() => { this.h.signal().throwIfAborted(); return null }), found = got?.parts.find((p) => !k || p.kind === k) ?? null
          const base = found ?? only(k ?? 'folders'), of = wish.match(/\b(?:for|of) (?:my |the |all )?([\p{L}\p{M} '-]{3,40})$/iu)?.[1] ?? wish.match(new RegExp(`^(?:a |an |my |another )?([\\p{L}\\p{M} -]{3,30}?) (?:table|board|list|tracker|to-?do list)$`, 'iu'))?.[1]
          const p = { ...base, name: cap(of && !w.names.length ? of : base.name), names: w.names.length && base.kind === 'folders' ? w.names : base.kind === 'tasks' ? [] : base.names }
          if (['folders', 'board', 'table'].includes(p.kind) && !p.names.length) p.names = only(p.kind).names.length ? only(p.kind).names : ['New']
          const same = ['calendar', 'folders'].includes(p.kind) ? d.parts.find((x) => x.kind === p.kind) : null
          if (same && p.kind === 'calendar') return { go: { space: d.id }, say: `${d.name} already has a calendar` }
          const pid = all.addPart(d.id, p)
          return { go: { space: d.id }, undo: { do: 'deletePart', args: [pid] }, say: `Added ${partWords(p)} to ${d.name}` }
        } }
      }
      case 'item': {
        const d = this.on(raw), body = z.coerce.string().trim().min(1, 'What should I add?').max(500).parse(raw.text), said = raw.part ? d.parts.find((p) => p.id === raw.part) : raw.group ? this.spot(String(raw.group), d)?.part : null, link = body.match(/\bhttps?:\/\/\S+|\b(?:[a-z\d-]+\.)+(?:com|org|net|edu|io|my|bd|uk|co)(?:\/\S*)?\b/i)?.[0], w = this.when(body)
        const part = said ?? (link ? d.parts.find((p) => p.kind === 'links') : null) ?? d.parts.find((p) => p.kind === 'tasks') ?? (w.day ? d.parts.find((p) => p.kind === 'calendar') : null) ?? d.parts.find((p) => ['folders', 'board', 'table', 'habit', 'calendar'].includes(p.kind))
        if (!part || ['progress'].includes(part.kind)) throw new Error(`There is nothing on ${d.name} where I can put that. Say "add a to-do list to ${d.name}" first.`)
        if (part.kind === 'notes') { const text = cap(body); return { args: raw, ask: `Write ${quoted(text)} into "${part.name}"`, said: `Wrote ${quoted(text)} into "${part.name}" on ${d.name}`, run: async () => { all.savePart({ id: part.id, text: part.text ? `${part.text.trimEnd()}\n${text}` : text }); return { undo: { do: 'partText', args: [part.id, part.text] } } } } }
        const g = part.groups.find((x) => x.id === raw.group) ?? null
        // A day must never get lost. When nothing on the page can hold one, the page gets a to-do list.
        if (w.day && !said && (part.kind === 'habit' || (part.kind === 'table' && !part.groups.some((x) => x.type === 'date')))) return { args: raw, ask: `Add ${quoted(w.title)}${this.label(w)} to ${d.name}, with a to-do list for it`, said: `Added a to-do list to ${d.name} with ${quoted(w.title)}${this.label(w)}`, run: async () => {
          const pid = all.savePart({ spaceId: d.id, kind: 'tasks' }), iid = all.saveItem({ partId: pid, title: w.title, day: w.day, time: w.time })
          return { ref: { kind: 'space', id: iid, title: w.title }, go: { space: d.id }, undo: { do: 'deletePart', args: [pid] } }
        } }
        if (part.kind === 'calendar' && !w.day) throw new Error(`When is "${cap(body)}"? Say, for example: add ${low(body)} on Friday at 3pm to the calendar of ${d.name}.`)
        // "85 for maths" goes into the columns of a table by kind.
        const cells: Record<string, string> = {}, number = part.kind === 'table' ? body.match(/\b\d+(?:[.,]\d+)?\b(?!\s*(?:am|pm|:|st|nd|rd|th|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/i)?.[0] : undefined
        let title = link && (part.kind === 'links' || body === link) ? cap(body.replace(link, '').replace(/^(?:the )?(?:link|website)(?: to| of)?/i, '').replace(/[:,\s]+$/, '').trim() || link.replace(/^(?:https?:\/\/)?(?:www\.)?/, '').split('/')[0]!) : w.title
        if (part.kind === 'table') { const nc = part.groups.find((x) => x.type === 'number'), dc = part.groups.find((x) => x.type === 'date'); if (number && nc) { cells[nc.id] = number.replace(',', '.'); title = cap(title.replace(number, '').replace(/\s+/g, ' ').replace(/^\s*(?:for|in|on|percent|%)\s+|\s+(?:for|with|of|is|percent|%)\s*$/gi, '').trim()) } if (w.day && dc) cells[dc.id] = w.day; cells[part.groups[0]!.id] = title }
        const place = g ? `"${g.name}"` : `"${part.name}"`, day = part.kind === 'table' || part.kind === 'habit' ? { day: null, time: null } : w
        return { args: { ...raw, page: d.id, part: part.id, group: g?.id ?? '', text: body }, ask: `Add ${quoted(title)}${this.label(day)} to ${place} on ${d.name}`, said: `Added ${quoted(title)}${this.label(day)} to ${place} on ${d.name}`, run: async () => {
          const iid = all.saveItem({ partId: part.id, groupId: g?.id ?? '', title, day: day.day, time: day.time, ...(link && { url: /^http/i.test(link) ? link : `https://${link}` }), ...(part.kind === 'table' && { values: cells }) })
          return { ref: { kind: 'space', id: iid, title }, go: { space: d.id }, undo: { do: 'deleteItem', args: [iid] } }
        } }
      }
      default: {
        const w = String(raw.what ?? ''), page = END.test(w) || HERE.test(w) || !w ? this.page(w || 'this') : null, spot = page ? null : this.spot(w)
        if (!page && !spot) throw new Error(`I could not find ${quoted(w)} on your pages.`)
        return this.h.tell(() => (page ? this.about(all.get(page.id)!) : this.inside(spot!)))
      }
    }
  }
  private say(x: SpaceItem) { return `${x.title}${x.doneAt ? ' (done)' : this.label(x)}` }
  private inside({ part, group, space }: { part: SpacePart; group: string; space: Space }): string {
    const g = part.groups.find((x) => x.id === group), l = part.items.filter((x) => !g || x.groupId === g.id), open = l.filter((x) => !x.doneAt), name = g?.name ?? part.name
    if (part.kind === 'progress') return `${part.name}: ${part.have} of ${part.goal}${part.unit ? ` ${part.unit}` : ''}.`
    if (part.kind === 'notes') return part.text.trim() ? `${part.name}: ${part.text.trim().slice(0, 600)}` : `Nothing is written in "${part.name}" yet.`
    if (part.kind === 'calendar') return this.coming(this.all.get(space.id)!) || `Nothing on ${space.name} has a date yet.`
    if (!l.length) return `"${name}" is still empty.`
    return `"${name}" has ${l.length === 1 ? 'one entry' : `${l.length} entries`}${open.length < l.length ? `, ${l.length - open.length} done` : ''}: ${listed((open.length ? open : l).slice(0, 8).map((x) => this.say(x)))}${open.length > 8 ? ` and ${open.length - 8} more` : ''}.`
  }
  private coming(d: SpaceDetail) {
    const l = d.parts.flatMap((p) => p.items).filter((x) => x.day && !x.doneAt).sort((a, b) => `${a.day} ${a.time ?? '24'}`.localeCompare(`${b.day} ${b.time ?? '24'}`)), today = toDay(this.h.now()), late = l.filter((x) => x.day! < today)
    return l.length ? `${late.length ? `${late.length === 1 ? 'One thing is' : `${late.length} things are`} late. ` : ''}Next: ${listed(l.slice(0, 4).map((x) => this.say(x)))}.` : ''
  }
  private about(d: SpaceDetail): string {
    const progress = d.parts.filter((p) => p.kind === 'progress' && p.have > 0).map((p) => `${p.name} is at ${p.have} of ${p.goal}${p.unit ? ` ${p.unit}` : ''}`), all = d.parts.flatMap((p) => (['habit', 'table'].includes(p.kind) ? [] : p.items)), done = all.filter((x) => x.doneAt).length
    const rows = d.parts.filter((p) => p.kind === 'table' && p.items.length).map((p) => `${p.name} has ${p.items.length === 1 ? 'one row' : `${p.items.length} rows`}`)
    const l = [all.length ? `${d.name} has ${all.length === 1 ? 'one entry' : `${all.length} entries`}${done ? `, ${done} done` : ''}.` : '', rows.length ? `${rows.join('. ')}.` : '', this.coming(d), progress.length ? `${progress.join('. ')}.` : ''].filter(Boolean)
    return l.length ? l.join(' ') : `${d.name} is still empty. It has ${listed(d.parts.map((p) => partWords({ kind: p.kind, name: p.name, names: p.groups.map((g) => g.name) })))}.`
  }
}
