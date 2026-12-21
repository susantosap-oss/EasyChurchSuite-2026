'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { OUT_FADE, playTime, type LyricPlay, type LyricShow } from '@/lib/lyricVideo'
import { loadStack, StackStream, acquireGlCanvas, releaseGlCanvas, drawGlCanvas, uploadFrame, type StackClip, type GlCanvas } from '@/lib/stackVideo'

// Smoothness first: a clip always plays at normal speed. A video needs a moment to start, so it runs a bit
// behind the PC clock; that start lag is measured once and accepted (no speeding up to catch the clock: 1.08×
// on a 60 Hz screen gave an uneven frame rhythm). Only a big gap (window reloaded, PC stalled) gets a seek.
const SEEK_DRIFT = 0.6   // s
const MAX_LAG    = 1     // s — start lag accepted at most

type LayerProps = {
  play: LyricPlay; zIndex?: number; hidden?: boolean
  /** Fade away now (a clip left before its hold point) */
  fadeOut?: boolean
}

/**
 * Transparent lyric video over the background. Follows `play` with the PC clock (same in every window),
 * holds on the segment's last frame. Muted: the band plays live.
 * Plays the clip's stacked H.264 stream (GPU decode, one frame per 2 refreshes) when it has one, else the webm.
 */
export function LyricVideoLayer({ play, zIndex = 5, hidden = false, fadeOut = false }: LayerProps) {
  // fade starts one frame after the switch, so the transition runs
  const [gone, setGone] = useState(false)
  useEffect(() => {
    if (!fadeOut) { setGone(false); return }
    const r = requestAnimationFrame(() => setGone(true))
    return () => cancelAnimationFrame(r)
  }, [fadeOut])

  // undefined = still looking for the stacked stream; null = none → the old <video> path
  const [clip, setClip] = useState<StackClip | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    setClip(undefined); setFailed(false)
    loadStack(play.url).then(c => { if (alive) setClip(c) }, () => { if (alive) setClip(null) })
    return () => { alive = false }
  }, [play.url])

  const style: CSSProperties = {
    position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex, pointerEvents: 'none',
    opacity: hidden || gone ? 0 : 1, transition: fadeOut ? `opacity ${OUT_FADE}s ease-out` : undefined,
  }
  if (clip === undefined) return null
  if (clip && !failed) return <StackVideoCanvas clip={clip} play={play} fadeOut={fadeOut} keepWarm={hidden} style={style} onFail={() => setFailed(true)} />
  return <LegacyLyricVideo play={play} fadeOut={fadeOut} style={style} />
}

/**
 * The output player: decodes with WebCodecs (StackStream) and draws with WebGL, one new frame per 2 screen refreshes
 * at 30 fps on 60 Hz — counted in refreshes, not read off a clock, so the rhythm stays even on every display.
 */
