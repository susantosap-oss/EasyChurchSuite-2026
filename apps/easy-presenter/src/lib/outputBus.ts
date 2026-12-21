// Live output state broadcast from the operator window to output windows (/output?display=N).
// BroadcastChannel works between same-origin windows — browser tabs and Electron windows alike.
import type { ItemType, SlideBackground, TextStyle, ImageFill } from '@/components/types'
import type { AppSettings, ChromaTarget } from '@/components/settings/appSettings'
import type { PropDef } from '@/lib/props'
import type { StageTimer } from '@/lib/stage'
import type { LyricShow } from '@/lib/lyricVideo'

export const OUTPUT_CHANNEL = 'easychurch-output'

/** Run Text tab: ticker strip shown over whatever is live */
export interface RunningText {
  text: string
  direction: 'ltr' | 'rtl'
  /** Frame widths per second */
  speed: number
  /**
   * Which outputs show the ticker (missing = both). E.g. only the projector output when the
   * other output feeds a stream that must stay clean.
   */
  target?: RunningTextTarget
}

export type RunningTextTarget = 'both' | 'display1' | 'display2'

/** Does output N show the running text? */
export function runningTextOn(rt: RunningText | null | undefined, display: 1 | 2): boolean {
  if (!rt) return false
  const t = rt.target ?? 'both'
  return t === 'both' || t === `display${display}`
}

export interface OutputState {
  blank: boolean
  /** Live text slide (null = nothing on screen) */
  slide: { text: string; image?: string } | null
  /** Sides of a non-16:9 slide picture (4:3 deck page) */
  imageFill: ImageFill
  itemType: ItemType | null
  background: SlideBackground
  textStyle: TextStyle
  /** Live media (image / video / pdf) instead of a slide */
  media: { url: string; type: 'image' | 'video' | 'pdf' } | null
  /** Video sync: output windows follow the operator's master player (muted) */
  video: { playing: boolean; currentTime: number; loop: boolean } | null
  runningText: RunningText | null
  /** Per output chroma key: colour (null = off), which item types it keys, and whether keyed text goes to the bottom */
  key: {
    display1: ChromaKeyState
    display2: ChromaKeyState
  }
  display2: AppSettings['display2']
  display2Mode: AppSettings['output']['display2']['mode']
  lowSpec: boolean
  /** Props switched on (empty = none — the output looks exactly as without props) */
  props: PropDef[]
  /** Which outputs show props (Settings → Output → Props) */
  propsOn: { display1: boolean; display2: boolean }
  /** Clear Background: the background layer is off (black / the output's key colour), text stays */
  clearBg: boolean
  /** The Blank button is on (`blank` is also true while nothing is live) — hides the timer; props and running text stay */
  hardBlank: boolean
  /** Stage timer the operator also shows to the congregation (null = none — the default) */
  timer: StageTimer | null
  /** Video Lirik on air: the transparent video replaces the slide text (null = normal text) */
  lyricVideo?: LyricShow | null
  /** Bumper while nothing is live and Blank is off (null = none / something is live) */
  bumper?: { url: string; kind: 'image' | 'video'; display1: boolean; display2: boolean } | null
}

export interface ChromaKeyState { color: string | null; for: ChromaTarget; subtitle: boolean; subtitleSize: number }

export type OutputMessage =
  | { type: 'state'; state: OutputState }
  | { type: 'request-state' }       // a newly opened output window asks for the current state

export function openOutputChannel(): BroadcastChannel | null {
  return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(OUTPUT_CHANNEL)
}
