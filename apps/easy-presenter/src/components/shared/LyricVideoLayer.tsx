'use client'

import { useEffect, useRef, useState } from 'react'
import { OUT_FADE, playTime, type LyricPlay, type LyricShow } from '@/lib/lyricVideo'

const DRIFT = 0.12  // s — re-seek when the video is further than this from where it should be

/**
 * Transparent lyric video over the background. Follows `play` with the PC clock (same in every window),
 * holds on the segment's last frame. Muted: the band plays live.
 */
export function LyricVideoLayer({ play, zIndex = 5, hidden = false, fadeOut = false }: {
  play: LyricPlay; zIndex?: number; hidden?: boolean
  /** Fade away now (a clip left before its hold point) */
  fadeOut?: boolean
}) {
  const ref = useRef<HTMLVideoElement>(null)
  // fade starts one frame after the switch, so the transition runs
  const [gone, setGone] = useState(false)
  useEffect(() => {
    if (!fadeOut) { setGone(false); return }
    const r = requestAnimationFrame(() => setGone(true))
    return () => cancelAnimationFrame(r)
  }, [fadeOut])
  const playRef = useRef(play)
  playRef.current = play

  useEffect(() => {
    const v = ref.current
    if (!v) return
    let stop = false
    const tick = () => {
      if (stop) return
      const p = playRef.current
      const want = playTime(p)
      const holding = p.stopAt != null && want >= p.stopAt
      const run = p.playing && !holding && !(v.duration && want >= v.duration)
      if (v.readyState >= 1 && Math.abs(v.currentTime - want) > (run ? DRIFT : 0.02)) v.currentTime = want
      if (run && v.paused) v.play().catch(() => {})
      if (!run && !v.paused) v.pause()
    }
    tick()
    const t = setInterval(tick, 100)
    v.addEventListener('loadedmetadata', tick)
    return () => { stop = true; clearInterval(t); v.removeEventListener('loadedmetadata', tick) }
  }, [play.url])

  // React to commands right away (not only on the next tick)
  useEffect(() => {
    const v = ref.current
    if (!v || v.readyState < 1) return
    const want = playTime(play)
    if (Math.abs(v.currentTime - want) > 0.02) v.currentTime = want
  // the command itself, not a new object with the same values (the preview re-renders often)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play.url, play.base, play.at, play.playing, play.stopAt])

  return (
    <video ref={ref} src={play.url} muted playsInline preload="auto"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', zIndex, pointerEvents: 'none',
        opacity: hidden || gone ? 0 : 1, transition: fadeOut ? `opacity ${OUT_FADE}s ease-out` : undefined }} />
  )
}

/**
 * Everything a lyric video shows: the current clip / song video, the clip leaving (Per slide overlap), and the
 * next clip loaded ahead (hidden). Keyed by URL and kept in a fixed order, so a clip keeps its own <video>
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
