/** Requests about files. The words are taken apart here, and what they mean is checked where the files are. */
export interface Attachment { id: string; name: string; missing: boolean }
export type AttachTo = 'task' | 'event' | 'note' | 'card' | 'person' | 'topic' | 'work' | 'space'
export const KINDS: Record<string, string[]> = {
  pdf: ['pdf'], image: ['png', 'jpg', 'jpeg', 'heic', 'gif', 'webp', 'tiff', 'bmp', 'svg'], video: ['mp4', 'mov', 'mkv', 'avi', 'm4v', 'webm'], audio: ['mp3', 'm4a', 'wav', 'aac', 'flac', 'aiff'],
  document: ['doc', 'docx', 'pages', 'txt', 'rtf', 'md', 'odt', 'pdf'], sheet: ['xls', 'xlsx', 'csv', 'numbers', 'tsv', 'ods'], slides: ['ppt', 'pptx', 'key', 'odp'], archive: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz'], installer: ['dmg', 'pkg', 'iso']
}
const KIND: [RegExp, string][] = [[/^pdfs?$/, 'pdf'], [/^(?:photo|picture|image|pic|screenshot)s?$/, 'image'], [/^(?:video|movie|clip|recording)s?$/, 'video'], [/^(?:song|audio|voice note)s?$/, 'audio'], [/^(?:word )?(?:document|doc|letter)s?$/, 'document'], [/^(?:excel |spread ?)?sheets?$|^excels?$/, 'sheet'], [/^(?:presentation|slide|powerpoint|deck)s?$/, 'slides'], [/^(?:zip|archive)s?$/, 'archive'], [/^installers?$/, 'installer']]
export const kindFor = (w: string) => KIND.find(([r]) => r.test(w.toLowerCase().replace(/ files?$/, '').trim()))?.[1] ?? ''
export interface Query { name: string; kind: string; days: number; folder: string; inside: boolean }
export type FileWish = { do: 'find' } & Query | { do: 'reveal' | 'bin'; file: string } | { do: 'move' | 'copy'; file: string; to: string } | { do: 'rename'; file: string; to: string } | { do: 'folder'; name: string; to: string }
  | { do: 'tidy' | 'clean'; folder: string } | { do: 'big'; folder: string } | { do: 'empty' } | { do: 'rewrite'; file: string; wish: string }
  | { do: 'attach'; file: string; to: string; kind: AttachTo | '' } | { do: 'detach'; file: string; from: string } | { do: 'attached'; to: string; open: boolean }

const FOLDER = '(downloads?|documents?|desktop|pictures|movies|music|home)'
export const folderName = (s: string) => { const w = s.toLowerCase().replace(/^(?:the|my) /, '').replace(/ folder$/, ''); return w === 'download' || w === 'document' ? `${w}s` : w }
const SPAN: [RegExp, number][] = [[/ (?:from |of )?today$/, 1], [/ (?:from |of )?yesterday$/, 2], [/ (?:from |of )?(?:this|the last|last|the past) week$/, 7], [/ (?:from |of )?(?:this|the last|last|the past) month$/, 31], [/ (?:from |of )?(?:this|the last|last|the past) year$/, 366]]
const NOUN = '(?:files?|folders?|documents?|docs?|pdfs?|photos?|pictures?|images?|screenshots?|videos?|spreadsheets?|presentations?|letters?|downloads?)'
const ITS = '(?:it|this|that|this file|that file|the file|the selected files?|the selection|these|these files|them|this (?:pdf|document|photo|folder)|that (?:pdf|document|photo|folder)|(?:the |my )?(?:last|latest|newest) (?:download(?:ed file)?|file|screenshot))'
/** What people call their papers. */
const PAPER = new RegExp(`\\b(?:${NOUN.slice(3, -1)}|essay|invoice|receipt|report|cv|resume|certificate|transcript|contract|brochure|proposal|thesis|assignment|form|scan)\\b`, 'i')
const EXT = /\.[a-z][a-z\d]{1,4}$/i
const strip = (s: string) => s.trim().replace(/^["“]|["”]$/g, '').replace(new RegExp(`^(?:the |my |a )?(?:${NOUN} )?(?:called |named )`, 'i'), '').replace(new RegExp(`^(?:the |my )?(?:file|folder) `, 'i'), '').replace(/ (?:file|folder)$/i, '').replace(/^(?:the|my) /i, '').trim()
const isIt = (s: string) => new RegExp(`^${ITS}$`, 'i').test(s.trim())
/** Whether the words are clearly about a file, and not a task, a person or a stage. */
const OTHER = /\b(?:notes?|tasks?|reminders?|meetings?|events?|pipelines?|stages?|labels?|list|timers?|e-?mails?|routines?|rules?|areas?)\b/i
const isFile = (s: string) => new RegExp(`^(?:the |my )?(?:file|folder) `, 'i').test(s) || !OTHER.test(s) && (isIt(s) || EXT.test(s.trim()) || new RegExp(`\\b${NOUN}\\b`, 'i').test(s))
const file = (s: string) => (isIt(s) ? s.trim().toLowerCase() : strip(s))
const TARGET: [RegExp, AttachTo][] = [[/\b(?:task|to-?do|reminder)\b/i, 'task'], [/\b(?:meeting|event|appointment|calendar|interview|call)\b/i, 'event'], [/\bnotes?\b/i, 'note'], [/\b(?:assignment|home ?work|course ?work|exam)\b/i, 'work'], [/\b(?:course|subject|module)\b/i, 'topic'], [/\b(?:contact|person|student|client|partner|profile|card)\b/i, 'person']]
const target = (s: string): { to: string; kind: AttachTo | '' } => {
  const kind = TARGET.find(([r]) => r.test(s))?.[1] ?? ''
  return { kind, to: s.trim().replace(/^(?:the|my|our) /i, '').replace(/^(?:task|to-?do|reminder|meeting|event|appointment|note|contact|person|student|client|partner)s? (?:called |named |about |with |to |for )?/i, '').replace(/ (?:task|to-?do|reminder|note|event|contact|profile|card)$/i, '').trim() }
}

