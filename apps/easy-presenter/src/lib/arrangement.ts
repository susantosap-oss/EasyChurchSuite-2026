// Song arrangements: a named order of a song's groups (Verse 1, Chorus, …). No React here.
//
// item.slides stays the song as written (what is edited and saved to the database). The order that is
// shown and played is derived from it: playSlides(item). Without an arrangement that is item.slides
// itself, so old songs and scenes behave exactly as before. A slide that plays more than once gets
// "<id>~2", "<id>~3" … for its later appearances, so live / next always point at one card.
import type { ServiceItem, Slide, SongArrangement } from '@/components/types'

export interface SongGroup { label: string; slides: Slide[] }

/** Where a played slide comes from; only for arranged items */
export interface PlayMeta {
  sourceId: string
  /** 1 = first time this group plays, 2 = second … */
  groupOccurrence: number
  /** How often the group plays in the arrangement */
  groupTotal: number
}

export interface PlayOrder {
  slides: Slide[]
  /** null = Default order (item.slides) */
  meta: Map<string, PlayMeta> | null
  /** Indexes in `slides` where a group starts */
  starts: number[]
}

/**
 * Groups of a song in order of first appearance. A group is the first run of consecutive slides with
 * that label — when the written text already repeats a Chorus, the repeat is not counted twice.
 */
export function songGroups(slides: Slide[]): SongGroup[] {
  const groups: SongGroup[] = []
  const seen = new Set<string>()
  let current: SongGroup | null = null
  for (const s of slides) {
    if (current && s.label === current.label) { current.slides.push(s); continue }
    current = null
    if (seen.has(s.label)) continue
    seen.add(s.label)
    current = { label: s.label, slides: [s] }
    groups.push(current)
  }
  return groups
}

export function activeArrangement(item: ServiceItem): SongArrangement | undefined {
  if (!item.arrangementId) return undefined
  return item.arrangements?.find(a => a.id === item.arrangementId)
}

const SUFFIX_RE = /~\d+$/

/** Played slide id → the id of the slide in item.slides */
export function sourceSlideId(id: string): string {
  return id.replace(SUFFIX_RE, '')
}

function defaultStarts(slides: Slide[]): number[] {
  return slides.flatMap((s, i) => (i === 0 || slides[i - 1]!.label !== s.label ? [i] : []))
}

/** Slides in the order the arrangement plays them */
export function arrangedSlides(slides: Slide[], order: string[]): { slides: Slide[]; meta: Map<string, PlayMeta>; starts: number[] } | null {
  const groups = new Map(songGroups(slides).map(g => [g.label, g]))
  const total = new Map<string, number>()
  for (const label of order) if (groups.has(label)) total.set(label, (total.get(label) ?? 0) + 1)

  const out: Slide[] = []
  const meta = new Map<string, PlayMeta>()
  const starts: number[] = []
  const slideCount = new Map<string, number>()
  const groupCount = new Map<string, number>()
  for (const label of order) {
    const g = groups.get(label)
    if (!g) continue                                   // group no longer in the lyrics
    const occ = (groupCount.get(label) ?? 0) + 1
    groupCount.set(label, occ)
    starts.push(out.length)
    for (const s of g.slides) {
      const n = (slideCount.get(s.id) ?? 0) + 1
      slideCount.set(s.id, n)
      const id = n === 1 ? s.id : `${s.id}~${n}`
      out.push(n === 1 ? s : { ...s, id })
      meta.set(id, { sourceId: s.id, groupOccurrence: occ, groupTotal: total.get(label)! })
    }
  }
  return out.length ? { slides: out, meta, starts } : null
}

const cache = new WeakMap<ServiceItem, PlayOrder>()

/** The played order of an item (cached per item object — items are replaced, never mutated) */
export function playOrder(item: ServiceItem): PlayOrder {
  const hit = cache.get(item)
  if (hit) return hit
  const arr = item.type === 'song' ? activeArrangement(item) : undefined
  const arranged = arr ? arrangedSlides(item.slides, arr.order) : null
  const result: PlayOrder = arranged ?? { slides: item.slides, meta: null, starts: defaultStarts(item.slides) }
  cache.set(item, result)
  return result
}

export function playSlides(item: ServiceItem): Slide[] {
  return playOrder(item).slides
}

/** A played slide of any item (live / selected lookups) */
export function findPlayedSlide(items: ServiceItem[], id: string | null): { item: ServiceItem; slide: Slide } | null {
  if (!id) return null
  for (const item of items) {
    const slide = playSlides(item).find(s => s.id === id)
    if (slide) return { item, slide }
  }
  return null
}

/**
 * After switching arrangement: where the selected / live slide went. Same slide's first appearance,
 * else the first slide.
 */
export function remapSlideId(item: ServiceItem, id: string): string {
  const slides = playSlides(item)
  if (slides.some(s => s.id === id)) return id
  const src = sourceSlideId(id)
  return (slides.find(s => sourceSlideId(s.id) === src) ?? slides[0])?.id ?? id
}

// ── Kinds of groups — jump shortcuts (V / C / B / P) and presets ──

export type GroupKind = 'verse' | 'chorus' | 'bridge' | 'prechorus' | 'other'

export function groupKind(label: string): GroupKind {
  if (/pre[-\s]?(chorus|reff?\b)/i.test(label)) return 'prechorus'
  if (/chorus|\breff?\b/i.test(label))          return 'chorus'
  if (/bridge/i.test(label))                    return 'bridge'
  if (/verse|bait|stanza|\bayat\b/i.test(label)) return 'verse'
  return 'other'
}

export const JUMP_KEYS: Record<string, GroupKind> = { KeyV: 'verse', KeyC: 'chorus', KeyB: 'bridge', KeyP: 'prechorus' }
export const KIND_KEY: Partial<Record<GroupKind, string>> = { verse: 'V', chorus: 'C', bridge: 'B', prechorus: 'P' }

/**
 * Next group start after `currentId` whose label matches — wraps around to the top.
 * Returns the played slide id to jump to, or null.
 */
export function nextGroupStart(item: ServiceItem, currentId: string, match: (label: string) => boolean): string | null {
  const { slides, starts } = playOrder(item)
  if (!starts.length) return null
  const cur = slides.findIndex(s => s.id === currentId)
  const ordered = [...starts.filter(i => i > cur), ...starts.filter(i => i <= cur)]
  const hit = ordered.find(i => match(slides[i]!.label))
  return hit === undefined ? null : slides[hit]!.id
}

// ── Presets ──

export function newArrangementId(): string {
  return `arr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
}

/** Group order of the Default arrangement (each group once, in written order) */
export function defaultOrder(slides: Slide[]): string[] {
  return songGroups(slides).map(g => g.label)
}

/** V-C-V-C-B-C on the song's real labels: every verse followed by the chorus, then bridge + chorus */
export function vcvcbcOrder(slides: Slide[]): string[] {
  const groups = songGroups(slides)
  const verses = groups.filter(g => groupKind(g.label) === 'verse').map(g => g.label)
  const pre    = groups.find(g => groupKind(g.label) === 'prechorus')?.label
  const chorus = groups.find(g => groupKind(g.label) === 'chorus')?.label
  const bridge = groups.find(g => groupKind(g.label) === 'bridge')?.label
  const refrain = [pre, chorus].filter((l): l is string => !!l)
  const order: string[] = []
  for (const v of verses.length ? verses : []) order.push(v, ...refrain)
  if (bridge) order.push(bridge, ...(chorus ? [chorus] : []))
  return order.length ? order : defaultOrder(slides)
}
