'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ServiceItem } from '../types'
import { playSlides, sourceSlideId } from '@/lib/arrangement'
import {
  clipKey, clipNumberOf, clipParts, clipTitle, compareClipName, formatTime, isClips, playTime, type LyricClip, type LyricPlay, type LyricVideo, type LyricVideoMode,
} from '@/lib/lyricVideo'

interface MediaEntry {
  file: string; name: string; url: string; kind: string; alpha?: boolean
  job?: { state: string; progress: number; target: string; error?: string } | null
  clip?: { hold: number; duration: number } | null
}

const fileNo = (name: string) => clipNumberOf(name)?.n ?? 999

/** Lyric clips grouped by their name prefix ("GL_6_Bridge…" → set "GL_"), in the team's file order */
function clipSets(files: MediaEntry[]): { prefix: string; files: LyricClip[] }[] {
  const sets = new Map<string, LyricClip[]>()
  for (const f of files) {
    const num = clipNumberOf(f.name)
    if (!num) continue
    const list = sets.get(num.prefix) ?? []
    const duration = f.clip?.duration ?? 0
    // same name uploaded twice: the newest stays (list is newest first)
    if (!list.some(p => clipKey(p.name) === clipKey(f.name))) list.push({ file: f.file, url: f.url, name: f.name, duration, hold: f.clip?.hold ?? duration })
    sets.set(num.prefix, list)
  }
  for (const list of sets.values()) list.sort((a, b) => compareClipName(a.name, b.name))
  return Array.from(sets, ([prefix, files]) => ({ prefix, files })).sort((a, b) => a.prefix.localeCompare(b.prefix))
}

/** Section name of a slide label: "Verse 2" → "verse", "Pre-Chorus" → "pre-chorus" */
const sectionKey = (label: string) => label.toLowerCase().replace(/[\s_]*\d+$/, '').trim()

/**
 * First guess of which clips each slide plays (the operator fixes it like in ProPresenter):
 * by section name — "GL_2_Verse" → every slide labelled Verse, "GL_3_Chorus …" → Chorus slides
 * ("Last Chorus" only to Last Chorus). No name matches at all → by number (file 3 → slide 3).
 */
export function guessClips(slides: { label: string }[], files: LyricClip[]): Record<number, LyricClip[]> {
  const out: Record<number, LyricClip[]> = {}
  slides.forEach((s, i) => {
    const exact = files.filter(f => clipTitle(f.name).toLowerCase() === s.label.trim().toLowerCase())
    if (exact.length) { out[i + 1] = exact; return }
    const key = sectionKey(s.label)
    if (!key) return
    const hit = files.filter(f => {
      const t = clipTitle(f.name).toLowerCase()
      return t.startsWith(key) && !/[a-z]/.test(t.charAt(key.length))
    })
    if (hit.length) out[i + 1] = hit
  })
  if (Object.keys(out).length) return out
  for (const f of files) {
    const n = fileNo(f.name)
    if (n >= 1 && n <= slides.length) (out[n] ??= []).push(f)
  }
  return out
}

interface Props {
  item: ServiceItem
  /** This song is on air with its lyric video */
  live: boolean
  play: LyricPlay | null
  /** Slide on air, as an index in the song's play order (-1 = none) */
  liveIndex: number
  /** Clips: part of the live slide on air (0-based) */
  livePart?: number
  onChange: (lv: LyricVideo | null) => void
  onCmd: (cmd: 'toggle' | 'restart') => void
  onClose: () => void
}

/** After Effects export standard — keeps the conversion in ECS short (only the codec changes) */
const AE_GUIDE: [string, string][] = [
  ['Resolusi',    '1920×1080 (PC kuat) atau 1280×720 (PC spek rendah) — sama dengan output'],
  ['Frame rate',  '30 fps (jangan 60)'],
  ['Format',      'QuickTime — Apple ProRes 4444 (bukan "Animation": file raksasa & lambat)'],
  ['Channels',    'RGB + Alpha'],
  ['Alpha',       'Straight (Unmatted) — Premultiplied membuat pinggiran teks bergaris gelap'],
  ['Audio',       'Matikan (band main live)'],
  ['Komposisi',   'Tanpa layer background; teks di dalam Title Safe; lirik slide pertama mulai dekat detik 0'],
  ['Antar lirik', 'Beri jeda diam (hold) yang jelas — Per slide berhenti 1 frame sebelum marker berikutnya'],
]

