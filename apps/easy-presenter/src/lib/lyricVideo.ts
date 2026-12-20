// Video Lirik: a transparent lyric video (made in After Effects, converted to WebM VP9 + alpha) attached
// to a song. It replaces the ECS text on the outputs; the background stays.
//
// Every window (operator preview, Display 1, Display 2) computes the play position from the same
// LyricPlay and the same PC clock, so no window needs to stream its time to the others.

export type LyricVideoMode = 'slide' | 'full'

/** One clip per slide (After Effects file per lyric: animates in, stays, animates out) */
export interface LyricClip {
  file: string
  url: string
  name: string
  duration: number
  /** Last frame where the lyric is fully shown — held until Next */
  hold: number
}

export interface LyricVideo {
  /** song = one video for the whole song (markers); clips = a numbered file per slide */
  kind?: 'song' | 'clips'
  /**
   * clips: slide number (1 = the song's first slide) → its clip, or several parts played one after another
   * (GL_3_Chorus 1, GL_3_Chorus 2, GL_3_Chorus .Gloria): Next steps through the parts, then to the next slide
   */
  clips?: Record<number, LyricClip | LyricClip[]>
  /** Switched off: the slides show the ECS text, the clips stay saved for ▶ Aktifkan */
  off?: boolean
  /** clips: the file-name prefix of the set, e.g. "GL_" */
  prefix?: string
  /** Media library file (…​.alpha.webm) */
  file: string
  url: string
  name: string
  /**
   * Start time (s) of each slide in the song's play order (arrangement) — markers[i] = slide i.
   * Missing entries = not marked yet.
   */
  markers: number[]
  /** slide = each Next plays one segment, then holds on its last frame; full = plays straight through */
  mode: LyricVideoMode
  duration?: number
}

export interface LyricPlay {
  url: string
  playing: boolean
  /** Position (s) at `at` */
  base: number
  /** Date.now() when `base` was taken */
  at: number
  /** Hold here (s) — end of the slide's segment; null = play to the end */
  stopAt: number | null
  /** Clips: length of the clip (its out-animation ends here) */
  end?: number
}

/** Stop one frame before the next marker so the current lyric stays on screen */
export const HOLD_GAP = 1 / 30

/** The leaving clip of Per slide (clips): plays its out-animation from `from` to its end, over the new one */
export interface LyricOut {
  url: string; from: number; at: number; end: number
  /** Left before its hold point: no out-animation of its own — freeze and fade away quickly */
  fade?: boolean
}
export const OUT_FADE = 0.4

/** What the outputs show for a lyric video; `next` = the following clip, loaded ahead so it starts at once */
export interface LyricShow { play: LyricPlay | null; out: LyricOut | null; next?: string | null }

export const isClips = (lv: LyricVideo | null | undefined) => lv?.kind === 'clips'

/** "GL_3_Chorus 1-1080p.alpha.webm" → "Chorus 1" (what the team called the clip) */
export function clipTitle(name: string): string {
  const base = name.replace(/-\d+p\.alpha\.webm$/i, '').replace(/\.alpha\.webm$/i, '').replace(/\.(mov|mp4|webm|mkv)$/i, '')
  const m = base.match(/^\D*?\d{1,3}(?!\d)[\s_.-]*/)
  return (m ? base.slice(m[0].length) : base).trim() || base
}

/** Same clip in another size / upload: "GL_8_Tag Gloria-270p.alpha.webm" = "GL_8_Tag Gloria-1080p.alpha.webm" */
export const clipKey = (name: string) => name.replace(/-\d+p\.alpha\.webm$/i, '').replace(/\.alpha\.webm$/i, '').toLowerCase()

/** File order, as Explorer / ProPresenter list them: GL_2…, GL_3_Chorus .Gloria, GL_3_Chorus 1, … GL_10… */
export const compareClipName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

/** The parts of slide n (1-based) — always a list */
export function clipParts(lv: LyricVideo | null | undefined, n: number): LyricClip[] {
  const c = lv?.clips?.[n]
  return !c ? [] : Array.isArray(c) ? c : [c]
}

/**
 * Order of the parts of one slide number: by the number after it ("Chorus 1" before "Chorus 2"),
 * parts without a number last ("Chorus .Gloria"), then by name.
 */
export function comparePart(a: string, b: string): number {
  const num = (s: string) => { const m = s.replace(/^\D*?\d{1,3}/, '').match(/\d+/); return m ? parseInt(m[0], 10) : Infinity }
  const d = num(a) - num(b)
  return Number.isNaN(d) || d === 0 ? a.localeCompare(b) : d
}

/**
 * Slide number in a numbered clip file name: "GL_6_Bridge Gloria…" → { prefix: "GL_", n: 6 },
 * "03 Chorus…" → { prefix: "", n: 3 }. The upload time stamp ("1797…_") is already stripped by the caller.
 */
export function clipNumberOf(name: string): { prefix: string; n: number } | null {
  const m = name.match(/^(\D*?)(\d{1,3})(?!\d)/)
  if (!m) return null
  const n = parseInt(m[2]!, 10)
  return n > 0 ? { prefix: m[1]!, n } : null
}

export function playTime(p: LyricPlay, now = Date.now()): number {
  const t = p.playing ? p.base + (now - p.at) / 1000 : p.base
  return p.stopAt != null ? Math.min(t, p.stopAt) : t
}

/** Segment of slide i: from its marker to just before the next marked slide */
export function segmentOf(markers: number[], i: number): { base: number; stopAt: number | null } {
  const base = markers[i] ?? 0
  const next = markers.slice(i + 1).find(m => m != null && m > base)
  return { base, stopAt: next != null ? Math.max(base, next - HOLD_GAP) : null }
}

/** Slide whose segment contains t (-1 = before the first marker) */
export function slideAtTime(markers: number[], t: number): number {
  let at = -1
  markers.forEach((m, i) => { if (m != null && m <= t + 0.01) at = i })
  return at
}

export const isAlphaVideo = (file: string) => /\.alpha\.webm$/i.test(file)

export function formatTime(s: number): string {
  if (!isFinite(s) || s < 0) s = 0
  const m = Math.floor(s / 60)
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`
}

export const SONG_LYRIC_VIDEO_SAVED = 'easychurch:song-lyric-video-saved'
export interface SongLyricVideoSavedDetail { songId: number; lyricVideo: LyricVideo | null }
