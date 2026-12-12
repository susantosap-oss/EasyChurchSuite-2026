// Stage display (the monitor / TV facing the pulpit): what the operator window sends to it.
// The stage page itself is plain HTML served by the remote server (electron/stagePage.ts) — the
// same page runs in the Stage output window (Display 3 / Display 2 mode Stage) and in any browser
// on the church network. No React here.

/** Clock / countdown shown on the Stage (and optionally on the congregation's outputs) */
export type TimerMode = 'until' | 'duration' | 'stopwatch'

export interface StageTimer {
  mode: TimerMode
  /** Shown above the time, e.g. "Ibadah mulai", "Khotbah" */
  label: string
  /** until: target clock time "HH:MM" (today; tomorrow when it already passed more than 12 hours ago) */
  until: string
  /** duration: length of the countdown */
  durationMs: number
  running: boolean
  /** Epoch ms when the timer last started running (null while paused / reset) */
  startedAt: number | null
  /** Time already run before startedAt (pause / resume) */
  accumulatedMs: number
  /** Also on Display 1 / 2 (the congregation) — default: Stage only */
  showOnOutput: boolean
}

export const DEFAULT_TIMER: StageTimer = {
  mode: 'duration', label: '', until: '09:00', durationMs: 30 * 60_000,
  running: false, startedAt: null, accumulatedMs: 0, showOnOutput: false,
}

/** Under this much time left a countdown turns yellow */
export const TIMER_WARN_MS = 2 * 60_000

export interface TimerReading {
  /** Countdown: time left (negative once over). Stopwatch: time elapsed */
  ms: number
  state: 'normal' | 'warn' | 'over'
}

function untilTarget(until: string, now: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(until.trim())
  const d = new Date(now)
  d.setHours(m ? Number(m[1]) : 0, m ? Number(m[2]) : 0, 0, 0)
  // "09:00" set at 20:00 the evening before means tomorrow morning
  if (d.getTime() < now - 12 * 3600_000) d.setDate(d.getDate() + 1)
  return d.getTime()
}

export function timerElapsed(t: StageTimer, now: number): number {
  return t.accumulatedMs + (t.running && t.startedAt != null ? Math.max(0, now - t.startedAt) : 0)
}

export function readTimer(t: StageTimer, now: number): TimerReading {
  if (t.mode === 'stopwatch') return { ms: timerElapsed(t, now), state: 'normal' }
  const ms = t.mode === 'until' ? untilTarget(t.until, now) - now : t.durationMs - timerElapsed(t, now)
  return { ms, state: ms < 0 ? 'over' : ms < TIMER_WARN_MS ? 'warn' : 'normal' }
}

/** 1:05:09 · 05:09 · -00:42 (a countdown that ran over shows minus) */
export function formatTimer(ms: number): string {
  const neg = ms < 0
  // Countdowns round up (the last second shows 00:01, not 00:00); overtime counts up from 00:00
  const total = neg ? Math.floor(-ms / 1000) : Math.ceil(ms / 1000)
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60
  const p = (n: number) => String(n).padStart(2, '0')
  return `${neg ? '-' : ''}${h ? `${h}:${p(m)}` : p(m)}:${p(s)}`
}

/** Timer controls — the same actions from the operator window and the Operator phone */
export type TimerAction =
  | { action: 'start' | 'pause' | 'reset' }
  | { action: 'set'; mode?: TimerMode; label?: string; until?: string; minutes?: number; showOnOutput?: boolean }
  | { action: 'off' }

export function applyTimerAction(t: StageTimer | null, a: TimerAction, now: number): StageTimer | null {
  const cur = t ?? DEFAULT_TIMER
  switch (a?.action) {
    case 'off':   return null
    case 'start': return cur.running ? cur : { ...cur, running: true, startedAt: now }
    case 'pause': return cur.running ? { ...cur, running: false, startedAt: null, accumulatedMs: timerElapsed(cur, now) } : cur
    case 'reset': return { ...cur, running: false, startedAt: null, accumulatedMs: 0 }
    case 'set': {
      const next: StageTimer = { ...cur }
      if (a.mode && a.mode !== cur.mode) Object.assign(next, { mode: a.mode, running: false, startedAt: null, accumulatedMs: 0 })
      if (a.label !== undefined) next.label = a.label.slice(0, 60)
      if (a.until !== undefined && /^\d{1,2}:\d{2}$/.test(a.until)) next.until = a.until
      if (a.minutes !== undefined && Number.isFinite(a.minutes) && a.minutes > 0) {
        // A new length restarts the countdown from the top (still running if it was)
        Object.assign(next, { durationMs: Math.round(Math.min(a.minutes, 600) * 60_000), accumulatedMs: 0, startedAt: next.running ? now : null })
      }
      if (a.showOnOutput !== undefined) next.showOnOutput = a.showOnOutput
      // Counting down to a clock time always runs
      if (next.mode === 'until') Object.assign(next, { running: true, startedAt: next.startedAt ?? now })
      return next
    }
    default: return t   // unknown action (e.g. an older phone page): no change
  }
}

/** Message to the stage: big banner until the operator clears it */
export interface StageMessage {
  /** Changes on every send, so the same text sent again blinks again */
  id: number
  text: string
  flash: boolean
}

export const STAGE_MESSAGE_PRESETS = ['Ulang Chorus', 'Satu kali lagi', 'Pendek saja', 'Waktu habis']

export interface StageSlide {
  /** Song group / slide label ("Chorus", "Verse 2"), verse reference for Bible verses */
  label: string
  /** Group colour as in the slide grid (hex) */
  color: string
  text: string
  /** Bible verse: the reference above the text */
  reference?: string
  /** Presentation page / image: picture URL on the app server (/api/…) */
  image?: string
}

/** Stage layout (Settings → Output → Stage) */
export interface StageLayout {
  /** Live text size multiplier (auto-fit still shrinks long slides) */
  fontScale: number
  showNext: boolean
  showClock: boolean
  showTimer: boolean
  /** Live / next item of the Urutan Ibadah at the bottom */
  showItems: boolean
}

export const DEFAULT_STAGE_LAYOUT: StageLayout = { fontScale: 1, showNext: true, showClock: true, showTimer: true, showItems: true }

export interface StageSnapshot {
  /** PC clock when sent — browsers on other devices correct their own clock with it */
  now: number
  /** Go Live is on (false = standby, nothing on air) */
  onAir: boolean
  /** The Blank button is on — live / next stay empty */
  blank: boolean
  live: StageSlide | null
  next: StageSlide | null
  /** Titles in the Urutan Ibadah */
  liveItem: string | null
  nextItem: string | null
  timer: StageTimer | null
  message: StageMessage | null
  layout: StageLayout
  lowSpec: boolean
}
