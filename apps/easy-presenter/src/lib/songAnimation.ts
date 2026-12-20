// A song's text animation as chosen in Edit Lagu. Kept in songs.settings in the same keys the
// Center Panel saves (textStyle.animation + groupAnimations), so both places always show the same.
import type { SongSettings, TextAnimation } from '@/components/types'

/** all = "Semua bagian"; groups = per Verse / Chorus / … Both null = Default (follow Settings) */
export interface SongAnimation {
  all: TextAnimation | null
  groups: Record<string, TextAnimation> | null
}

export const DEFAULT_SONG_ANIMATION: SongAnimation = { all: null, groups: null }

export const isDefaultSongAnimation = (a: SongAnimation) => !a.all && !a.groups

/** What a song's saved settings say about its animation */
export function songAnimationOf(s: SongSettings | null | undefined): SongAnimation {
  const all = s?.animation ?? s?.textStyle?.animation ?? null
  const groups = s?.groupAnimations ?? null
  return all || groups ? { all, groups: groups ?? {} } : DEFAULT_SONG_ANIMATION
}

/**
 * songs.settings with this animation written into it; everything else stays.
 * `animation` is kept on its own too, so a song with no saved look (font / background) still has it.
 */
export function withSongAnimation(old: Record<string, unknown>, a: SongAnimation): Record<string, unknown> {
  const next: Record<string, unknown> = { ...old }
  const ts = next.textStyle && typeof next.textStyle === 'object' ? { ...(next.textStyle as Record<string, unknown>) } : null
  if (isDefaultSongAnimation(a)) {
    delete next.animation
    delete next.groupAnimations
    if (ts) delete ts.animation
  } else {
    if (a.all) next.animation = a.all
    else delete next.animation
    next.groupAnimations = a.groups ?? {}
    if (ts) { if (a.all) ts.animation = a.all; else delete ts.animation }
  }
  if (ts) next.textStyle = ts
  return next
}

/** Same JSON whatever the key order (settings read back from the database) */
export function sameAnimation(a: TextAnimation | null | undefined, b: TextAnimation | null | undefined): boolean {
  const norm = (x: TextAnimation | null | undefined) =>
    x ? JSON.stringify(Object.keys(x).sort().map(k => [k, (x as unknown as Record<string, unknown>)[k]])) : ''
  return norm(a) === norm(b)
}

export function sameSongAnimation(a: SongAnimation, b: SongAnimation): boolean {
  if (!sameAnimation(a.all, b.all)) return false
  const ga = a.groups ?? null, gb = b.groups ?? null
  if (!ga || !gb) return ga === gb
  const keys = new Set([...Object.keys(ga), ...Object.keys(gb)])
  return Array.from(keys).every(k => sameAnimation(ga[k], gb[k]))
}

export const SONG_ANIMATION_SAVED = 'easychurch:song-animation-saved'
export interface SongAnimationSavedDetail { songId: number; animation: SongAnimation }
