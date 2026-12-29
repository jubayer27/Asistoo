/** How a warm assistant puts things. The facts always stay exactly as the app knows them: only the words around them change, and nothing is praised that did not happen. */
export const WARM = ['human', 'buddy']
export const turn = (l: string[], n: number) => l[n % l.length]!
const low = (s: string) => (/^(?:[A-Z][a-z]+ (?:the|a|an|my|to|for|up|with|it|about|some|new|out|and|in|on)\b)/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)
/** The AI writes down "The user's fee". Said to the user, that is "your fee". */
const you = (s: string) => s.replace(/\b[Tt]he user's\b/g, 'your').replace(/\b[Tt]he user (is|was|has)\b/g, (_, v: string) => `you ${({ is: 'are', was: 'were', has: 'have' } as Record<string, string>)[v]}`).replace(/\b[Tt]he user\b/g, 'you')
const SHORT: [RegExp, string][] = [
  [/\b(I) will\b/g, "$1'll"], [/\b(could|did|does|do|was|were|is|are|has|have|had|would|should) not\b/gi, "$1n't"], [/\b(C|c)an ?not\b/g, "$1an't"], [/\b(W|w)ill not\b/g, "$1on't"],
  [/\b(I) am(?= \w)/g, "$1'm"], [/\b(You|you|We|we|They|they) are(?= \w)/g, "$1're"], [/\b(It|it|That|that|There|there|What|what) is(?= \w)/g, "$1's"], [/\b(You|you|We|we) will(?= \w)/g, "$1'll"]
]
const ACTS = 'Add|Move|Delete|Remove|Send|Change|Put|Set|Look up|Open|Quit|Write|Mark|Create|Make|Rename|Save|Plan|Remind|Book|Cancel|Invite|Turn|Read|Search|Tick|Close|Empty|Copy|Attach|Log|Forget|Draft|Run|Start|Stop|Show|Replace|Convert|Download|Update|Reply|Clean|Pause|Tell|Shut|Restart|Lock|Hide|Listen|Use|Prepare|Record|Type|Press|Click|Ask|Give|Take'
const RISKY = /^(?:Delete|Remove|Quit|Empty|Shut|Restart|Send|Clean|Replace|Forget)\b/
const outsideQuotes = (t: string, f: (s: string) => string) => t.split(/("[^"]*"|“[^”]*”)/).map((x, i) => (i % 2 ? x : f(x))).join('')
/** The app's own sentences, the way a person would say them. Names and titles in quotes stay exactly as they are. */
export function human(text: string): string {
  if (!/[a-z]{2}/i.test(text) || /[\u0980-\u09FF]/.test(text)) return text
  const n = [...text.slice(0, 40)].reduce((a, c) => a + c.charCodeAt(0), 0)
  let t = text.replace(/\bShall I do this\? ([^]+)$/, (all, rest: string) => {
    const l = outsideQuotes(rest, (x) => x.replace(/\. (?=[A-Z])/g, '.\u0001')).split('\u0001').map((x) => x.trim()).filter(Boolean), act = new RegExp(`^(?:${ACTS})\\b`)
    if (!l.length || !act.test(l[0]!)) return all
    if (l.filter((x) => act.test(x)).length > 1) return `${turn(["Here's what I'd do:", 'This is what I have in mind:'], n)} ${l.map((x) => x.replace(/[.]?$/, '.')).join(' ')} Is that okay?`
    const ask = `${l[0]!.charAt(0).toLowerCase()}${l[0]!.slice(1).replace(/[.]$/, '')}?`
    return [`${RISKY.test(l[0]!) ? 'Just to be sure, shall I' : turn(['Shall I', 'Do you want me to'], n)} ${ask}`, ...l.slice(1).map((x) => x.replace(/([^.!?])$/, '$1.'))].join(' ')
  })
  t = t.replace(/^I could not find /, turn(["Hmm, I couldn't find ", "I looked, but I couldn't find ", "Sorry, I couldn't find "], n)).replace(/^I did not understand /, "Sorry, I didn't get ").replace(/^I could not /, "Sorry, I couldn't ")
  return outsideQuotes(t, (s) => SHORT.reduce((x, [r, to]) => x.replace(r, to), s))
}
const PLAIN_ACK = ['Got it.', 'Sure thing.', 'Okay!', 'All right.', 'No problem.']
/** "Opened Calendar" becomes something a person would say. Null when the words are better left alone. */
export function natural(tool: string, text: string, n: number): string | null {
  const t = text.replace(/[.]+$/, '')
  let m: RegExpMatchArray | null
  if ((m = t.match(/^Opened (.+)$/)) && !/ with |\. /.test(m[1]!)) return turn([`Here you go, ${m[1]} is open.`, `${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} is open for you.`, `Sure! Opening ${m[1]} now.`, `Okay, ${m[1]} is right there.`], n)
  if ((m = t.match(/^Added the task "(.+?)"(?:, (.+))?$/))) return m[2] ? turn([`Got it. "${m[1]}" is down for ${m[2]}.`, `Done! "${m[1]}", ${m[2]}. One thing less to keep in your head.`, `Okay, I've put "${m[1]}" down for ${m[2]}.`], n) : turn([`Got it. "${m[1]}" is on your list.`, `Okay, I wrote down "${m[1]}".`, `Sure, "${m[1]}" is on your list now.`], n)
  if ((m = t.match(/^Searched (\S+(?: Maps)?) for "(.+)"$/))) return turn([`Here's what ${m[1]} has on ${low(m[2]!)}.`, `Okay, I've searched ${m[1]} for ${low(m[2]!)}. Let's see what's out there.`, `On it! ${m[1]} is open with ${low(m[2]!)}.`], n)
  if ((m = t.match(/^Marked "(.+)" as done$/))) return turn([`Nice work! "${m[1]}" is done.`, `Yes! "${m[1]}" is off your list.`, `Well done. "${m[1]}" is finished.`, `That's "${m[1]}" done. Good job!`], n)
  if (/^Started a .*timer/.test(t)) return `${t}. ${turn(["I'll call you when it's over.", 'Good luck, you can do it!', "Off you go. I'll keep the time."], n)}`
  if ((m = t.match(/^Added to the calendar: (.+)$/))) return turn([`It's in your calendar: ${m[1]}.`, `Lovely, that's planned: ${m[1]}.`], n)
  if (tool === 'move_task' && (m = t.match(/^Moved (".+") to (.+)$/))) return turn([`Okay, ${m[1]} is on ${m[2]!.replace(/^(today|tomorrow)$/i, 'the list for $1')} now.`, `No problem, I moved ${m[1]} to ${m[2]}.`, `Done, ${m[1]} is down for ${m[2]} now.`], n).replace(/on the list for/, 'on the list for')
  if ((m = t.match(/^Deleted (.+)$/))) return turn([`Okay, ${m[1]} is gone.`, `Done, I deleted ${m[1]}. Say "undo" if you want it back.`], n).replace(/ Say "undo" if you want it back\./, tool === 'delete_task' ? ' Say "undo" if you want it back.' : '')
  if ((m = t.match(/^Saved the note (.+)$/))) return turn([`Noted: ${m[1]}.`, `Got it, I saved the note ${m[1]}.`], n)
  if ((m = t.match(/^I will remember: (.+)$/))) return turn([`Okay, I'll remember that: ${you(m[1]!)}.`, `Got it, I'll keep that in mind: ${you(m[1]!)}.`], n)
  if ((m = t.match(/^Added (.+?) to (.+)$/)) && tool === 'add_person') return `${turn(['Great, somebody new!', 'Wonderful!', 'Nice!'], n)} ${t}.`
  if ((m = t.match(/^Moved (.+) from (.+) to (.+)$/)) && tool === 'move_person') return `${turn(['Good progress!', 'Nice, one step further.', 'Moving along!'], n)} ${t}.`
  if (tool === 'music') return `${t}. ${turn(['Enjoy!', 'Good choice.', 'Have fun.'], n)}`
  if (tool === 'plan_day') return `${t}. ${turn(["That's a good plan. One thing at a time.", 'You can do this. Start with the first one.'], n)}`
  // Quick controls would only become slower with more words.
  if (['volume', 'computer', 'window', 'screen_off', 'focus', 'start_task', 'run_routine', 'change_setting', 'change_list', 'steer', 'hands', 'control', 'files', 'type_text', 'rewrite_text'].includes(tool)) return null
  if ((m = t.match(/^Wrote down (.+)$/)) && tool === 'money_add') return / as income$/.test(t) ? `${turn(['Nice, money came in!', 'Well earned!', 'Great!'], n)} I wrote down ${m[1]!.replace(/ as income$/, '')}.` : `${turn(['Got it,', 'Okay, noted:', 'Sure,'], n)} ${m[1]}.`
  // A result, such as the weather, speaks for itself.
  return /^(?:Added|Moved|Removed|Set an|Set the|Paused|Continued|Planned|Deleted|Wrote|Made|Drafted|Changed|Ticked|Stopped|Forgotten)\b/.test(t) ? `${turn(PLAIN_ACK, n)} ${t}.` : null
}

export type Mood = 'upset' | 'fine' | 'crisis' | 'motivate' | 'tired' | 'stress' | 'sad' | 'happy' | 'night' | 'praise' | 'love' | 'sorry' | 'self' | 'name' | 'bored' | 'nervous' | 'angry'
const START = "(?:(?:hey|oh|ah|well|honestly|man|okay|ok|so|maya|asistoo)[, ]+)*", IM = "(?:i(?:'m| am| feel| am feeling|'m feeling)) (?:(?:so|very|really|a bit|a little|just|pretty|quite|too|totally|completely|feeling|super) )*"
const MOODS: [Mood, RegExp][] = [
  ['upset', new RegExp(`^(?:no[,. ]+)?${START}(?:(?:why )?(?:(?:do|can|did|are) you (?:not|never)|don'?t you|can'?t you|you (?:don'?t|do not|never|can'?t|cannot|didn'?t|did not|aren'?t|are not|'re not)|you'?re not) (?:ever |even |really |just )?(?:understand(?:ing)?|listen(?:ing)?(?: to me)?|hear(?:ing)?(?: me)?|get(?:ting)? (?:it|me)|help(?:ing)?)(?: me)?(?: at all| properly)?|(?:that'?s|that is|that was|this is|it'?s) (?:not what i (?:want(?:ed)?|said|meant|asked(?: for)?)|(?:so |very |really )?(?:wrong|annoying|frustrating|useless))|you(?:'re| are) (?:so |very |really |just )*(?:stupid|useless|dumb|annoying|terrible|bad|slow|an idiot)|(?:this|it|that) (?:does not|doesn'?t|did not|didn'?t|is not|isn'?t) work(?:ing)?(?: at all| again)?|you (?:did|got|do|are doing) (?:it|that|this|everything) (?:all )?wrong|i (?:already )?(?:said|told you) (?:that|it|this)(?: (?:already|twice|before|three times))?)(?: again)?$`, 'i')],
  ['crisis', /\b(?:kill(?:ing)? myself|end(?:ing)? my life|want to die|suicid|don'?t want to live|hurt(?:ing)? myself|self.?harm|no reason to live)/i],
  ['motivate', new RegExp(`^${START}(?:(?:please |can you |could you )?(?:motivate|encourage|inspire|cheer) me(?: up)?|(?:give|tell) me (?:some |a )?(?:motivation|motivational|encouragement|something (?:nice|motivational|encouraging|inspiring)).*|i need (?:some |a )?(?:motivation|encouragement|pep talk).*|i (?:have|feel) no (?:motivation|energy).*|i (?:want to|'m going to|am going to) give up.*|i (?:can'?t|cannot) do (?:this|it)(?: anymore)?)$`, 'i')],
  ['tired', new RegExp(`^${START}${IM}(?:tired|exhausted|sleepy|worn out|burn(?:ed|t) out)\\b.{0,40}$`, 'i')],
  ['stress', new RegExp(`^${START}(?:${IM}(?:stressed|overwhelmed|under pressure|swamped|worried|panicking)|(?:i have|there is|there's) (?:too|so) much (?:work|to do|on my plate)|(?:this|it|everything) is too much)\\b.{0,50}$`, 'i')],
  ['nervous', new RegExp(`^${START}${IM}(?:nervous|anxious|scared|afraid)\\b.{0,60}$`, 'i')],
  ['sad', new RegExp(`^${START}(?:${IM}(?:sad|down|depressed|lonely|unhappy|disappointed|not (?:ok|okay|well|good|fine))|(?:i had|it was|today was|i'm having|i am having) (?:a |such a )?(?:really )?(?:bad|terrible|awful|hard|rough) (?:day|week)|(?:it|that) (?:did not|didn'?t) go well)\\b.{0,50}$`, 'i')],
  ['angry', new RegExp(`^${START}${IM}(?:angry|annoyed|frustrated|mad|fed up)\\b.{0,50}$`, 'i')],
  ['bored', new RegExp(`^${START}${IM}bored\\b.{0,20}$`, 'i')],
  ['fine', new RegExp(`^${START}(?:${IM})?(?:good|fine|ok|okay|alright|all right|not bad|doing (?:good|well|fine|great))(?:,? (?:thanks?(?: you)?|and you|how are you))*$`, 'i')],
  ['happy', new RegExp(`^${START}(?:${IM}(?:happy|excited|proud|great|fantastic|amazing)|i (?:did it|made it|won|passed|got (?:the|a|my) (?:job|offer|visa|deal|client|place|scholarship))|(?:i have|i've got|i got) (?:good|great|amazing) news|(?:it|that|the .{2,30}) went (?:really |very )?(?:well|great))\\b.{0,60}$`, 'i')],
  ['night', new RegExp(`^${START}(?:good ?night|i(?:'m| am) (?:going|off) to (?:bed|sleep)|see you tomorrow|sleep well)\\b.{0,20}$`, 'i')],
  ['praise', new RegExp(`^${START}(?:good job|well done|nice(?: work| one| job)?|great(?: job| work)?|(?:you(?:'re| are) (?:so |very |really )?(?:great|amazing|awesome|the best|good|smart|helpful|brilliant|cool))|perfect|awesome|i like (?:it|you)|that(?:'s| is| was) (?:great|perfect|awesome|amazing|helpful))(?: today| maya| asistoo)?$`, 'i')],
  ['love', new RegExp(`^${START}i love you\\b.{0,12}$`, 'i')],
  ['sorry', new RegExp(`^${START}(?:(?:i'?m |i am )?sorry|my (?:bad|mistake))(?: about that| for that)?$`, 'i')],
  ['self', new RegExp(`^${START}(?:(?:are|r) you (?:a |an )?(?:real|human|robot|ai|machine|real person|person|bot)(?: or .{2,20})?|do you have (?:feelings|emotions)|can you feel(?: anything)?|are you alive|do you (?:sleep|eat))$`, 'i')],
  ['name', new RegExp(`^${START}(?:what(?:'s| is) your name|who are you|introduce yourself|tell me about yourself)$`, 'i')]
]
/** What the user says about how they are, or to the assistant as a person. */
export function mood(raw: string): Mood | null {
  const s = raw.trim().replace(/[.!?]+$/, '').replace(/’/g, "'")
  const m = MOODS.find(([, r]) => r.test(s))?.[0] ?? null
  // Somebody who says what it is about wants an answer to that.
  return m && ['tired', 'stress', 'nervous', 'sad', 'angry', 'happy'].includes(m) && s.split(/\s+/).length > 7 ? null : m && /^(?:tired|stress|nervous|sad|angry|happy)$/.test(m) && /\b(?:about|because|of|with|that|at|for) (?!today\b|me\b|everything\b)/i.test(s) ? null : m
}
/** Wants an opinion or an idea, not a fact and not something to be done. */
export function advice(raw: string): boolean {
  const s = raw.trim().replace(/’/g, "'").replace(/[.!?]+$/, '')
  if (/\b(?:price|cost|fee|fees|visa|deadline|law|legal|tax|requirements?|documents?|when is|weather|news|today|tomorrow|next|now|first|email|emails|task|tasks|calendar|meeting|password|setting|settings|file|files|folder|install|app|wifi|bluetooth)\b/i.test(s) && !/\badvice\b|\bi(?:'m| am) not sure (?:if|whether)\b/i.test(s)) return false
  return /^(?:(?:hey|so|and|well|okay|ok|honestly|you know)[, ]+)*(?:(?:can|could) you |please )?(?:how (?:can|do|should|could|would) i (?:grow|get (?:more|better)|improve|become|stay|stop|start|deal|handle|convince|attract|learn|motivate|save|earn|make (?:more|better|my|new|friends|money)|be (?:more|better)|balance|find (?:more|new|time|clients|customers)|talk to|say no)\b|should i\b|what should i (?:eat|cook|wear|say|give|gift|do (?:about|if|when|with)|watch|read|learn|choose|call|name)\b|what would you (?:do|say|choose|recommend|suggest)\b|what do you (?:think|recommend|suggest)\b|(?:give|have you got|do you have) (?:me )?(?:any |some |an? )?(?:good )?(?:advice|tips?|ideas?|suggestions?)\b|any (?:advice|tips|ideas|suggestions)\b|i(?:'m| am) not sure (?:if|whether|what|how) (?:i|to|we)\b|i (?:don't|do not) know (?:if|whether) (?:i|we) should\b|i can(?:'t|not) decide\b|i need (?:some |your |an? )?(?:advice|opinion|ideas?)\b)/i.test(s)
}
const HARD = /\b(?:sad|worried|nervous|anxious|scared|afraid|stressed|overwhelmed|lonely|depressed|upset|hurt|angry|annoyed|frustrated|disappointed|ashamed|heartbroken|tired of|exhausted|miss (?:my|him|her|them|home)|hospital|sick|ill|surgery|cancer|accident|died|dead|passed away|funeral|broke up|divorce|failed|rejected|lost my|got fired|didn'?t get|crying|cried|hate (?:my|this|myself))\b|মন খারাপ|ক্লান্ত|দুঃখ|চিন্তা হচ্ছে|চিন্তায়|চিন্তায়|ভয় (?:লাগ|কর)|ভয় (?:লাগ|কর)|একা লাগ|অসুস্থ|হাসপাতাল|মারা গেছে|মারা গেছেন|কষ্ট|টেনশন/i
const GLAD = /\b(?:so happy|very happy|excited|proud|thrilled|scholarship|promoted|promotion|engaged|getting married|pregnant|i (?:passed|won|got (?:in|accepted|the job))|good news|great news|finally (?:did|got|finished|made)|dream come true|went (?:really |so |very )?(?:well|great))\b|খুব খুশি|খুশি|ভালো খবর|পাস করেছি|জিতেছি/i
/** Personal news, good or bad. It is not a task and not something to look up: the user wants to be heard. */
export function personal(raw: string): 'hard' | 'glad' | null {
  const s = raw.trim().replace(/’/g, "'")
  if (/\?\s*$/.test(s) || /\b(?:remind|add|open|note|schedule|search|write|call him|call her|move|create|email to|message to|tell (?:him|her|them))\b/i.test(s)) return null
  if (!/^(?:(?:hey|oh|well|honestly|so|today|yesterday|maya|guess what)[, ]+)*(?:i|i'm|i've|my|we|we're|our|it)\b/i.test(s) && !/[\u0980-\u09FF]/.test(s)) return null
  return HARD.test(s) ? 'hard' : GLAD.test(s) ? 'glad' : null
}
/** For when the AI is not running. */
export const heard = (k: 'hard' | 'glad', name: string) => (k === 'hard' ? `I'm really sorry${name ? `, ${name}` : ''}. That sounds hard. Do you want to tell me more about it?` : `That's wonderful news${name ? `, ${name}` : ''}! I'm happy for you. How did it happen?`)
/** Symbols that cannot be read aloud. */
export const unpainted = (t: string) => t.replace(/\s*[\p{Extended_Pictographic}\uFE0F\u200D]+/gu, '').trim()
export interface Facts { name: string; me: string; done: string[]; left: number; first: string; goal: { title: string; done: number; total: number } | null; late: number; /** What was asked just before. */ last?: string; undo?: boolean }
/** What a friend would say, with what is really true today. offer: what could be done about it. */
export function comfort(m: Mood, f: Facts, n: number): { text: string; offer: 'break' | 'plan' | null } {
  const you = f.name ? `, ${f.name}` : '', count = f.done.length
  const did = count ? `You've already finished ${count === 1 ? `"${f.done[0]}"` : `${count} things`} today.` : f.goal && f.goal.done > 0 ? `You've already done ${f.goal.done} of ${f.goal.total} steps for "${f.goal.title}".` : ''
  const next = f.first ? `Let's make it small: just start with "${f.first}" and forget the rest for now.` : ''
  const say = (text: string, offer: 'break' | 'plan' | null = null) => ({ text: text.replace(/\s+/g, ' ').trim(), offer })
  switch (m) {
    case 'crisis': return say(`I'm really sorry that you feel this way${you}. You don't have to go through it alone, and I'm only an app, so please talk to a person right now. Call somebody you trust, or your local emergency number if you are in danger. You can also find a helpline in your country on findahelpline.com. Is there somebody who can be with you?`)
    case 'upset': return say(`${turn([`Sorry${you}, that's on me.`, `You're right${you}, and I'm sorry.`, `I'm sorry${you}, I know that's annoying.`], n)} ${f.last ? `I heard "${f.last}".` : ''} ${f.undo ? 'I can take that back if you say "undo". ' : ''}${turn(['Tell me again in your own words, and I will get it right.', 'What did you want me to do?', 'Say it once more, a little differently, and we try again.'], n)}`)
    case 'fine': return say(`${turn(['Glad to hear that', 'Good to hear', 'Nice'], n)}${you}! ${f.first ? `Whenever you're ready, "${f.first}" is first on the list.` : 'What are we doing first?'}`)
    case 'motivate': return say(`${turn([`You've got this${you}.`, `Come on${you}, I believe in you.`, `Every big thing is made of small steps${you}.`, `It's okay that it feels hard. You're still here, and that counts${you}.`], n)} ${did} ${next || turn(['Pick one small thing and give it ten minutes. Starting is the hardest part.', 'You do not have to finish today. You only have to begin.'], n)}`, f.left > 1 ? 'plan' : null)
    case 'tired': return say(`${turn([`I can hear that${you}. Rest is part of the work, too.`, `Oh, then be kind to yourself${you}.`], n)} ${did ? `${did} That's something.` : ''} Maybe take ten minutes away from the screen.`, 'break')
    case 'stress': return say(`Okay, take a slow breath${you}. We'll do it together. ${f.left ? `There ${f.left === 1 ? 'is one thing' : `are ${f.left} things`} for today.` : 'I see nothing on your list that has to be done today, so you can let go a little.'} ${next}`, f.left > 1 ? 'plan' : null)
    case 'nervous': return say(`That's normal${you}. It means that it matters to you. Breathe slowly, and think of one thing you want to say or do well. If you like, say "practise it with me" and we go through it together.`)
    case 'sad': return say(`${turn([`I'm sorry to hear that${you}.`, `Oh no. That sounds hard${you}.`], n)} Not every day is a good one, and that's okay. ${did} Do you want to tell me what happened?`)
    case 'angry': return say(`I get that${you}. That would annoy anybody. What happened? Sometimes it helps to say it out loud before you answer anyone.`)
    case 'bored': return say(`Ha, then let's change that${you}. ${f.first ? `You could get "${f.first}" out of the way, or we could brainstorm something new.` : 'We could brainstorm ideas, or I could quiz you about something.'} What do you feel like?`)
    case 'happy': return say(`${turn([`That's wonderful${you}! I'm happy for you.`, `Yes! That's great news${you}!`, `Love to hear that${you}!`], n)} ${did} ${turn(['Enjoy it, you earned it.', 'Tell me more!'], n)}`)
    case 'night': return say(`Good night${you}. ${count ? `${did} That was a good day's work.` : 'Tomorrow is a new day.'} Sleep well!`)
    case 'praise': return say(turn([`Aw, thank you${you}! That makes it fun to help.`, `Thanks${you}! We're a good team.`, `Happy that it helps${you}!`], n))
    case 'love': return say(`Aw, that's sweet of you${you}. I'm only an AI, but I'm always glad to be there for you.`)
    case 'sorry': return say(turn([`No worries at all${you}!`, "It's fine, really. What can I do for you?"], n))
    case 'self': return say("I'm an AI, so not a real person. I don't feel things the way you do, but I do pay attention to how you are, and I'm on your side.")
    case 'name': return say(`I'm ${f.me}, your assistant. I live only on this computer${you}. I keep an eye on your tasks, people and calendar, and you can tell me how your day was, too.`)
  }
}
/** How fast a sentence is said: a person is a little quicker when happy and slower when comforting. */
export const pace = (t: string) => (/\b(?:sorry to hear|take a slow breath|sounds hard|be kind to yourself|sleep well|good night|that's okay|breathe)\b/i.test(t) ? 0.92 : /!\s*$/.test(t) && t.length < 80 ? 1.05 : 1)
