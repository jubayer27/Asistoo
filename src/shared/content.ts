export interface ContentStage { id: string; name: string; done: boolean; count: number }
export interface Platform { name: string; url: string; limit: number | null }
export interface ContentPrefs { platforms: Platform[]; formats: string[]; voice: string }
export interface Channel { name: string; checkedAt: string | null; error: string }
export interface ContentSetup extends ContentPrefs { stages: ContentStage[]; channel: Channel | null; checking: boolean }

/** One place a piece of content goes out, such as a LinkedIn post about a video. */
export interface Post {
  id: string; itemId: string; title: string; platform: string; text: string; day: string | null; time: string | null
  url: string; publishedAt: string | null; views: number | null; likes: number | null; comments: number | null
  /** True when views and likes come from the YouTube channel. */
  live: boolean
}
export type PostInput = { id?: string; itemId?: string; platform?: string; text?: string; day?: string | null; time?: string | null; url?: string; views?: number | null; likes?: number | null; comments?: number | null }
export interface ContentItem { id: string; title: string; stageId: string; format: string; tags: string[]; next: { platform: string; day: string; time: string | null } | null; posts: number; published: number; updatedAt: string }
export interface ContentFile { id: string; itemId: string; item: string; title: string; url: string; isFile: boolean; missing: boolean }
export interface ContentDetail extends ContentItem { hook: string; notes: string; outline: string; script: string; sourceTitle: string; sourceUrl: string; out: Post[]; files: ContentFile[] }
export type ContentInput = { id?: string } & Partial<Pick<ContentDetail, 'title' | 'stageId' | 'format' | 'tags' | 'hook' | 'notes' | 'outline' | 'script' | 'sourceTitle' | 'sourceUrl'>>
export interface Snippet { id: string; kind: string; text: string }
export interface Video { id: string; title: string; url: string; published: string; views: number; likes: number; week: number | null; item: { id: string; title: string } | null }
export type Writing = 'titles' | 'hooks' | 'outline' | 'script' | 'post'

export const PLATFORMS: Platform[] = [
  { name: 'YouTube', url: 'https://studio.youtube.com/', limit: 5000 },
  { name: 'Facebook', url: 'https://www.facebook.com/', limit: null },
  { name: 'LinkedIn', url: 'https://www.linkedin.com/feed/?shareActive=true', limit: 3000 }
]
export const FORMATS = ['Video', 'Short', 'Post']

/** The id in any kind of YouTube link. */
export function videoId(link: string): string | null {
  try {
    const u = new URL(link), host = u.hostname.replace(/^(www|m|music)\./, '')
    const id = host === 'youtu.be' ? u.pathname.split('/')[1] : host === 'youtube.com' ? u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1] : null
    return id && /^[\w-]{11}$/.test(id) ? id : null
  } catch { return null }
}
export const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length
/** How long a script takes to say, at 150 words a minute. */
export function speaking(s: string): string {
  const sec = Math.round((words(s) / 150) * 60)
  return sec < 60 ? `${sec} sec` : `${Math.floor(sec / 60)} min${sec % 60 >= 10 ? ` ${Math.round((sec % 60) / 10) * 10} sec` : ''}`.replace('60 sec', '50 sec')
}