const btn = (on = false, color = '#2563eb') => ({
  background: on ? color : '#1e2535', color: '#ffffff', border: `1px solid ${on ? color : '#2a3347'}`,
})

/** Video Lirik of a song: pick the transparent video, mode, play / pause, and slide markers */
export function LyricVideoBar({ item, live, play, liveIndex, livePart = 0, onChange, onCmd, onClose }: Props) {
  const lv = item.lyricVideo ?? null
  const slides = playSlides(item)
  const [media, setMedia] = useState<MediaEntry[]>([])
  const [marking, setMarking] = useState(false)
  const [guide, setGuide] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)

  // Lyric videos in the media library (and ones still converting)
  const load = useCallback(() => {
    fetch('/api/media/').then(r => r.json() as Promise<{ files?: MediaEntry[] }>)
      .then(d => setMedia((d.files ?? []).filter(f => f.alpha || f.job?.target?.endsWith('.alpha.webm'))))
      .catch(() => {})
  }, [])
  useEffect(() => { load() }, [load])
  const converting = media.filter(f => f.job && (f.job.state === 'queued' || f.job.state === 'converting'))
  useEffect(() => {
    if (!converting.length) return
    const t = setInterval(load, 2000)
    return () => clearInterval(t)
  }, [converting.length, load])
  const ready = media.filter(f => f.alpha)
  const sets  = clipSets(ready)
  const attachSet = (prefix: string) => {
    const set = sets.find(x => x.prefix === prefix)
    if (!set) return
    onChange({
      kind: 'clips', prefix, clips: guessClips(item.slides, set.files),
      file: '', url: '', name: `Per slide: ${prefix || '(tanpa prefix)'}`, markers: [], mode: 'slide',
    })
  }
  const clips = isClips(lv)
  const setFiles = sets.find(x => x.prefix === lv?.prefix)?.files ?? []
  /** Clips: slide (1-based) whose clip list is open for editing */
  const [editNo, setEditNo] = useState<number | null>(null)
  const setParts = (n: number, parts: LyricClip[]) => {
    if (!lv) return
    const next = { ...(lv.clips ?? {}) } as Record<number, LyricClip | LyricClip[]>
    if (parts.length) next[n] = parts; else delete next[n]
    onChange({ ...lv, clips: next })
  }

  // Clock for the time read-out while playing
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!play?.playing) return
    const t = setInterval(() => setTick(n => n + 1), 200)
    return () => clearInterval(t)
  }, [play?.playing, play?.at])

  // Waiting on the last frame of the slide's segment (Per slide)
  const held = !!play?.playing && play.stopAt != null && playTime(play) >= play.stopAt - 0.001
  const livePlayed = liveIndex >= 0 ? playSlides(item)[liveIndex] : undefined
  const liveSlideNo = livePlayed ? item.slides.findIndex(s => s.id === sourceSlideId(livePlayed.id)) + 1 : 0
  const clipCount = lv?.clips ? item.slides.filter((_, i) => clipParts(lv, i + 1).length).length : 0
  const marked = lv ? slides.filter((_, i) => lv.markers[i] != null).length : 0
  const setMode = (mode: LyricVideoMode) => lv && onChange({ ...lv, mode })

  return (
    <div className="flex-shrink-0" style={{ background: '#140f24', borderBottom: '1px solid #4c1d95' }}>
      <div className="flex items-center gap-2 px-3 py-1.5 flex-wrap">
        <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: '#c4b5fd' }}>🎬 Video Lirik</span>

        {!lv ? (<>
          <select value="" onChange={e => {
            const f = ready.find(x => x.file === e.target.value)
            if (f) onChange({ file: f.file, url: f.url, name: f.name, markers: [], mode: 'slide' })
          }}
            className="text-xs px-1.5 py-1 rounded max-w-[260px]"
            style={{ background: '#1e2535', color: '#e2e8f0', border: '1px solid #2a3347' }}>
            <option value="">{ready.length ? '1 file utuh: pilih video…' : 'Belum ada video lirik'}</option>
            {ready.map(f => <option key={f.file} value={f.file}>{f.name}</option>)}
          </select>
          <select value="" onChange={e => { if (e.target.value) attachSet(e.target.value.slice(1)) }}
            className="text-xs px-1.5 py-1 rounded max-w-[220px]"
            style={{ background: '#1e2535', color: '#e2e8f0', border: '1px solid #2a3347' }}
            title="Satu klip per slide, seperti ProPresenter. File dipasang ke slide dengan nama bagian yang sama (GL_2_Verse → Verse); urutan bisa diatur per slide">
            <option value="">{sets.length ? 'Per slide: pilih set klip (GL_…)…' : 'Per slide: belum ada set klip'}</option>
            {sets.map(x => <option key={x.prefix} value={`=${x.prefix}`}>{x.prefix || '(tanpa prefix)'} · {x.files.length} file</option>)}
          </select>
          {converting.map(f => (
            <span key={f.file} className="text-[10px]" style={{ color: '#fbbf24' }}>
              ⏳ {f.name}: konversi {Math.round((f.job?.progress ?? 0) * 100)}%
            </span>
          ))}
          <span className="text-[10px]" style={{ color: '#94a3b8' }}>
            Upload MOV transparan (ProRes 4444) di Pustaka → Media — ECS mengubahnya ke WebM transparan.
          </span>
          <button onClick={() => setGuide(g => !g)} className="text-[10px] px-2 py-0.5 rounded" style={btn(guide, '#7c3aed')}>
            ⓘ Panduan export After Effects
          </button>
        </>) : lv.off ? (<>
          <span className="text-xs font-semibold truncate max-w-[220px]" style={{ color: '#94a3b8' }} title={lv.name}>{lv.name}</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ background: '#1e2535', color: '#fbbf24', border: '1px solid #2a3347' }}>
            Mati — slide memakai teks ECS
          </span>
          <button onClick={() => { setConfirmDel(false); onChange({ ...lv, off: undefined }) }} className="text-xs px-2.5 py-0.5 rounded font-semibold"
            style={{ background: '#7c3aed', color: '#fff' }} title="Video lirik dipakai lagi, susunannya sama seperti sebelumnya">▶ Aktifkan lagi</button>
          <div className="flex-1" />
          <button onClick={() => { if (confirmDel) onChange(null); else setConfirmDel(true) }}
            className="text-[10px] px-2 py-0.5 rounded"
            style={{ background: confirmDel ? '#7f1d1d' : '#1e2535', color: '#fca5a5', border: '1px solid #2a3347' }}
            title="Hapus susunan video dari lagu ini (file di Media tetap ada)">
            {confirmDel ? 'Klik lagi untuk hapus' : 'Hapus'}</button>
        </>) : (<>
          <span className="text-xs font-semibold truncate max-w-[220px]" style={{ color: '#f1f5f9' }} title={lv.name}>{lv.name}</span>
          {!clips && <div className="flex gap-0.5">
            <button onClick={() => setMode('slide')} className="text-[10px] px-2 py-0.5 rounded" style={btn(lv.mode === 'slide', '#7c3aed')}
              title="Next = putar bagian slide berikutnya lalu diam di frame terakhir (band live)">Per slide</button>
            <button onClick={() => setMode('full')} className="text-[10px] px-2 py-0.5 rounded" style={btn(lv.mode === 'full', '#7c3aed')}
              title="Video jalan terus; slide di ECS ikut marker (band pakai click / backing track)">Putar utuh</button>
          </div>}
          <div className="w-px h-4" style={{ background: '#2a3347' }} />
          <button onClick={() => onCmd('toggle')} disabled={!live} className="text-xs px-2.5 py-0.5 rounded font-semibold"
            style={{ ...btn(live && !!play?.playing && !held, '#16a34a'), opacity: live ? 1 : 0.4 }}
            title={!live ? 'Go Live lagu ini untuk memutar' : held ? 'Lanjut putar terus — slide ikut marker' : ''}>
            {held ? '▶ Lanjut' : play?.playing ? '⏸ Pause' : '▶ Play'}</button>
          <button onClick={() => onCmd('restart')} disabled={!live} className="text-xs px-2 py-0.5 rounded"
            style={{ ...btn(), opacity: live ? 1 : 0.4 }} title="Ulang dari awal slide ini">⏮</button>
          <span className="text-[11px] font-mono" style={{ color: '#e2e8f0' }}>
            {live && play ? formatTime(playTime(play)) : '–:–'}
            {clips ? (play?.end ? ` / ${formatTime(play.end)}` : '') : lv.duration ? ` / ${formatTime(lv.duration)}` : ''}
          </span>
          {live && liveIndex >= 0 && (
            <span className="text-[10px]" style={{ color: '#94a3b8' }}>slide {liveIndex + 1}</span>
          )}
          <div className="flex-1" />
          {clips ? (<>
            <span className="text-[10px]" style={{ color: clipCount === item.slides.length ? '#86efac' : '#fbbf24' }}
              title="Slide tanpa file tampil dengan teks ECS biasa">
              {clipCount}/{item.slides.length} slide punya video
            </span>
            <button onClick={() => lv?.prefix != null && attachSet(lv.prefix)} className="text-[10px] px-2 py-0.5 rounded" style={btn()}
              title="Pasang ulang otomatis dari nama bagian (susunan yang sudah diatur akan diganti)">↻ Tebak ulang</button>
          </>) : (<>
            <span className="text-[10px]" style={{ color: marked === slides.length ? '#86efac' : '#fbbf24' }}>
              Marker {marked}/{slides.length}
            </span>
            <button onClick={() => setMarking(m => !m)} className="text-[10px] px-2 py-0.5 rounded" style={btn(marking, '#7c3aed')}>
              ✎ Marker
            </button>
          </>)}
          <button onClick={() => onChange({ ...lv, off: true })} className="text-[10px] px-2 py-0.5 rounded"
            style={{ background: '#1e2535', color: '#fca5a5', border: '1px solid #2a3347' }}
            title="Slide kembali memakai teks ECS. Susunan video tetap tersimpan — ▶ Aktifkan lagi kapan saja">⏸ Matikan</button>
        </>)}
        <button onClick={onClose} className="text-sm leading-none px-1" style={{ color: '#94a3b8' }} title="Tutup panel">×</button>
      </div>

      {!lv && guide && (
        <div className="mx-3 mb-2 px-3 py-2 rounded text-[11px] grid gap-x-4 gap-y-0.5"
          style={{ background: '#0f1117', border: '1px solid #2a3347', color: '#cbd5e1', gridTemplateColumns: 'max-content 1fr' }}>
          {AE_GUIDE.flatMap(([k, v]) => [
            <span key={k} style={{ color: '#94a3b8' }}>{k}</span>, <span key={`${k}:v`}>{v}</span>,
          ])}
        </div>
      )}

      {lv && !lv.off && clips && (
        <div className="flex flex-wrap gap-1 px-3 pb-2">
          {item.slides.map((s, i) => {
            const parts = clipParts(lv, i + 1)
            const on = live && liveSlideNo === i + 1
            return (
              <button key={s.id} onClick={() => setEditNo(e => (e === i + 1 ? null : i + 1))}
                title={parts.length
                  ? parts.map((c, k) => `${parts.length > 1 ? `${k + 1}. ` : ''}${c.name} · tahan di ${formatTime(c.hold)} dari ${formatTime(c.duration)}`).join('\n')
                    + (parts.length > 1 ? '\nNext memutar bagian berikutnya, lalu pindah slide' : '')
                  : 'Tidak ada klip — teks ECS'}
                className="text-[10px] px-1.5 py-0.5 rounded font-mono"
                style={{
                  background: editNo === i + 1 ? '#4c1d95' : parts.length ? '#1e3a2f' : '#1e2535', color: parts.length ? '#86efac' : '#64748b',
                  border: `1px solid ${on ? '#ef4444' : editNo === i + 1 ? '#a78bfa' : parts.length ? '#166534' : '#2a3347'}`,
                }}>
                {i + 1} {s.label}{parts.length ? ` ✓${parts.length > 1 ? ` ${on ? `${(livePart ?? 0) + 1}/` : '×'}${parts.length}` : ''}` : ' —'}
              </button>
            )
          })}
        </div>
      )}

      {lv && !lv.off && clips && editNo != null && item.slides[editNo - 1] && (
        <ClipOrderEditor
          no={editNo} label={item.slides[editNo - 1]!.label} lyric={item.slides[editNo - 1]!.text}
          parts={clipParts(lv, editNo)} files={setFiles}
          onChange={parts => setParts(editNo, parts)} onDone={() => setEditNo(null)} />
      )}

      {lv && !lv.off && !clips && marking && (
        <MarkerEditor lv={lv} labels={slides.map(s => s.label)} onChange={onChange} onDone={() => setMarking(false)} />
      )}
    </div>
  )
}

