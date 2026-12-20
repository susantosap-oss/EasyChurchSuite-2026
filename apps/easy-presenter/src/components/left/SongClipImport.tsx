'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  clipKey, clipNumberOf, clipParts, compareClipName, isClips, type LyricClip, type LyricVideo,
} from '@/lib/lyricVideo'

interface MediaEntry {
  file: string; name: string; url: string; alpha?: boolean
  job?: { state: string; progress: number; target: string; error?: string } | null
  clip?: { hold: number; duration: number } | null
}

const toClip = (f: MediaEntry): LyricClip => {
  const duration = f.clip?.duration ?? 0
  return { file: f.file, url: f.url, name: f.name, duration, hold: f.clip?.hold ?? duration }
}
const byName = (a: LyricClip, b: LyricClip) => compareClipName(a.name, b.name)

/**
 * Video Lirik clips of the song being edited: which clip each slide plays (1 file = 1 slide, as in
 * ProPresenter), the clips to choose from, and MOV files still converting.
 */
export function useSongClips(initial: LyricVideo | null) {
  const initialMap = useMemo(() => {
    const m: Record<number, LyricClip[]> = {}
    if (isClips(initial)) for (const k of Object.keys(initial!.clips ?? {})) m[+k] = clipParts(initial, +k)
    return m
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [clipMap, setClipMap] = useState<Record<number, LyricClip[]>>(initialMap)
  const [pool, setPool] = useState<LyricClip[]>(() => {
    const seen = new Map<string, LyricClip>()
    for (const parts of Object.values(initialMap)) for (const c of parts) seen.set(c.file, c)
    return [...seen.values()].sort(byName)
  })
  /** Uploaded MOVs being converted: target file → slide it goes to (0 = only to the list) */
  const [pending, setPending] = useState<{ target: string; name: string; slot: number }[]>([])
  const [progress, setProgress] = useState<Record<string, number>>({})
  const [errors, setErrors] = useState<string[]>([])
  const [media, setMedia] = useState<MediaEntry[]>([])

  const sig = (m: Record<number, LyricClip[]>) =>
    JSON.stringify(Object.keys(m).sort((a, b) => +a - +b).filter(k => m[+k]!.length).map(k => [k, m[+k]!.map(c => c.file)]))
  const changed = sig(clipMap) !== sig(initialMap)

  const addToPool = useCallback((clips: LyricClip[]) => {
    setPool(prev => {
      const map = new Map(prev.map(c => [c.file, c]))
      for (const c of clips) map.set(c.file, c)
      return [...map.values()].sort(byName)
    })
  }, [])

  const setSlideClip = useCallback((n: number, file: string) => {
    setClipMap(prev => {
      const next = { ...prev }
      const clip = file ? pool.find(c => c.file === file) : undefined
      if (clip) next[n] = [clip]; else delete next[n]
      return next
    })
  }, [pool])

  const loadMedia = useCallback(async () => {
    const d = await fetch('/api/media/').then(r => r.json() as Promise<{ files?: MediaEntry[] }>).catch(() => ({ files: [] }))
    const files = d.files ?? []
    setMedia(files)
    return files
  }, [])
  useEffect(() => { void loadMedia() }, [loadMedia])

  // Follow the conversions: a finished one joins the list (and its slide)
  useEffect(() => {
    if (!pending.length) return
    const t = setInterval(async () => {
      const files = await loadMedia()
      const done: { clip: LyricClip; slot: number }[] = []
      const failed: string[] = []
      const prog: Record<string, number> = {}
      for (const p of pending) {
        const ready = files.find(f => f.file === p.target && f.alpha)
        const job = files.find(f => f.job?.target === p.target)?.job
        if (ready && (!job || job.state === 'done')) done.push({ clip: toClip(ready), slot: p.slot })
        else if (job?.state === 'error') failed.push(`${p.name}: gagal dikonversi${job.error ? ` (${job.error})` : ''}`)
        else prog[p.target] = job?.progress ?? 0
      }
      setProgress(prog)
      if (!done.length && !failed.length) return
      const gone = new Set([...done.map(d => d.clip.file), ...pending.filter(p => failed.some(f => f.startsWith(p.name))).map(p => p.target)])
      setPending(prev => prev.filter(p => !gone.has(p.target)))
      if (failed.length) setErrors(e => [...e, ...failed])
      addToPool(done.map(d => d.clip))
      setClipMap(prev => {
        const next = { ...prev }
        for (const d of done) if (d.slot) next[d.slot] = [d.clip]
        return next
      })
    }, 1500)
    return () => clearInterval(t)
  }, [pending, loadMedia, addToPool])

  /**
   * Upload MOV files (any order — they are sorted by name). `fill` true = they become the song's slides,
   * one each in that order; false = they only join the list to pick from.
   */
  const importFiles = useCallback(async (list: File[], fill: (names: string[]) => boolean) => {
    const files = [...list].sort((a, b) => compareClipName(a.name, b.name))
    if (!files.length) return
    setErrors([])
    const slots = fill(files.map(f => f.name))
    for (let i = 0; i < files.length; i++) {
      const f = files[i]!
      const slot = slots ? i + 1 : 0
      try {
        const res = await fetch(`/api/media/?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f })
        const d = await res.json() as MediaEntry & { error?: string }
        if (!res.ok || d.error) throw new Error(d.error ?? 'upload gagal')
        if (d.job?.target?.endsWith('.alpha.webm')) {
          setPending(prev => [...prev, { target: d.job!.target, name: f.name, slot }])
        } else if (d.alpha) {
          const clip = toClip(d)
          addToPool([clip])
          if (slot) setClipMap(prev => ({ ...prev, [slot]: [clip] }))
        } else {
          setErrors(e => [...e, `${f.name}: tidak transparan — export ProRes 4444 dengan RGB + Alpha`])
        }
      } catch (err) {
        setErrors(e => [...e, `${f.name}: ${err instanceof Error ? err.message : 'upload gagal'}`])
      }
    }
  }, [addToPool])

  /** Lyric clip sets already in Pustaka → Media, by name prefix ("GL_") */
  const sets = useMemo(() => {
    const m = new Map<string, LyricClip[]>()
    for (const f of media) {
      if (!f.alpha) continue
      const prefix = clipNumberOf(f.name)?.prefix ?? ''
      const list = m.get(prefix) ?? []
      // newest upload of a clip wins (the list is newest first)
      if (!list.some(c => clipKey(c.name) === clipKey(f.name))) list.push(toClip(f))
      m.set(prefix, list)
    }
    return [...m].map(([prefix, clips]) => ({ prefix, clips: clips.sort(byName) })).sort((a, b) => a.prefix.localeCompare(b.prefix))
  }, [media])

  // The song's own set (GL_…) is always there to choose from — also clips no slide uses now
  useEffect(() => {
    const prefixes = new Set(pool.map(c => clipNumberOf(c.name)?.prefix ?? ''))
    const more = sets.filter(st => prefixes.has(st.prefix)).flatMap(st => st.clips)
      .filter(c => !pool.some(p => p.file === c.file || clipKey(p.name) === clipKey(c.name)))
    if (more.length) addToPool(more)
  }, [sets, pool, addToPool])

  /** A set from Media: becomes the slides (lyrics empty) or joins the list */
  const useSet = useCallback((prefix: string, fill: (names: string[]) => boolean) => {
    const set = sets.find(s => s.prefix === prefix)
    if (!set) return
    addToPool(set.clips)
    if (fill(set.clips.map(c => c.name))) setClipMap(Object.fromEntries(set.clips.map((c, i) => [i + 1, [c]])))
  }, [sets, addToPool])

  const clearAll = useCallback(() => setClipMap({}), [])

  return { clipMap, pool, pending, progress, errors, changed, sets, setSlideClip, importFiles, useSet, clearAll }
}

export type SongClips = ReturnType<typeof useSongClips>

/** "🎬 Video Lirik" strip of the song editor's preview: import MOVs, or take a set from Media */
export function SongClipImport({ state, slideCount, onImported }: {
  state: SongClips; slideCount: number
  /** The files' names, sorted; return true when they became the slides (lyrics were empty) */
  onImported: (names: string[]) => boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const withVideo = Object.values(state.clipMap).filter(v => v.length).length
  const converting = state.pending.length
  const pct = converting
    ? Math.round(state.pending.reduce((n, p) => n + (state.progress[p.target] ?? 0), 0) / converting * 100) : 0

  return (
    <div className="mb-1.5 px-2 py-1.5 rounded-lg" style={{ background: '#140f24', border: '1px solid #4c1d95' }}>
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#c4b5fd' }}>🎬 Video Lirik</span>
        <input ref={input} type="file" multiple accept=".mov,.webm,.mp4,video/*" className="hidden"
          onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ''; void state.importFiles(f, onImported) }} />
        <button onClick={() => input.current?.click()} className="text-[10px] px-2 py-0.5 rounded font-semibold"
          style={{ background: '#7c3aed', color: '#fff' }}
          title="MOV transparan dari After Effects (ProRes 4444, RGB + Alpha). Lirik kosong = 1 file jadi 1 slide, urut nama file">
          + Import MOV</button>
        {state.sets.length > 0 && (
          <select value="" onChange={e => { if (e.target.value) state.useSet(e.target.value.slice(1), onImported) }}
            className="text-[10px] px-1 py-0.5 rounded max-w-[200px]"
            style={{ background: '#1e2535', color: '#e2e8f0', border: '1px solid #2a3347' }}
            title="Klip yang sudah ada di Pustaka → Media">
            <option value="">Ambil dari Media…</option>
            {state.sets.map(s => <option key={s.prefix} value={`=${s.prefix}`}>{s.prefix || '(tanpa prefix)'} · {s.clips.length} file</option>)}
          </select>
        )}
        {converting > 0 && (
          <span className="text-[10px]" style={{ color: '#fbbf24' }}>⏳ mengonversi {converting} file… {pct}%</span>
        )}
        <div className="flex-1" />
        {(withVideo > 0 || state.pool.length > 0) && (
          <span className="text-[10px]" style={{ color: withVideo === slideCount && slideCount ? '#86efac' : '#94a3b8' }}>
            {withVideo}/{slideCount} slide punya video
          </span>
        )}
        {withVideo > 0 && (
          <button onClick={state.clearAll} className="text-[10px] px-1.5 py-0.5 rounded"
            style={{ background: '#1e2535', color: '#fca5a5', border: '1px solid #2a3347' }}>Lepas semua</button>
        )}
      </div>
      {state.pool.length === 0 && converting === 0 && (
        <div className="text-[10px] mt-1" style={{ color: '#64748b' }}>
          Lirik dikosongkan + Import MOV = tiap file jadi 1 slide (urut nama file). Sudah ada lirik = pilih video di bawah tiap slide.
        </div>
      )}
      {state.errors.map((e, i) => <div key={i} className="text-[10px] mt-1" style={{ color: '#fca5a5' }}>⚠ {e}</div>)}
    </div>
  )
}
