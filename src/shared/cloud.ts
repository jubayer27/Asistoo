/** Big AI models on somebody else's computers, reached with the user's own key. Off until the user connects one, and never used for private things. */
export type CloudUse = 'questions' | 'web' | 'writing'
export const CLOUD_USES: [CloudUse, string, string][] = [
  ['questions', 'General questions', 'Knowledge, explanations and ideas that have nothing to do with your own data. Only the question is sent.'],
  ['web', 'Web research and news', 'Summaries of public web pages and news. The question and the text of those pages are sent.'],
  ['writing', 'Videos and posts', 'Titles, scripts and posts. Sends the title, notes and script of that piece, and how you like to sound.']
]
/** free: only models that cost nothing are offered. */
export interface Provider { id: string; name: string; url: string; keys: string; about: string; free?: RegExp }
export const PROVIDERS: Provider[] = [
  { id: 'nvidia', name: 'NVIDIA', url: 'https://integrate.api.nvidia.com/v1', keys: 'https://build.nvidia.com/settings/api-keys', about: 'Many large open models. Free for trying out, with a limit per minute.' },
  { id: 'groq', name: 'Groq', url: 'https://api.groq.com/openai/v1', keys: 'https://console.groq.com/keys', about: 'Open models with quick answers.' },
  { id: 'cerebras', name: 'Cerebras', url: 'https://api.cerebras.ai/v1', keys: 'https://cloud.cerebras.ai', about: 'Open models with quick answers.' },
  { id: 'openrouter', name: 'OpenRouter', url: 'https://openrouter.ai/api/v1', keys: 'https://openrouter.ai/settings/keys', about: 'One key for many companies. Only its free models are offered here.', free: /:free$/ },
  { id: 'other', name: 'Another service', url: '', keys: '', about: 'Any service that works like the OpenAI API.' }
]
export interface CloudSent { at: string; use: CloudUse; text: string; model: string; ms: number; ok: boolean }
/** The key itself never leaves the main process. */
export interface CloudState {
  on: boolean; provider: string | null; providerName: string; url: string; model: string | null; setting: string; models: string[]
  uses: Record<CloudUse, boolean>; sent: CloudSent[]; problem: string; speed: number | null
}

/** Models that are not made for talking. */
const NOT_CHAT = /embed|guard|safety|clip|parse|translate|detector|pii|calibration|decider|decision|cosmos|reward|rerank|starcoder|whisper|tts|speech|asr|ocr|image|video|diffusion/i
const LIKED = [/glm.*flash/i, /qwen.*?-(?:3\d|7\d|8\d|1\d\d|2\d\d)b/i, /gpt-oss-120/i, /llama.*70b/i, /minimax.*flash/i, /nemotron.*lightning/i, /gemma/i, /nemotron.*(?:super|ultra)/i]
export const chatModels = (all: string[], p?: Provider) => all.filter((m) => !NOT_CHAT.test(m) && (!p?.free || p.free.test(m)))
/** The models that are tried first when a service is connected: big ones that are made for quick answers. */
export function worthTrying(all: string[], most = 5): string[] {
  const out = LIKED.flatMap((r) => all.filter((m) => r.test(m)).slice(0, 1))
  return [...new Set([...out, ...all])].slice(0, most)
}

/** Something that points at the user, somebody they know, or what is in the app. When in doubt it counts as private. */
const OWN = /\b(?:i|i'?m|i'?ve|i'?ll|i'?d|me|my|mine|myself|we|we'?re|us|our|ours|he|she|him|her|his|hers|them|their|theirs|this|these|those|here|today|tonight|tomorrow|yesterday)\b/i
const DATA = /\b(?:tasks?|to-?dos?|remind\w*|e-?mails?|inbox|mailbox|messages?|whatsapp|calendar|meetings?|appointments?|agenda|schedule|notes?|students?|applicants?|clients?|customers?|partners?|leads?|pipelines?|stages?|cards?|invoices?|expenses?|passports?|passwords?|pin|bank|account|salary|address|phone|numbers?|files?|folders?|documents?|downloads?|clipboard|screen|desktop|laptop|mac|app|apps|your?|yours|yourself|window|timer|alarm|volume|routine|settings?|asistoo|remember|told|birthday)\b/i
const SECRET = /@|https?:|www\.|\d[\d\s().-]{6,}\d|\b[A-Z]{1,3}\d{5,}\b|\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{16,}\b/
/** Contact details, long numbers and keys are never sent, whatever they are about. */
export const hasSecret = (s: string) => SECRET.test(s)
const START = /^(?:what|who|why|how|when|where|which|is|are|was|were|do|does|did|can|could|explain|describe|define|compare|tell|give|name|list|suggest|teach|summari[sz]e|write)\b/i
const POLITE = /^(?:(?:please|ok(?:ay)?|so|and|well|hey|can you|could you|would you|will you|i want you to|i want to know|i would like to know|i'?d like to know|do you know|help me(?: to)? understand|let me know)[\s,]+)+/i
/** "How do I", "tell me" and "for me" say nothing about the user. */
const plain = (s: string) => s.trim().replace(/\bthank you\b/gi, 'thanks').replace(POLITE, '').replace(/^how (?:do|can|should|would|could) (?:i|we|you)\b/i, 'how to').replace(/^(tell|give|teach|show) me\b/i, '$1').replace(/\b(?:to|for) me\b/gi, '').trim()
/** A question about the world, which anybody could have asked. */
export function general(said: string): boolean {
  const s = plain(said)
  return s.length > 7 && s.length < 600 && s.split(/\s+/).length > 2 && START.test(s) && !OWN.test(s) && !DATA.test(s) && !hasSecret(s) && !(/\b(?:it|that|they)\b/i.test(s) && s.split(/\s+/).length < 6)
}
/** Goes on with the answer before, without naming anything new. */
export const goesOn = (said: string) => /^(?:(?:please|and|ok(?:ay)?|can you|could you)[\s,]+)*(?:(?:explain|say|tell me|describe) (?:it|that|this|more)(?: about (?:it|that|this))?(?: again)?(?: (?:more )?(?:simply|simpler|shorter|in short|in simple words|in more detail|in detail|with an example))?|(?:give|show)(?: me)? (?:an|another|one more|some) examples?(?: of (?:it|that|this))?|(?:but )?why(?: is (?:that|it))?|how (?:does|is) (?:it|that)(?: work| done)?|(?:in )?(?:simpler|simple words|more detail|short)|tell me more|more(?: details?)?|for example)[?.! ]*$/i.test(said.trim())
