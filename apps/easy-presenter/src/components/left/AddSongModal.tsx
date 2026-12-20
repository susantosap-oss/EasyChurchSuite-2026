'use client'

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import type { ServiceItem, TextAnimation } from '../types'
import { SongAnimationPicker } from './SongAnimationPicker'
import { defaultGroupAnimations, normalizeSettings, type AppSettings } from '../settings/appSettings'
import {
  DEFAULT_SONG_ANIMATION, isDefaultSongAnimation, sameSongAnimation, SONG_ANIMATION_SAVED,
  type SongAnimation, type SongAnimationSavedDetail,
} from '@/lib/songAnimation'
import { DEFAULT_SONG_BG, DEFAULT_TEXT_STYLE } from '../types'
import { SlideCanvas } from '../shared/SlideCanvas'
import { parseLyrics, slidesToLyrics, isLabelLine } from '@/lib/lyrics'
import { CaseButtons } from '../shared/CaseButtons'
import { replaceWord, isSureTypo } from '@/lib/spell/text'
import { useSpellCheck, WordFixChip, addToDictionary } from './SpellCheck'
import {
  clipNumberOf, clipTitle, SONG_LYRIC_VIDEO_SAVED,
  type LyricClip, type LyricVideo, type SongLyricVideoSavedDetail,
} from '@/lib/lyricVideo'
import { SongClipImport, useSongClips } from './SongClipImport'

/**
 * window event fired after a library song is saved in the editor (detail: EditableSong) —
 * the Library list and every copy in the Urutan Ibadah follow it
 */
export const SONG_EDITED = 'ec:song-edited'

/** A song opened for editing; no id = a service-only song (not in the library), nothing is stored */
export interface EditableSong {
  id?: number
  title: string
  artist: string
  slides: Array<{ label: string; lyrics: string }>
  /** Text animation of the song; on save: set only when it was changed (service-only songs apply it) */
  animation?: SongAnimation
  /** Video Lirik of the song; on save: set only when its clips were changed */
  lyricVideo?: LyricVideo | null
}

interface Props {
  onClose: () => void
  onAdded?: (item: ServiceItem) => void
  /** Edit mode: prefilled with this song; saving replaces it in the library */
  song?: EditableSong
  onSaved?: (song: EditableSong) => void
}

// ProPresenter-style group colors
const GROUP_COLORS: Array<[RegExp, string]> = [
  [/pre[-\s]?chorus/i,             '#f59e0b'],
  [/chorus|reff?/i,                '#ef4444'],
  [/verse|bait|stanza/i,           '#3b82f6'],
  [/bridge/i,                      '#a855f7'],
  [/tag|ending|outro|coda/i,       '#22c55e'],
  [/intro|interlude/i,             '#64748b'],
]

export function groupColor(label: string): string {
  return GROUP_COLORS.find(([re]) => re.test(label))?.[1] ?? '#475569'
}

const LINES_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Auto' },
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 4, label: '4' },
]

const NO_CLIPS: LyricClip[] = []

const QUICK_LABELS = ['Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Tag', 'Intro', 'Outro']

/**
 * One slide of the editor preview. Memoised: typing redraws only the slide whose text changed,
 * not every thumbnail of the song (that made the preview lag behind on slower church PCs).
 */