/**
 * Mark where each slide starts: play the video here (operator only), press ⏺ Tandai (or M) when the lyric changes.
 * Slide order = the song's play order (arrangement), the same order Next walks through.
 */
function MarkerEditor({ lv, labels, onChange, onDone }: {
  lv: LyricVideo; labels: string[]; onChange: (lv: LyricVideo) => void; onDone: () => void
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const [cur, setCur] = useState(() => Math.min(labels.length - 1, Math.max(0, lv.markers.filter(m => m != null).length)))
  const lvRef = useRef(lv)
  lvRef.current = lv

  const mark = useCallback(() => {
    const v = ref.current
    if (!v) return
    const l = lvRef.current
    const markers = [...l.markers]
    markers[cur] = Math.round(v.currentTime * 100) / 100
    onChange({ ...l, markers, duration: v.duration || l.duration })
    setCur(c => Math.min(labels.length - 1, c + 1))
  }, [cur, labels.length, onChange])

  // M = mark (not while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyM' || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
      const t = e.target as HTMLElement | null
      if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return
      e.preventDefault(); e.stopImmediatePropagation()
      mark()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [mark])

  const pick = (i: number) => {
    setCur(i)
    const m = lv.markers[i]
    if (m != null && ref.current) ref.current.currentTime = m
  }

  return (
    <div className="flex gap-3 px-3 pb-2">
      <div className="flex-shrink-0 rounded overflow-hidden" style={{
        width: 280, aspectRatio: '16 / 9',
        // checkerboard = transparent
        background: 'repeating-conic-gradient(#334155 0% 25%, #1e293b 0% 50%) 50% / 16px 16px',
      }}>
        <video ref={ref} src={lv.url} controls muted playsInline className="w-full h-full"
          onLoadedMetadata={e => { const d = e.currentTarget.duration; if (d && d !== lv.duration) onChange({ ...lvRef.current, duration: d }) }} />
      </div>
      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={mark} className="text-xs px-3 py-1 rounded font-semibold" style={btn(true, '#dc2626')}>
            ⏺ Tandai slide {cur + 1} ({labels[cur]}) — M
          </button>
          <span className="text-[10px]" style={{ color: '#94a3b8' }}>
            Putar video, tekan saat lirik slide berikutnya mulai muncul. Klik nomor untuk memilih / meloncat.
          </span>
          <div className="flex-1" />
          <button onClick={() => { onChange({ ...lv, markers: [] }); setCur(0) }} className="text-[10px] px-2 py-0.5 rounded"
            style={{ background: '#1e2535', color: '#fbbf24', border: '1px solid #2a3347' }}>Hapus semua marker</button>
          <button onClick={onDone} className="text-[10px] px-2.5 py-0.5 rounded font-semibold" style={btn(true, '#16a34a')}>✓ Selesai</button>
        </div>
        <div className="flex flex-wrap gap-1 overflow-y-auto" style={{ maxHeight: 120 }}>
          {labels.map((l, i) => {
            const m = lv.markers[i]
            return (
              <button key={i} onClick={() => pick(i)} title={l}
                className="text-[10px] px-1.5 py-0.5 rounded font-mono"
                style={{
                  background: i === cur ? '#7c3aed' : m != null ? '#1e3a2f' : '#1e2535',
                  color: '#ffffff', border: `1px solid ${i === cur ? '#a78bfa' : m != null ? '#166534' : '#2a3347'}`,
                }}>
                {i + 1} · {m != null ? formatTime(m) : '—'}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/**
 * Which clips a slide plays, in order — like dropping media on a ProPresenter slide. One clip per step:
 * Next plays the following clip, then moves to the next slide. The same clip may be used again.
 */
function ClipOrderEditor({ no, label, lyric, parts, files, onChange, onDone }: {
  no: number; label: string; lyric: string; parts: LyricClip[]; files: LyricClip[]
  onChange: (parts: LyricClip[]) => void; onDone: () => void
}) {
  const move = (k: number, d: -1 | 1) => {
    const to = k + d
    if (to < 0 || to >= parts.length) return
    const next = [...parts]
    ;[next[k], next[to]] = [next[to]!, next[k]!]
    onChange(next)
  }
  const chip = { background: '#1e2535', color: '#e2e8f0', border: '1px solid #2a3347' }
  return (
    <div className="mx-3 mb-2 px-3 py-2 rounded flex gap-4" style={{ background: '#0f1117', border: '1px solid #4c1d95' }}>
      <div className="w-56 flex-shrink-0">
        <div className="text-[11px] font-semibold" style={{ color: '#c4b5fd' }}>Slide {no} · {label}</div>
        <div className="text-[10px] whitespace-pre-line mt-1 max-h-24 overflow-y-auto" style={{ color: '#94a3b8' }}>{lyric}</div>
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[10px] mb-1" style={{ color: '#94a3b8' }}>
          Urutan klip — Next memutar klip berikutnya, setelah klip terakhir pindah slide
        </div>
        <div className="flex flex-wrap gap-1 items-center min-h-[22px]">
          {parts.length === 0 && <span className="text-[10px]" style={{ color: '#64748b' }}>Belum ada klip — slide ini tampil dengan teks ECS</span>}
          {parts.map((c, k) => (
            <span key={k} className="text-[10px] pl-1.5 rounded flex items-center gap-0.5" style={{ ...chip, borderColor: '#166534' }}
              title={`${c.name} · ${formatTime(c.duration)}, tahan di ${formatTime(c.hold)}`}>
              <b style={{ color: '#86efac' }}>{k + 1}.</b> {clipTitle(c.name)}
              <span style={{ color: '#64748b' }}>&nbsp;{formatTime(c.duration)}</span>
              <button onClick={() => move(k, -1)} disabled={k === 0} className="px-0.5" style={{ opacity: k === 0 ? 0.3 : 1 }} title="Lebih awal">◀</button>
              <button onClick={() => move(k, 1)} disabled={k === parts.length - 1} className="px-0.5"
                style={{ opacity: k === parts.length - 1 ? 0.3 : 1 }} title="Lebih akhir">▶</button>
              <button onClick={() => onChange(parts.filter((_, j) => j !== k))} className="px-1" style={{ color: '#fca5a5' }} title="Buang dari slide ini">✕</button>
            </span>
          ))}
        </div>
        <div className="text-[10px] mt-2 mb-1" style={{ color: '#94a3b8' }}>Tambah klip (boleh dipakai lebih dari sekali):</div>
        <div className="flex flex-wrap gap-1">
          {files.map(f => (
            <button key={f.file} onClick={() => onChange([...parts, f])} className="text-[10px] px-1.5 py-0.5 rounded" style={chip}
              title={f.name}>
              + {clipNumberOf(f.name)?.n ?? ''} {clipTitle(f.name)} <span style={{ color: '#64748b' }}>{formatTime(f.duration)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1 flex-shrink-0">
        <button onClick={onDone} className="text-[10px] px-2 py-0.5 rounded" style={{ background: '#16a34a', color: '#fff' }}>✓ Selesai</button>
        {parts.length > 0 && (
          <button onClick={() => onChange([])} className="text-[10px] px-2 py-0.5 rounded" style={{ ...chip, color: '#fca5a5' }}>Kosongkan</button>
        )}
      </div>
    </div>
  )
}