function StackVideoCanvas({ clip, play, fadeOut, keepWarm, style, onFail }: {
  clip: StackClip; play: LyricPlay; fadeOut: boolean
  /** The next clip, loaded ahead: keep its decoder open so it starts at once */
  keepWarm: boolean
  style: CSSProperties; onFail: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const playRef = useRef(play)
  playRef.current = play
  const fadeRef = useRef(fadeOut)
  fadeRef.current = fadeOut
  const warmRef = useRef(keepWarm)
  warmRef.current = keepWarm
  const failRef = useRef(onFail)
  failRef.current = onFail

  useEffect(() => {
    const box = ref.current
    if (!box) return
    const stream = new StackStream(clip, () => failRef.current())
    const fps = clip.fps, last = stream.last

    // ── WebGL: a pooled canvas (a new context would stall the page) ──
    let glc: GlCanvas | null = acquireGlCanvas()
    if (!glc) { failRef.current(); return }
    box.appendChild(glc.canvas)
    let dirty = true
    const resize = () => {
      if (!glc) return
      const c = glc.canvas
      const w = Math.max(1, Math.round(box.clientWidth * devicePixelRatio)), h = Math.max(1, Math.round(box.clientHeight * devicePixelRatio))
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; dirty = true }
    }
    const ro = new ResizeObserver(resize); ro.observe(box); resize()

    // ── timing: counted in screen refreshes ──
    let raf = 0, lastNow = 0, period = 1000 / 60
    let cmd = '', pos = 0, started = false, lag = 0, idleSince = 0
    const step = (now: number) => {
      raf = requestAnimationFrame(step)
      // never take the output down: any trouble → this clip goes back to the <video> player
      try { frame(now) } catch (e) { cancelAnimationFrame(raf); console.error('Video Lirik player', e); failRef.current() }
    }
    const frame = (now: number) => {
      const dt = lastNow ? now - lastNow : period
      lastNow = now
      if (dt > 4 && dt < 40) period += (dt - period) * 0.05            // refresh period of this screen
      const ticks = Math.max(1, Math.round(dt / period))
      let perTick = fps * period / 1000                                // 0.5 at 30 fps on 60 Hz
      for (const r of [0.5, 1, 0.25]) if (Math.abs(perTick - r) < r * 0.02) perTick = r

      const p = playRef.current
      const raw = playTime({ ...p, stopAt: null }) * fps                // where the clock says (frames, uncapped)
      const stopF = Math.min(last, p.stopAt != null ? Math.round(p.stopAt * fps) : last)
      const key = `${p.url}|${p.base}|${p.at}|${p.playing}|${p.stopAt}`
      if (key !== cmd) {
        cmd = key; started = false
        // a fresh start plays from its first frame (the lag is accepted); a window joining late goes where the clock is
        const from = p.base * fps
        pos = Math.max(0, Math.min(last, p.playing && raw - from < 0.25 * fps ? Math.round(from) : Math.round(raw)))
      }
      if (fadeRef.current) {
        // frozen where it is while it fades away
      } else if (!p.playing) {
        pos = Math.max(0, Math.min(last, Math.round(raw)))
      } else if (started) {
        pos += ticks * perTick
        const want = raw - lag
        if (Math.abs(want - pos) > SEEK_DRIFT * fps) pos = want        // far off (PC stalled): jump
        pos = Math.max(0, Math.min(pos, stopF))
      }
      const target = Math.max(0, Math.min(last, Math.floor(pos + 1e-6)))

      if (!fadeRef.current || stream.shown < 0) {
        const fr = stream.take(target)
        if (fr) {
          try { if (glc && !glc.gl.isContextLost()) { uploadFrame(glc, fr); dirty = true } } finally { fr.close() }
        }
      }
      if (!started && stream.shown === target) { started = true; lag = Math.max(0, Math.min(MAX_LAG * fps, raw - pos)) }
      if (glc?.gl.isContextLost()) {
        // GPU reset: a fresh canvas, and the frame uploaded again
        releaseGlCanvas(glc); glc = acquireGlCanvas()
        if (!glc) throw new Error('WebGL tidak tersedia')
        box.appendChild(glc.canvas); resize(); stream.shown = -1
      }
      if (dirty && glc) { drawGlCanvas(glc); dirty = false }

      // paused / fading with its frame up: free the decoder after a while. Not the clip loaded ahead, and not a
      // clip holding at its marker (▶ Lanjut would wait for a decode from the last key frame)
      const still = fadeRef.current || !p.playing
      if (still && stream.shown === target && !warmRef.current) {
        if (!idleSince) idleSince = now
        else if (now - idleSince > 1500 && stream.open) stream.close()
      } else idleSince = 0
    }
    raf = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); stream.close()
      if (glc) releaseGlCanvas(glc)
    }
  }, [clip])

  return <div ref={ref} style={style} />
}

