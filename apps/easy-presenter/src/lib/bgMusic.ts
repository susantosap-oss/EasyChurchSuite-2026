'use client'

// Background music: one song (MP3 / WAV from the media library) playing on the operator PC while slides
// change freely. A single <audio> for the whole page, so it keeps playing when the Pustaka tab changes.
// Nothing here reaches the output window.

import { useSyncExternalStore } from 'react'

export interface BgMusicState {
  /** Media library file id ('' = nothing loaded) */
  file: string
  name: string
  url: string
  playing: boolean
  currentTime: number
  duration: number
  volume: number
  loop: boolean
  /** Fading out before a stop */
  fading: boolean
}

const EMPTY: BgMusicState = { file: '', name: '', url: '', playing: false, currentTime: 0, duration: 0, volume: 0.8, loop: false, fading: false }

let state: BgMusicState = EMPTY
const listeners = new Set<() => void>()
let audio: HTMLAudioElement | null = null
let fadeTimer: ReturnType<typeof setInterval> | null = null

function set(patch: Partial<BgMusicState>) {
  state = { ...state, ...patch }
  listeners.forEach(l => l())
}

function el(): HTMLAudioElement {
  if (audio) return audio
  const a = new Audio()
  a.preload = 'auto'
  // Position at most ~4×/s (timeupdate) — cheap on low-spec PCs
  a.addEventListener('timeupdate', () => set({ currentTime: a.currentTime }))
  a.addEventListener('loadedmetadata', () => set({ duration: Number.isFinite(a.duration) ? a.duration : 0 }))
  a.addEventListener('play', () => set({ playing: true }))
  a.addEventListener('pause', () => set({ playing: false }))
  a.addEventListener('ended', () => set({ playing: false, currentTime: 0 }))
  audio = a
  return a
}

function stopFade() {
  if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null }
  if (audio) audio.volume = state.volume
  if (state.fading) set({ fading: false })
}

/** Load a song and play it from the start (the same song: just play / resume) */
export function playBgMusic(file: { id: string; name: string; url: string }) {
  const a = el()
  stopFade()
  if (state.file !== file.id) {
    a.src = file.url
    a.currentTime = 0
    set({ file: file.id, name: file.name, url: file.url, currentTime: 0, duration: 0 })
  }
  a.volume = state.volume
  a.loop = state.loop
  void a.play().catch(() => set({ playing: false }))
}

export function toggleBgMusic() {
  const a = audio
  if (!a || !state.file) return
  stopFade()
  if (a.paused) void a.play().catch(() => {})
  else a.pause()
}

export function seekBgMusic(time: number) {
  if (!audio || !state.file) return
  audio.currentTime = Math.max(0, Math.min(time, state.duration || time))
  set({ currentTime: audio.currentTime })
}

export function setBgMusicVolume(volume: number) {
  set({ volume })
  if (audio && !state.fading) audio.volume = volume
}

export function setBgMusicLoop(loop: boolean) {
  set({ loop })
  if (audio) audio.loop = loop
}

/** Stop and unload (with a fade-out of `ms` while playing) */
export function stopBgMusic(ms = 0) {
  const a = audio
  if (!a || !state.file) return
  const finish = () => {
    if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null }
    a.pause()
    a.removeAttribute('src')
    a.load()
    a.volume = state.volume
    set({ ...EMPTY, volume: state.volume, loop: state.loop })
  }
  if (!ms || a.paused) { finish(); return }
  if (state.fading) return
  set({ fading: true })
  const from = a.volume, steps = Math.max(1, Math.round(ms / 50))
  let i = 0
  fadeTimer = setInterval(() => {
    i++
    a.volume = Math.max(0, from * (1 - i / steps))
    if (i >= steps) finish()
  }, 50)
}

/** The library dropped this file: stop it if it is the one loaded */
export function forgetBgMusic(fileId: string) {
  if (state.file === fileId) stopBgMusic()
}

export function useBgMusic(): BgMusicState {
  return useSyncExternalStore(
    l => { listeners.add(l); return () => { listeners.delete(l) } },
    () => state,
    () => EMPTY,
  )
}