export function fileWish(raw: string): FileWish | null {
  const s = raw.trim().replace(/[.!?]+$/, ''), low = s.toLowerCase().replace(/’/g, "'")
  let m: RegExpMatchArray | null
  // Said in a roundabout way
  if ((m = s.match(/^(?:i want |i(?:'d| would) like |let )?(?:the |my )?(.+?) (?:to belong|belongs|should belong|to be attached|should be attached|goes|should go|to go) (?:to|with) (?:the |my )?((?:task|meeting|event|note|contact)\b.+)$/i)) && PAPER.test(m[1]!)) return { do: 'attach', file: file(m[1]!), ...target(m[2]!) }
  if ((m = s.match(new RegExp(`^(?:i want |i(?:'d| would) like )?(?:the |my )?(.+?) (?:should go|should be|belongs|to go|to be) (?:in|into|to|on) (?:my |the )?(${FOLDER}(?: folder)?|.+ folder)$`, 'i'))) && PAPER.test(m[1]!)) return { do: 'move', file: file(m[1]!), to: folderName(m[2]!) }
  if ((m = low.match(/^(?:look for|find|search for|where(?:'s| is)|show me)(?: me)? (?:that|the|my) (.+?) (?:that )?i (?:wrote|made|saved|downloaded|typed|scanned)(?: (?:about|on|for|with|called) (.+))?$/)) && PAPER.test(m[1]!)) { const kind = kindFor(m[1]!), noun = m[1]!.replace(new RegExp(`\\b${NOUN}\\b`, 'i'), '').trim(); return { do: 'find', name: (m[2] ?? noun).replace(/s$/, ''), kind, days: 0, folder: '', inside: true } }
  if (/\b(?:throw away|delete|get rid of|remove)\b.*\b(?:room|space)\b/.test(low) && /computer|mac|laptop|disk|files?|anything|what/.test(low)) return { do: 'clean', folder: '' }
  // Attaching comes first: "attach the letter to the task" is not a move.
  if ((m = s.match(/^(?:attach|link|add|put|pin|save) (.+?) (?:to|with|on|onto) (.+)$/i)) && (/^(?:attach|pin)/i.test(s) || (isFile(m[1]!) && TARGET.some(([r]) => r.test(m![2]!)) && !/^(?:the |my )?(?:desktop|documents|downloads|pictures)/i.test(m[2]!)))) return { do: 'attach', file: file(m[1]!), ...target(m[2]!) }
  if ((m = s.match(/^(?:detach|unlink|remove|take) (?:the )?(?:attachment|attached file|file)? ?(.+?) (?:from|off) (.+)$/i)) && (/^(?:detach|unlink)|attach/i.test(s))) return { do: 'detach', file: file(m[1]!), from: target(m[2]!).to }
  if ((m = s.match(/^(?:what(?:'s| is)|which files? (?:is|are)|(?:show|list|open)(?: me)?(?: the)? (?:files?|attachments?|documents?)?) ?(?:attached (?:to|with)|of) (.+)$/i)) && /attach/i.test(s)) return { do: 'attached', to: target(m[1]!).to, open: /^open/i.test(s) }
  // Order and space
  if ((m = low.match(new RegExp(`^(?:tidy(?: up)?|organi[sz]e|sort(?: out)?|arrange|put in order) (?:the files (?:in|on) )?(?:my |the )?${FOLDER}(?: folder)?$`)))) return { do: 'tidy', folder: folderName(m[1]!) }
  if ((m = low.match(new RegExp(`^(?:clean(?: ?up)?|clear(?: ?up| out)?|declutter) (?:my |the )?(?:(computer|mac|laptop|pc|disk|storage|files)|${FOLDER})(?: folder)?(?: up)?$`)))) return { do: 'clean', folder: m[2] ? folderName(m[2]) : '' }
  if (/^(?:free up|make|get)(?: me)?(?: some| more)? (?:disk |storage )?space(?: on (?:my|the|this) (?:computer|mac|disk|laptop))?$|^(?:find|delete|remove|clean(?: up)?) (?:the |my |all )*(?:duplicates?|duplicate files|old files|junk|junk files)$/.test(low)) return { do: 'clean', folder: '' }
  if ((m = low.match(new RegExp(`^(?:what(?:'s| is) (?:taking|using|eating)(?: up)?(?: all)?(?: the| my)? (?:disk |storage )?space|(?:show|find|list|what are)(?: me)? (?:the |my )?(?:biggest|largest|big|large) files)(?: (?:in|on) (?:my |the )?(?:${FOLDER}|computer|mac)(?: folder)?)?$`)))) return { do: 'big', folder: m[1] ? folderName(m[1]) : '' }
  if (/^empty (?:the |my )?(?:trash|bin|recycle bin)$/.test(low)) return { do: 'empty' }
  if ((m = s.match(/^(?:make|create|add) (?:me )?(?:a |an )?(?:new )?folder (?:called |named )?(.+?)(?: (?:in|on|inside) (?:my |the )?(.+?)(?: folder)?)?$/i))) return { do: 'folder', name: m[1]!.replace(/^["“]|["”]$/g, ''), to: m[2] ? folderName(m[2]) : 'desktop' }
  // Rewriting a file. Without a file it is about the selected text, which is asked elsewhere.
  if ((m = s.match(/^(rewrite|improve|shorten|correct|proofread|fix|translate|simplify|polish)(?: me)? (?:the text (?:in|of) )?(.+?)(?: (to|into|in|as|so that|and make|more|to be|to sound) (.+))?$/i)) && (EXT.test(m[2]!) || /\b(?:file|document|doc|letter)\b/i.test(m[2]!)) && !/^(?:my |the )?(?:e-?mail|reply|draft)/i.test(m[2]!)) return { do: 'rewrite', file: file(m[2]!), wish: `${m[1]}${m[4] ? ` ${m[3]} ${m[4]}` : ''}`.toLowerCase().startsWith('fix') ? 'correct the mistakes' : `${m[1]!.toLowerCase()}${m[4] ? ` ${m[3]} ${m[4]}` : ''}` }
  // Moving, renaming and deleting
  if ((m = s.match(/^(?:i (?:need|want) you to )?(?:give|change) (?:the name of )?(.+?) (?:the (?:new )?name|to) (.+)$/i)) && /\bname\b/i.test(s) && isFile(m[1]!)) return { do: 'rename', file: file(m[1]!), to: m[2]! }
  if ((m = s.match(/^rename (.+?) (?:to|as|into) (.+)$/i)) && isFile(m[1]!)) return { do: 'rename', file: file(m[1]!), to: m[2]!.replace(/^["“]|["”]$/g, '') }
  if ((m = s.match(/^(?:move|put|send|throw) (.+?) (?:to|in|into) (?:the |my )?(?:trash|bin|recycle bin)$/i))) return { do: 'bin', file: file(m[1]!) }
  if ((m = s.match(/^(move|copy|put|save) (.+?) (?:to|in|into|on|onto) (?:my |the )?(.+?)$/i)) && (isFile(m[2]!) && (new RegExp(`^${FOLDER}$`, 'i').test(m[3]!.replace(/ folder$/i, '')) || / folder$/i.test(m[3]!)) || (/ folder$/i.test(m[3]!) && !/\b(?:note|task|e-?mail)\b/i.test(m[2]!)))) return { do: /^copy/i.test(m[1]!) ? 'copy' : 'move', file: file(m[2]!), to: folderName(m[3]!) }
  if ((m = s.match(/^(?:delete|remove|trash|get rid of) (.+)$/i)) && isFile(m[1]!) && !isIt(m[1]!.replace(/^(?:it|that|this)$/i, 'x')) && !/^(?:it|that|this|them|these)$/i.test(m[1]!)) return { do: 'bin', file: file(m[1]!) }
  if ((m = s.match(/^delete ((?:this|that|the selected|the last|the newest|the latest|the) (?:file|files|pdf|document|photo|screenshot|download))$/i))) return { do: 'bin', file: file(m[1]!) }
  if ((m = s.match(/^(?:show|reveal|open|find)(?: me)? (.+?) in (?:the )?(?:finder|its folder|the folder|explorer)$/i))) return { do: 'reveal', file: file(m[1]!) }
  // Finding, with everything people add to it
  if ((m = low.match(/^(?:find|search(?: for)?|look for|show|list|where(?:'s| is| are| did i (?:save|put)))(?: me)?(?: all)?(?: (?:my|the|of my|of the|a|any|some))* (.+)$/))) {
    let rest = m[1]!, days = 0, folder = ''
    const onDisk = / (?:on|in) (?:my |this |the )?(?:computer|mac|laptop|pc|disk)$/.test(rest)
    rest = rest.replace(/ (?:on|in) (?:my |this |the )?(?:computer|mac|laptop|pc|disk)$/, '')
    for (let i = 0; i < 2; i++) {
      const f = rest.match(new RegExp(` (?:in|on|from|inside) (?:my |the )?${FOLDER}(?: folder)?$`)); if (f) { folder = folderName(f[1]!); rest = rest.slice(0, f.index) }
      for (const [r, n] of SPAN) if (r.test(rest)) { days = n; rest = rest.replace(r, '') }
    }
    const noun = rest.match(new RegExp(`^(?:(.+?) )?(${NOUN})(?: (?:i (?:downloaded|saved|made)|that i (?:downloaded|saved|made)))?(?: (called|named|about|with|of|that (?:say|mention|contain)s?|containing|mentioning|for|from) (.+))?$`))
    // A paper can lie in a drawer: "where is my travel document" is for the memory.
    if (/^where/.test(low) && !onDisk && !folder && !days && noun && !/^(?:file|folder|pdf|photo|picture|image|screenshot|video|download|spreadsheet|presentation)s?$/.test(noun[2]!)) return null
    if (noun || onDisk) {
      const before = noun?.[1]?.replace(/^(?:latest|newest|recent|old) ?/, '') ?? '', after = noun?.[4] ?? '', inside = /about|say|mention|contain|with/.test(noun?.[3] ?? '')
      const name = noun ? [before, after].filter(Boolean).join(' ') : rest
      // One file by its name is opened, as before. Several, or something about them, are listed.
      if (!noun || days || folder || inside || /s$/.test(noun[2]!) || /^(?:where|list|search|look)/.test(low)) return { do: 'find', name, kind: noun ? kindFor(noun[2]!) : '', days, folder, inside }
    }
  }
  return null
}
/** "Make this shorter" about the text that is selected in any app. */
export function textWish(raw: string): string | null {
  const s = raw.trim().replace(/[.!?]+$/, ''), it = '(?:(?:this|that|the|my) (?:selected )?(?:text|selection|paragraph|sentence|part)|(?:the )?selected text|what i (?:have )?selected|my selection)'
  let m = s.match(new RegExp(`^(rewrite|improve|shorten|correct|proofread|fix|translate|simplify|polish|expand|summari[sz]e) (?:${it}|this|it)(?: (.+))?$`, 'i'))
  if (m && (new RegExp(it, 'i').test(s) || /^(?:rewrite|shorten|proofread|polish|expand|simplify)$/i.test(m[1]!) || (/^translate$/i.test(m[1]!) && m[2]))) return /^fix$/i.test(m[1]!) ? `correct the mistakes${m[2] ? ` ${m[2]}` : ''}` : `${m[1]!.toLowerCase()}${m[2] ? ` ${m[2]}` : ''}`
  if ((m = s.match(new RegExp(`^make ${it} (.{3,60})$`, 'i')) ?? s.match(/^make (?:this|it) ((?:more |a bit |much )?(?:shorter|longer|formal|polite|friendly|friendlier|professional|simpler|clearer|casual).{0,40})$/i))) return `make it ${m[1]}`
  return null
}
/** A free name next to what is already there: "letter 2.pdf". */
export function freeName(name: string, taken: (n: string) => boolean): string {
  if (!taken(name)) return name
  const at = name.lastIndexOf('.'), [a, b] = at > 0 ? [name.slice(0, at), name.slice(at)] : [name, '']
  for (let i = 2; ; i++) if (!taken(`${a} ${i}${b}`)) return `${a} ${i}${b}`
}
export const SORTED: [string, string[]][] = [['Pictures', KINDS.image!], ['Videos', KINDS.video!], ['Audio', KINDS.audio!], ['Spreadsheets', KINDS.sheet!], ['Presentations', KINDS.slides!], ['Archives', KINDS.archive!], ['Installers', KINDS.installer!], ['Documents', KINDS.document!]]
export const sizeText = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`)