const PreviewThumb = memo(function PreviewThumb({ n, label, text, selected, onSelect, clips, pool, onClip }: {
  n: number; label: string; text: string; selected: boolean; onSelect: (i: number) => void
  /** Video Lirik clips of this slide (empty = ECS text) and the clips to choose from */
  clips: LyricClip[]; pool: LyricClip[]; onClip: (n: number, file: string) => void
}) {
  const color = groupColor(label)
  const clip  = clips[0]
  return (
    <div className="rounded-lg overflow-hidden cursor-pointer" onClick={() => onSelect(n - 1)}
      title="Klik untuk lihat animasinya di preview"
      style={{ border: `1px solid ${selected ? '#60a5fa' : '#2a3347'}`, background: '#161b27', boxShadow: selected ? '0 0 0 1px #60a5fa' : undefined }}>
      <div style={{ position: 'relative', width: '100%', paddingTop: '56.25%' }}>
        <div className="absolute inset-0">
          <SlideCanvas text={clip ? '' : text} background={DEFAULT_SONG_BG}
            textStyle={DEFAULT_TEXT_STYLE} containerWidth={170} thumbnail />
          {/* the lyric as the video shows it (its held frame) */}
          {clip && (
            <video key={clip.url} src={`${clip.url}#t=${clip.hold}`} muted playsInline preload="metadata"
              className="absolute inset-0 w-full h-full" style={{ objectFit: 'contain', zIndex: 5, pointerEvents: 'none' }} />
          )}
        </div>
        <div className="absolute bottom-1 left-1 text-[9px] font-mono px-1 rounded"
          style={{ background: 'rgba(0,0,0,0.6)', color: '#cbd5e1', zIndex: 10 }}>{n}</div>
      </div>
      {/* Group color bar + label */}
      <div className="px-2 py-1 text-[10px] font-semibold truncate" style={{ background: color, color: '#ffffff' }}>
        {label}
      </div>
      {/* 🎬 Video Lirik of this slide */}
      {(pool.length > 0 || clips.length > 0) && (
        <div className="px-1 py-1 flex items-center gap-1" style={{ background: '#0f1117' }} onClick={e => e.stopPropagation()}>
          <span className="text-[10px]" title="Video lirik slide ini">🎬</span>
          <select value={clip?.file ?? ''} onChange={e => onClip(n, e.target.value)}
            className="flex-1 min-w-0 text-[10px] px-1 py-0.5 rounded"
            style={{ background: clip ? '#1e3a2f' : '#1e2535', color: clip ? '#86efac' : '#94a3b8', border: `1px solid ${clip ? '#166534' : '#2a3347'}` }}
            title={clip ? `${clip.name} · berhenti di ${clip.hold.toFixed(1)} dtk` : 'Tanpa video — teks ECS'}>
            <option value="">— teks ECS —</option>
            {pool.map(c => <option key={c.file} value={c.file}>{clipTitle(c.name)}</option>)}
          </select>
          {clips.length > 1 && <span className="text-[9px]" style={{ color: '#86efac' }} title="Beberapa klip (diatur di panel Video Lirik)">×{clips.length}</span>}
        </div>
      )}
    </div>
  )
})