/** The webm in a <video> (clips without a stacked stream yet, or a PC without WebCodecs) */
function LegacyLyricVideo({ play, fadeOut, style }: { play: LyricPlay; fadeOut: boolean; style: CSSProperties }) {
  const ref = useRef<HTMLVideoElement>(null)
  const playRef = useRef(play)
  playRef.current = play
  // fading away (left before its hold): freeze where it is — a seek now would stall the switch
  const fadeRef = useRef(fadeOut)
  fadeRef.current = fadeOut

  useEffect(() => {
    const v = ref.current
    if (!v) return
    let stop = false
    let hold: ReturnType<typeof setTimeout> | undefined
    // start lag of the current command (null = not started moving yet)
    let cmd = '', lag: number | null = null
    const tick = () => {
      if (stop) return
      const p = playRef.current
      const key = `${p.url}|${p.base}|${p.at}|${p.playing}|${p.stopAt}`
      if (key !== cmd) { cmd = key; lag = null }
      // clock time NOT capped at stopAt (capped minus the lag would never reach the hold point)
      const raw = playTime({ ...p, stopAt: null })
      // started moving: accept how far behind the clock it is
      if (p.playing && lag == null && !v.paused && !v.seeking && v.currentTime > p.base + 0.01) {
        lag = Math.max(0, Math.min(MAX_LAG, raw - v.currentTime))
      }
      const want = p.playing ? Math.max(p.base, raw - (lag ?? 0)) : raw
      const holding = p.stopAt != null && want >= p.stopAt
      const run = p.playing && !holding && !(v.duration && want >= v.duration)
      if (v.readyState >= 1 && !v.seeking) {
        if (v.playbackRate !== 1) v.playbackRate = 1
        const drift = want - v.currentTime   // > 0: video is behind
        if (!run && fadeRef.current) {
          // frozen in place while it fades
        } else if (!run) {
          // where it should stand still: the hold point, the clip's end, or the paused position
          const still = holding ? p.stopAt! : v.duration ? Math.min(want, v.duration) : want
          if (Math.abs(still - v.currentTime) > 0.02) v.currentTime = still
        } else if (Math.abs(drift) > (lag == null ? MAX_LAG : SEEK_DRIFT)) {
          v.currentTime = want
        }
      }
      if (run && v.paused) v.play().catch(() => {})
      if (!run && !v.paused) v.pause()
      // Stop right at the hold point (the 100 ms tick would run past it and then jump back)
      clearTimeout(hold)
      if (run && p.stopAt != null && p.stopAt - want < 0.12) hold = setTimeout(tick, Math.max(0, (p.stopAt - want) * 1000))
    }
    tick()
    const t = setInterval(tick, 100)
    v.addEventListener('loadedmetadata', tick)
    return () => { stop = true; clearInterval(t); clearTimeout(hold); v.removeEventListener('loadedmetadata', tick) }
  }, [play.url])

  // React to commands right away (not only on the next tick)
  useEffect(() => {
    const v = ref.current
    if (!v || v.readyState < 1 || fadeOut) return
    const want = playTime(play)
    // Playing on from a hold (next marker is 1 frame ahead): no seek
    if (Math.abs(v.currentTime - want) > (play.playing ? 0.15 : 0.02)) v.currentTime = want
  // the command itself, not a new object with the same values (the preview re-renders often)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play.url, play.base, play.at, play.playing, play.stopAt, fadeOut])

  return (
    <video ref={ref} src={play.url} muted playsInline preload="auto" style={{ ...style, objectFit: 'contain' }} />
  )
}

/**
 * Everything a lyric video shows: the current clip / song video, the clip leaving (Per slide overlap), and the
 * next clip loaded ahead (hidden). Keyed by URL and kept in a fixed order, so a clip keeps its own player
 * when it goes from "next" to "current" to "leaving" — no reload, no flash.
 */
export function LyricShowLayers({ show }: { show: LyricShow }) {
  const layers: { key: string; play: LyricPlay; z: number; hidden?: boolean; fade?: boolean }[] = []
  if (show.out) {
    const o = show.out
    layers.push({ key: `o:${o.url}`, play: { url: o.url, playing: !o.fade, base: o.from, at: o.at, stopAt: o.end }, z: 5, fade: o.fade })
  }
  if (show.play) layers.push({ key: `p:${show.play.url}`, play: show.play, z: 6 })
  if (show.next && show.next !== show.play?.url && show.next !== show.out?.url) {
    layers.push({ key: `p:${show.next}`, play: { url: show.next, playing: false, base: 0, at: 0, stopAt: null }, z: 4, hidden: true })
  }
  // Same clip leaving and entering (a repeated slide): two separate players
  const keyOf = (l: typeof layers[number]) => (l.key.startsWith('o:') && show.play?.url === l.play.url ? l.key : `v:${l.play.url}`)
  return (
    <>
      {layers.sort((a, b) => keyOf(a).localeCompare(keyOf(b))).map(l => (
        <LyricVideoLayer key={keyOf(l)} play={l.play} zIndex={l.z} hidden={l.hidden} fadeOut={l.fade} />
      ))}
    </>
  )
}