export function AddSongModal({ onClose, onAdded, song, onSaved }: Props) {
  const editing = !!song
  const [title, setTitle]       = useState(song?.title ?? '')
  const [artist, setArtist]     = useState(song?.artist ?? '')
  const [lyrics, setLyrics]     = useState(() => (song ? slidesToLyrics(song.slides) : ''))
  const [maxLines, setMaxLines] = useState(0)
  const [saving, setSaving]     = useState(false)
  const [error, setError]       = useState('')
  const [dbFailed, setDbFailed] = useState(false)
  // New song whose title is already in the library: what is waiting to be saved + the existing song
  const [dup, setDup] = useState<{ song: { id: number; title: string; artist: string }; title: string; slides: Array<{ label: string; lyrics: string }> } | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // ── Video Lirik: one transparent clip per slide (MOV from After Effects, converted by ECS) ──
  const clipState = useSongClips(song?.lyricVideo ?? null)
  const { clipMap, pool, setSlideClip } = clipState
  /** Lyrics empty: imported clips become the slides — one per file, in file order */
  const onClipsImported = (names: string[]) => {
    if (lyrics.trim()) return false
    const titles = names.map(clipTitle)
    setLyrics(titles.map(t => `[${t}]\n${t}`).join('\n\n'))
    // the clip names stand in for the lyrics — not typos (Bridge ≠ Bride)
    setIgnored(prev => { const n = new Set(prev); for (const t of titles) for (const w of t.split(/[^\p{L}]+/u)) if (w) n.add(w.toLowerCase()); return n })
    setMaxLines(0)
    return true
  }
  const lyricVideoValue = (): LyricVideo | null => {
    const clips = Object.fromEntries(Object.entries(clipMap).filter(([, v]) => v.length)) as Record<number, LyricClip[]>
    const first = Object.values(clips)[0]?.[0]
    if (!first) return null
    return {
      kind: 'clips', prefix: clipNumberOf(first.name)?.prefix ?? '', clips,
      file: '', url: '', name: 'Per slide', markers: [], mode: 'slide',
      ...(song?.lyricVideo?.off ? { off: true } : {}),
    }
  }
  /** Save the clips to a library song (only when changed here) and tell the service / library */
  const saveLyricVideo = async (id: number) => {
    if (!clipState.changed) return
    const lyricVideo = lyricVideoValue()
    const res = await fetch(`/api/songs/${id}/`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lyricVideo }),
    })
    if (!res.ok) throw new Error('Gagal menyimpan Video Lirik')
    window.dispatchEvent(new CustomEvent<SongLyricVideoSavedDetail>(SONG_LYRIC_VIDEO_SAVED, { detail: { songId: id, lyricVideo } }))
  }

  // ── Text animation of the song ──
  const initialAnim = useRef(song?.animation ?? DEFAULT_SONG_ANIMATION).current
  const [anim, setAnim]             = useState<SongAnimation>(initialAnim)
  const [previewIdx, setPreviewIdx] = useState(0)
  // Settings ⚙ → Animasi defaults, shown while the song is on Default (read only — nothing pushed to the outputs)
  const [defaultGroups, setDefaultGroups] = useState<Record<string, TextAnimation>>({})
  useEffect(() => {
    fetch('/api/settings/')
      .then(r => r.json() as Promise<{ settings?: Partial<AppSettings> | null }>)
      .then(d => setDefaultGroups(defaultGroupAnimations(normalizeSettings(d.settings)) ?? {}))
      .catch(() => {})
  }, [])
  const animChanged = !sameSongAnimation(anim, initialAnim)

  /** PUT the animation to a library song; every copy in the service and the library cache follow */
  const saveAnimation = async (id: number) => {
    const res = await fetch(`/api/songs/${id}/`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ animation: anim }),
    })
    const data = await res.json() as { error?: string }
    if (!res.ok || data.error) throw new Error(data.error ?? 'Gagal menyimpan animasi')
  }
  const announceAnimation = (id: number) =>
    window.dispatchEvent(new CustomEvent<SongAnimationSavedDetail>(SONG_ANIMATION_SAVED, { detail: { songId: id, animation: anim } }))

  // ── Typo check (Indonesian + English), runs while typing ──
  const [ignored, setIgnored]           = useState<Set<string>>(new Set())
  const [confirmTypos, setConfirmTypos] = useState(false)
  const spell = useSpellCheck([lyrics, title], ignored)

  // Video Lirik clip names stand in for lyrics on clip slides — not typos (Bridge ≠ Bride)
  useEffect(() => {
    if (!pool.length) return
    setIgnored(prev => {
      const n = new Set(prev)
      for (const c of pool) for (const w of clipTitle(c.name).split(/[^\p{L}]+/u)) if (w) n.add(w.toLowerCase())
      return n.size === prev.size ? prev : n
    })
  }, [pool])
  const ignoreWord = (w: string) => setIgnored(prev => new Set(prev).add(w.toLowerCase()))
  const fixWord = (from: string, to: string) => {
    setLyrics(prev => replaceWord(prev, from, to).text)
    setTitle(prev => replaceWord(prev, from, to).text)
    // the corrected word must not be re-flagged if the user typed their own fix
    ignoreWord(to)
  }
  // "Perbaiki Typo" applies only sure typos (swapped / doubled letters). Other suggestions come from a
  // Bible-based word list and are often wrong for song words, regional languages and names
  // (daki → dari, rangkai → bangkai), so those stay one deliberate click each.
  const sureTypos = spell.words.filter(w => isSureTypo(w.word, w.suggestion))
  const fixSure = () => {
    let l = lyrics, t = title
    for (const w of sureTypos) { l = replaceWord(l, w.word, w.suggestion).text; t = replaceWord(t, w.word, w.suggestion).text }
    setLyrics(l); setTitle(t)
    return { lyrics: l, title: t }
  }

  const slides = useMemo(() => parseLyrics(lyrics, maxLines), [lyrics, maxLines])
  // Preview follows the text box; deferred so typing stays smooth on slower PCs
  const previewSlides = useDeferredValue(slides)
  const groupCount = useMemo(
    () => slides.filter((s, i) => i === 0 || slides[i - 1]!.label !== s.label).length,
    [slides],
  )

  // Insert "[Label]" at the cursor, on its own line with a blank line before it
  const insertLabel = (base: string) => {
    const ta = textareaRef.current
    if (!ta) return
    let label = base
    if (base === 'Verse') {
      const n = (lyrics.match(/^\[?verse\s*\d*\]?$/gim) ?? []).length
      label = `Verse ${n + 1}`
    }
    const pos    = ta.selectionStart
    const before = lyrics.slice(0, pos).replace(/\s+$/, '')
    const after  = lyrics.slice(ta.selectionEnd).replace(/^\s+/, '')
    const insert = `${before ? '\n\n' : ''}[${label}]\n`
    const next   = before + insert + after
    setLyrics(next)
    requestAnimationFrame(() => {
      ta.focus()
      const caret = before.length + insert.length
      ta.setSelectionRange(caret, caret)
    })
  }

  const buildItem = (idBase: string, songId?: number, t = title, sl = slides): ServiceItem => ({
    id: idBase,
    songId,
    type: 'song',
    title: t.trim(),
    subtitle: artist.trim(),
    slides: sl.map((s, i) => ({ id: `${idBase}_s${i + 1}`, label: s.label, text: s.lyrics })),
    background: { ...DEFAULT_SONG_BG },
    textStyle: { ...DEFAULT_TEXT_STYLE, ...(anim.all ? { animation: anim.all } : {}) },
    ...(isDefaultSongAnimation(anim) ? {} : { groupAnimations: anim.groups ?? {} }),
    ...(lyricVideoValue() ? { lyricVideo: lyricVideoValue()! } : {}),
  })

  const validate = () => {
    if (!title.trim()) { setError('Judul lagu wajib diisi'); return false }
    if (!slides.length) { setError('Lirik wajib diisi'); return false }
    return true
  }

  /** mode: 'check' = stop and ask when typos remain, 'sure' = fix the sure typos first, 'asis' = save unchanged */
  const handleSave = async (mode: 'check' | 'sure' | 'asis' = 'check') => {
    setError('')
    setDbFailed(false)
    if (!validate()) return
    if (mode === 'check' && spell.words.length) { setConfirmTypos(true); return }
    setConfirmTypos(false)

    let saveTitle = title, saveSlides = slides
    if (mode === 'sure') {
      const fixed = fixSure()
      saveTitle  = fixed.title
      saveSlides = parseLyrics(fixed.lyrics, maxLines)
    }

    setSaving(true)
    if (song) {
      const edited: EditableSong = {
        id: song.id, title: saveTitle.trim(), artist: artist.trim(), slides: saveSlides,
        ...(animChanged ? { animation: anim } : {}),
        ...(clipState.changed ? { lyricVideo: lyricVideoValue() } : {}),
      }
      try {
        if (song.id != null) {
          const res = await fetch(`/api/songs/${song.id}/`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: edited.title, artist: edited.artist, slides: edited.slides }),
          })
          const data = await res.json() as { error?: string }
          if (!res.ok || data.error) throw new Error(data.error ?? 'Gagal menyimpan')
          window.dispatchEvent(new CustomEvent<EditableSong>(SONG_EDITED, { detail: edited }))
          if (animChanged) { await saveAnimation(song.id); announceAnimation(song.id) }
          await saveLyricVideo(song.id)
        }
        onSaved?.(edited)
        onClose()
      } catch (err) {
        setError(`Gagal simpan ke database: ${err instanceof Error ? err.message : 'Terjadi kesalahan'}`)
      } finally {
        setSaving(false)
      }
      return
    }
    await saveNew(saveTitle, saveSlides, false)
  }

  /** POST a new library song; a title that already exists stops and asks (see `dup`) unless allowed */
  const saveNew = async (saveTitle: string, saveSlides: Array<{ label: string; lyrics: string }>, allowDuplicate: boolean) => {
    setSaving(true)
    try {
      const res = await fetch('/api/songs/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: saveTitle.trim(), artist: artist.trim(), slides: saveSlides, allowDuplicate }),
      })
      const data = await res.json() as { id?: number; error?: string; duplicate?: { id: number; title: string; artist: string } }
      if (res.status === 409 && data.duplicate) { setDup({ song: data.duplicate, title: saveTitle, slides: saveSlides }); return }
      if (!res.ok || data.error) throw new Error(data.error ?? 'Gagal menyimpan')
      const custom = data.id != null && !isDefaultSongAnimation(anim)
      if (custom) await saveAnimation(data.id!)
      if (data.id != null) await saveLyricVideo(data.id)

      onAdded?.(buildItem(`song_${data.id}`, data.id, saveTitle, saveSlides))
      if (custom) announceAnimation(data.id!)
      onClose()
    } catch (err) {
      setError(`Gagal simpan ke database: ${err instanceof Error ? err.message : 'Terjadi kesalahan'}`)
      setDbFailed(true)
    } finally {
      setSaving(false)
    }
  }

  /** Timpa: the existing library song gets these lyrics (its saved background / animation stay) */
  const replaceExisting = async () => {
    if (!dup) return
    setSaving(true)
    setError('')
    const edited: EditableSong = { id: dup.song.id, title: dup.title.trim(), artist: artist.trim(), slides: dup.slides }
    try {
      const res = await fetch(`/api/songs/${dup.song.id}/`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: edited.title, artist: edited.artist, slides: edited.slides }),
      })
      const data = await res.json() as { error?: string }
      if (!res.ok || data.error) throw new Error(data.error ?? 'Gagal menyimpan')
      window.dispatchEvent(new CustomEvent<EditableSong>(SONG_EDITED, { detail: edited }))
      const custom = !isDefaultSongAnimation(anim)
      if (custom) await saveAnimation(dup.song.id)
      await saveLyricVideo(dup.song.id)
      onAdded?.(buildItem(`song_${dup.song.id}`, dup.song.id, dup.title, dup.slides))
      if (custom) announceAnimation(dup.song.id)
      onClose()
    } catch (err) {
      setError(`Gagal simpan ke database: ${err instanceof Error ? err.message : 'Terjadi kesalahan'}`)
    } finally {
      setSaving(false)
    }
  }

  // Fallback when the database is unavailable: add to the service only
  const handleAddWithoutSave = () => {
    if (!validate()) return
    onAdded?.(buildItem(`song_local_${Date.now()}`))
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.75)' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        className="flex flex-col rounded-2xl overflow-hidden"
        style={{ width: 'min(1180px, 94%)', height: '88%', background: '#161b27', border: '1px solid #2a3347' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 flex-shrink-0"
          style={{ borderBottom: '1px solid #2a3347', background: '#1a2235' }}>
          <div>
            <h2 className="text-sm font-bold" style={{ color: '#f1f5f9' }}>{editing ? '📝 Edit Lagu' : '+ Tambah Lagu'}</h2>
            <p className="text-[10px] mt-0.5" style={{ color: '#94a3b8' }}>
              Tempel lirik — baris kosong = slide baru · label [Verse 1] / [Chorus] = grup baru
            </p>
          </div>
          <button onClick={onClose} className="text-lg leading-none" style={{ color: '#94a3b8' }}>×</button>
        </div>

        {/* Title / artist */}
        <div className="flex gap-3 px-5 pt-3 pb-2 flex-shrink-0">
          <div className="flex-1">
            <label className="block text-[10px] font-semibold uppercase tracking-wider mb-1" style={{ color: '#ffffff' }}>
              Judul Lagu *
            </label>
            <input
              value={title}
              onChange={e => { setTitle(e.target.value); setDup(null) }}
              placeholder="Nama lagu..."
              autoFocus
              className="w-full px-3 py-2 rounded-lg text-sm focus:outline-none"
              style={{ background: '#0f1117', border: '1px solid #2a3347', color: '#f1f5f9' }}
            />
          </div>
          <div className="flex-1">
            <label className="block text-[10px] font-semibold uppercase tracking-wider mb-1" style={{ color: '#ffffff' }}>
              Artis / Pencipta
            </label>
            <input
              value={artist}
              onChange={e => setArtist(e.target.value)}
              placeholder="Nama artis..."
              className="w-full px-3 py-2 rounded-lg text-sm focus:outline-none"
              style={{ background: '#0f1117', border: '1px solid #2a3347', color: '#f1f5f9' }}
            />
          </div>
        </div>

        {/* Editor (left) + live slide preview (right) */}
        <div className="flex-1 flex gap-3 px-5 pb-2 min-h-0">
          {/* ── Lyrics editor ── */}
          <div className="flex flex-col min-h-0" style={{ width: '40%' }}>
            <div className="flex items-center gap-1 mb-1.5 flex-wrap">
              <span className="text-[10px] font-semibold uppercase tracking-wider mr-1" style={{ color: '#ffffff' }}>
                Lirik *
              </span>
              {QUICK_LABELS.map(l => (
                <button
                  key={l}
                  onClick={() => insertLabel(l)}
                  title={`Sisipkan [${l}] di posisi kursor`}
                  className="text-[9px] px-1.5 py-0.5 rounded font-semibold"
                  style={{ background: `${groupColor(l)}22`, color: groupColor(l), border: `1px solid ${groupColor(l)}55` }}
                >+ {l}</button>
              ))}
              <div className="flex-1" />
              <CaseButtons target={textareaRef} setValue={setLyrics} keepLine={isLabelLine} />
            </div>
            <textarea
              ref={textareaRef}
              value={lyrics}
              onChange={e => setLyrics(e.target.value)}
              placeholder={`[Verse 1]\nBesar kuasa-Mu ya Tuhan\nTiada yang seperti Engkau\n\nTak ada yang dapat menandingi\nKebesaran nama-Mu\n\n[Chorus]\nKau Tuhan yang menyelamatkan\nKau Tuhan yang memulihkan`}
              spellCheck={false}
              className="flex-1 w-full px-3 py-2.5 rounded-lg text-sm focus:outline-none resize-none"
              style={{
                background: '#0f1117',
                border: '1px solid #2a3347',
                color: '#f1f5f9',
                fontFamily: 'monospace',
                lineHeight: 1.6,
              }}
            />
          </div>

          {/* ── Slide preview ── */}
          <div className="flex-1 flex flex-col min-h-0 min-w-0">
            <div className="flex items-center gap-2 mb-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: '#ffffff' }}>
                Slide
              </span>
              <span className="text-[10px]" style={{ color: '#94a3b8' }}>
                {slides.length} slide · {groupCount} grup
              </span>
              <div className="flex-1" />
              <span className="text-[10px]" style={{ color: '#94a3b8' }}>Maks baris/slide:</span>
              {LINES_OPTIONS.map(o => (
                <button
                  key={o.value}
                  onClick={() => setMaxLines(o.value)}
                  className="text-[10px] px-2 py-0.5 rounded font-mono"
                  style={{
                    background: maxLines === o.value ? '#1d4ed8' : '#1e2535',
                    color:      '#ffffff',
                    border:     `1px solid ${maxLines === o.value ? '#2563eb' : '#2a3347'}`,
                  }}
                >{o.label}</button>
              ))}
            </div>

            <SongAnimationPicker value={anim} onChange={setAnim} defaultGroups={defaultGroups}
              slides={previewSlides} selected={previewIdx} />

            <SongClipImport state={clipState} slideCount={slides.length} onImported={onClipsImported} />

            <div className="flex-1 overflow-y-auto rounded-lg p-2.5 min-h-0"
              style={{ background: '#0f1117', border: '1px solid #2a3347' }}>
              {previewSlides.length === 0 ? (
                <div className="h-full flex items-center justify-center text-center px-6">
                  <p className="text-xs" style={{ color: '#64748b' }}>
                    Slide akan muncul di sini saat Anda mengetik atau menempel lirik
                  </p>
                </div>
              ) : (
                <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}>
                  {previewSlides.map((s, i) => (
                    <PreviewThumb key={i} n={i + 1} label={s.label} text={s.lyrics}
                      selected={i === previewIdx} onSelect={setPreviewIdx}
                      clips={clipMap[i + 1] ?? NO_CLIPS} pool={pool} onClip={setSlideClip} />
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ── Spell check strip ── */}
        {spell.available && (lyrics.trim() || title.trim()) && (
          <div className="mx-5 mb-2 px-3 py-2 rounded-lg flex items-start gap-2 flex-shrink-0"
            style={{ background: '#0f1117', border: `1px solid ${spell.words.length ? '#78350f' : '#2a3347'}` }}>
            <span className="text-[10px] font-semibold uppercase tracking-wider pt-1 flex-shrink-0"
              style={{ color: spell.words.length ? '#fbbf24' : '#86efac' }}>
              {spell.words.length ? `⚠ ${spell.words.length} kemungkinan typo` : spell.checking ? 'Memeriksa ejaan…' : '✓ Ejaan OK'}
            </span>
            <div className="flex-1 flex flex-wrap gap-1.5 overflow-y-auto min-w-0" style={{ maxHeight: 64 }}>
              {spell.words.map(w => (
                <WordFixChip key={w.word.toLowerCase()} issue={w}
                  onFix={to => fixWord(w.word, to)}
                  onIgnore={() => ignoreWord(w.word)}
                  onAddDict={() => { ignoreWord(w.word); addToDictionary(w.word) }}
                />
              ))}
            </div>
            {sureTypos.length > 0 && (
              <button onClick={() => fixSure()}
                title="Hanya typo yang pasti: huruf tertukar (aksihmu → kasihmu) atau huruf dobel (pengaggungan → pengagungan). Kata lain cek satu per satu."
                className="text-[10px] px-2.5 py-1 rounded font-semibold flex-shrink-0"
                style={{ background: '#14532d', color: '#86efac', border: '1px solid #166534' }}
              >✓ Perbaiki Typo ({sureTypos.length})</button>
            )}
          </div>
        )}

        {/* Typos left when saving */}
        {confirmTypos && spell.words.length > 0 && (
          <div className="mx-5 mb-2 px-3 py-2 rounded-lg text-xs flex items-center gap-3 flex-shrink-0"
            style={{ background: '#2a1800', color: '#fed7aa', border: '1px solid #78350f' }}>
            <span className="flex-1">
              Masih ada {spell.words.length} kemungkinan typo — saran hanya tebakan, cek satu per satu di atas (✓ hanya yang memang typo).
            </span>
            {sureTypos.length > 0 && (
              <button onClick={() => handleSave('sure')}
                title="Perbaiki hanya typo yang pasti (huruf tertukar / dobel), lalu simpan"
                className="px-3 py-1 rounded text-[11px] font-semibold"
                style={{ background: '#14532d', color: '#86efac', border: '1px solid #166534' }}
              >✓ Perbaiki Typo ({sureTypos.length}) &amp; simpan</button>
            )}
            <button onClick={() => setConfirmTypos(false)}
              className="px-3 py-1 rounded text-[11px]"
              style={{ background: '#1e2535', color: '#94a3b8', border: '1px solid #2a3347' }}
            >Periksa dulu</button>
            <button onClick={() => handleSave('asis')}
              className="px-3 py-1 rounded text-[11px]"
              style={{ background: '#1e2535', color: '#94a3b8', border: '1px solid #2a3347' }}
            >Simpan apa adanya</button>
          </div>
        )}

        {/* Title already in the library */}
        {dup && (
          <div className="mx-5 mb-2 px-3 py-2 rounded-lg text-xs flex items-center gap-2 flex-shrink-0"
            style={{ background: '#2a1800', color: '#fed7aa', border: '1px solid #78350f' }}>
            <span className="flex-1">
              ⚠ Lagu <b>&ldquo;{dup.song.title}&rdquo;</b>{dup.song.artist ? ` (${dup.song.artist})` : ''} sudah ada di Pustaka.
            </span>
            <button onClick={replaceExisting} disabled={saving}
              title="Lirik lagu lama diganti dengan yang ini. Background / animasi tersimpan tetap."
              className="px-3 py-1 rounded text-[11px] font-semibold"
              style={{ background: '#7c2d12', color: '#fed7aa', border: '1px solid #c2410c' }}
            >Timpa lagu lama</button>
            <button onClick={() => { const d = dup; setDup(null); void saveNew(d.title, d.slides, true) }} disabled={saving}
              className="px-3 py-1 rounded text-[11px]"
              style={{ background: '#1e2535', color: '#cbd5e1', border: '1px solid #2a3347' }}
            >Simpan sebagai lagu baru</button>
            <button onClick={() => setDup(null)} disabled={saving}
              className="px-3 py-1 rounded text-[11px]"
              style={{ background: '#1e2535', color: '#94a3b8', border: '1px solid #2a3347' }}
            >Batal</button>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mx-5 mb-2 px-3 py-2 rounded-lg text-xs flex items-center gap-3"
            style={{ background: '#3b1515', color: '#fca5a5' }}>
            <span className="flex-1">{error}</span>
            {dbFailed && (
              <button
                onClick={handleAddWithoutSave}
                className="px-3 py-1 rounded text-[11px] font-semibold flex-shrink-0"
                style={{ background: '#7c2d12', color: '#fed7aa', border: '1px solid #c2410c' }}
              >Tambahkan ke ibadah saja (tanpa simpan)</button>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-5 py-3 flex-shrink-0"
          style={{ borderTop: '1px solid #2a3347' }}>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm"
            style={{ background: '#1e2535', color: '#94a3b8', border: '1px solid #2a3347' }}
          >
            Batal
          </button>
          <button
            onClick={() => handleSave()}
            disabled={saving}
            className="px-5 py-2 rounded-lg text-sm font-semibold transition-all"
            style={{
              background: saving ? '#1e3a5f' : '#1d4ed8',
              color: 'white',
              opacity: saving ? 0.7 : 1,
            }}
          >
            {saving ? 'Menyimpan...' : `✓ ${editing ? 'Simpan Perubahan' : 'Simpan Lagu'} (${slides.length} slide)`}
          </button>
        </div>
      </div>
    </div>
  )
}
