'use client'

import { useState, useEffect, useMemo, useDeferredValue } from 'react'
import { ContextMenu, menuPosFrom, type MenuPos } from '../shared/ContextMenu'
import type { ServiceItem, SongSettings } from '../types'
import { hasLookSettings } from '../types'
import {
  applySongSettings, SONG_SETTINGS_SAVED, SONG_ARRANGEMENTS_SAVED, mergeSavedSettings, withArrangements,
  saveSongArrangements, type SongSettingsSavedDetail, type SongArrangementsSavedDetail,
} from '../shared/songSettings'
import { DEFAULT_SONG_BG, DEFAULT_TEXT_STYLE } from '../types'
import { AddSongModal, SONG_EDITED, type EditableSong } from './AddSongModal'
import { ImportSongsModal } from './ImportSongsModal'
import { ArrangementModal } from '../center/ArrangementModal'
import { SpellReviewModal } from './SpellReviewModal'
import { buildSongIndex, searchSongs, type LyricHit } from '@/lib/songSearch'
import { songAnimationOf, withSongAnimation, SONG_ANIMATION_SAVED, type SongAnimationSavedDetail } from '@/lib/songAnimation'
import { SONG_LYRIC_VIDEO_SAVED, type SongLyricVideoSavedDetail } from '@/lib/lyricVideo'

interface DbSong {
  id: number
  title: string
  artist: string
  settings?: SongSettings | null   // saved presenter defaults
  slides: Array<{ id: number; slide_order: number; label: string; lyrics: string }>
}

interface Props {
  /** hasSavedSettings = song already has presenter defaults in the DB (skip app defaults) */
  onAdd: (item: ServiceItem, hasSavedSettings?: boolean) => void
}

export function SongLibrary({ onAdd }: Props) {
  const [q, setQ]               = useState('')
  const [songs, setSongs]       = useState<DbSong[]>([])
  const [loading, setLoading]   = useState(true)
  const [showAdd, setShowAdd]       = useState(false)
  const [showImport, setShowImport] = useState(false)
  const [editing, setEditing]       = useState<DbSong | null>(null)
  /** Typo review: all songs (null ids) or just the imported ones */
  const [spellReview, setSpellReview] = useState<{ ids?: number[] } | null>(null)
  const [confirmId, setConfirmId]   = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [menu, setMenu] = useState<{ song: DbSong; pos: MenuPos } | null>(null)
  const [arrSong, setArrSong] = useState<DbSong | null>(null)

  const fetchSongs = async () => {
    try {
      const res = await fetch('/api/songs/')
      const data = await res.json() as { songs?: DbSong[] }
      setSongs(data.songs ?? [])
    } catch { /* ignore */ }
    finally { setLoading(false) }
  }

  useEffect(() => { fetchSongs() }, [])

  // Keep cached defaults in sync when a song's settings are saved elsewhere
  useEffect(() => {
    const onSaved = (e: Event) => {
      const { songId, zh, settings } = (e as CustomEvent<SongSettingsSavedDetail>).detail
      if (zh) return
      setSongs(prev => prev.map(s => (s.id === songId ? { ...s, settings: mergeSavedSettings(s.settings, settings) } : s)))
    }
    const onArr = (e: Event) => {
      const d = (e as CustomEvent<SongArrangementsSavedDetail>).detail
      if (d.zh) return
      setSongs(prev => prev.map(s => (s.id === d.songId ? { ...s, settings: withArrangements(s.settings, d) } : s)))
    }
    const onAnim = (e: Event) => {
      const d = (e as CustomEvent<SongAnimationSavedDetail>).detail
      setSongs(prev => prev.map(s => (s.id === d.songId
        ? { ...s, settings: withSongAnimation((s.settings ?? {}) as Record<string, unknown>, d.animation) as unknown as SongSettings }
        : s)))
    }
    window.addEventListener(SONG_SETTINGS_SAVED, onSaved)
    window.addEventListener(SONG_ARRANGEMENTS_SAVED, onArr)
    window.addEventListener(SONG_ANIMATION_SAVED, onAnim)
    const onLv = (e: Event) => {
      const d = (e as CustomEvent<SongLyricVideoSavedDetail>).detail
      setSongs(prev => prev.map(s => (s.id === d.songId
        ? { ...s, settings: { ...(s.settings ?? {}), lyricVideo: d.lyricVideo ?? undefined } as SongSettings }
        : s)))
    }
    window.addEventListener(SONG_LYRIC_VIDEO_SAVED, onLv)
    return () => {
      window.removeEventListener(SONG_LYRIC_VIDEO_SAVED, onLv)
      window.removeEventListener(SONG_ANIMATION_SAVED, onAnim)
      window.removeEventListener(SONG_SETTINGS_SAVED, onSaved)
      window.removeEventListener(SONG_ARRANGEMENTS_SAVED, onArr)
    }
  }, [])

  // Title / artist, then a phrase from the lyrics. Deferred so typing stays smooth on slow PCs
  const index    = useMemo(() => buildSongIndex(songs), [songs])
  const deferredQ = useDeferredValue(q)
  const results  = useMemo(() => searchSongs(index, deferredQ), [index, deferredQ])
  const hits     = useMemo(() => new Map<number, LyricHit>(
    results.flatMap(r => (r.hit ? [[r.song.id, r.hit] as const] : []))), [results])
  const filtered = useMemo(() => results.map(r => r.song), [results])

  const addToService = (song: DbSong) => {
    const itemId = `song_${song.id}_${Date.now()}`
    const item: ServiceItem = {
      id: itemId,
      songId: song.id,
      type: 'song',
      title: song.title,
      subtitle: song.artist || '',
      slides: song.slides.map(s => ({
        // Per service item: the same song can be in the service more than once
        id: `${itemId}_s${s.slide_order}`,
        label: s.label || `Slide ${s.slide_order}`,
        text: s.lyrics,
      })),
      background: { ...DEFAULT_SONG_BG },
      textStyle: { ...DEFAULT_TEXT_STYLE },
    }
    onAdd(applySongSettings(item, song.settings), hasLookSettings(song.settings))
  }

  const handleDelete = async (id: number) => {
    setDeletingId(id)
    try {
      const res = await fetch(`/api/songs/${id}/`, { method: 'DELETE' })
      if (res.ok) {
        setSongs(prev => prev.filter(s => s.id !== id))
        setConfirmId(null)
      }
    } catch { /* ignore */ }
    finally { setDeletingId(null) }
  }

  // A song saved in the editor — from here, the Urutan Ibadah or the slide grid
  useEffect(() => {
    const onEdited = (e: Event) => {
      const edited = (e as CustomEvent<EditableSong>).detail
      setSongs(prev => prev.map(s => s.id !== edited.id ? s : {
        ...s,
        title: edited.title,
        artist: edited.artist,
        slides: edited.slides.map((sl, i) => ({ id: i, slide_order: i + 1, label: sl.label, lyrics: sl.lyrics })),
      }).sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })))
    }
    window.addEventListener(SONG_EDITED, onEdited)
    return () => window.removeEventListener(SONG_EDITED, onEdited)
  }, [])

  const handleAdded = (item: ServiceItem) => {
    const dbId = parseInt(item.id.split('_')[1] ?? '')
    // Songs added without a DB save (fallback) only go to the service, not the library
    if (Number.isNaN(dbId)) { onAdd(item); return }
    setSongs(prev => [...prev, {
      id: dbId,
      title: item.title,
      artist: item.subtitle,
      // saved together with the new song (it reaches the list after the save event)
      settings: item.lyricVideo ? ({ lyricVideo: item.lyricVideo } as SongSettings) : null,
      slides: item.slides.map((s, i) => ({
        id: i,
        slide_order: i + 1,
        label: s.label,
        lyrics: s.text,
      })),
    }])
    onAdd(item)
  }

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Search + Add button */}
        <div className="p-2 flex-shrink-0 space-y-1.5">
          <div className="flex gap-1.5">
            <div
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg flex-1"
              style={{ background: '#1e2535', border: '1px solid #2a3347' }}
            >
              <svg className="w-3 h-3 flex-shrink-0" style={{ color: '#475569' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                value={q}
                onChange={e => setQ(e.target.value)}
                placeholder="Cari judul / potongan lirik..."
                title="Ketik judul, penyanyi, atau frasa lirik (mis. &quot;kasih-Mu sempurna&quot;)"
                className="bg-transparent text-xs focus:outline-none w-full"
                style={{ color: '#e2e8f0' }}
              />
            </div>
            <button
              onClick={() => setSpellReview({})}
              className="px-2 py-1.5 rounded-lg text-xs font-medium flex-shrink-0"
              style={{ background: '#1e2535', color: '#94a3b8', border: '1px solid #2a3347' }}
              title="Periksa ejaan (typo) semua lagu"
            >
              Aa✓
            </button>
            <button
              onClick={() => setShowImport(true)}
              className="px-2 py-1.5 rounded-lg text-xs font-medium flex-shrink-0"
              style={{ background: '#1e2535', color: '#94a3b8', border: '1px solid #2a3347' }}
              title="Import database lagu"
            >
              ⬆
            </button>
            <button
              onClick={() => setShowAdd(true)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold flex-shrink-0"
              style={{ background: '#1d4ed8', color: 'white' }}
              title="Tambah lagu baru"
            >
              +
            </button>
          </div>
        </div>

        {/* Song list */}
        <div className="flex-1 overflow-y-auto px-1.5 pb-2 space-y-0.5">
          {loading && (
            <div className="text-center py-6 text-[10px]" style={{ color: '#475569' }}>Memuat lagu...</div>
          )}
          {!loading && filtered.length === 0 && (
            <div className="text-center py-6 space-y-2">
              <p className="text-[10px]" style={{ color: '#475569' }}>
                {songs.length === 0 ? 'Belum ada lagu' : 'Tidak ada lagu yang cocok'}
              </p>
              {songs.length === 0 && (
                <button
                  onClick={() => setShowAdd(true)}
                  className="text-xs px-3 py-1.5 rounded-lg"
                  style={{ background: '#1d4ed8', color: 'white' }}
                >
                  + Tambah Lagu Pertama
                </button>
              )}
            </div>
          )}
          {!loading && filtered.map(song => (
            <div key={song.id}>
              {/* Normal row */}
              {confirmId !== song.id ? (
                <div
                  className="flex items-center px-2.5 py-1.5 rounded-lg group"
                  style={{ background: menu?.song.id === song.id ? '#1e2535' : 'transparent' }}
                  onContextMenu={e => setMenu({ song, pos: menuPosFrom(e) })}
                  onMouseEnter={e => (e.currentTarget.style.background = '#1e2535')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  <div className="flex-1 min-w-0 mr-2 cursor-pointer" onClick={() => addToService(song)}>
                    <div className="text-xs font-medium truncate" style={{ color: '#cbd5e1' }}>{song.title}</div>
                    <div className="text-[10px] truncate" style={{ color: '#475569' }}>
                      {song.artist || 'No artist'} · {song.slides.length} bagian
                    </div>
                    {/* Lyric match: the whole slide, the matching line(s) highlighted — to cross-check */}
                    {(() => {
                      const hit = hits.get(song.id)
                      if (!hit) return null
                      return (
                        <div className="mt-1 px-2 py-1 rounded text-[10px] leading-snug"
                          style={{ background: '#111827', borderLeft: '2px solid #3b82f6' }}>
                          <div className="text-[9px] font-semibold mb-0.5" style={{ color: '#64748b' }}>{hit.label}</div>
                          {hit.lines.map((line, i) => {
                            const on = hit.matched.includes(i)
                            return (
                              <div key={i} style={{ color: on ? '#bfdbfe' : '#64748b', fontWeight: on ? 600 : 400, whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                                {line}
                              </div>
                            )
                          })}
                        </div>
                      )
                    })()}
                  </div>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
                    <button
                      onClick={() => addToService(song)}
                      className="text-[9px] px-2 py-0.5 rounded"
                      style={{ background: '#1d4ed8', color: 'white' }}
                    >
                      + Ibadah
                    </button>
                    <button
                      onClick={() => setEditing(song)}
                      className="text-[9px] px-1.5 py-0.5 rounded"
                      style={{ background: '#1e2535', color: '#cbd5e1', border: '1px solid #2a3347' }}
                      title="Edit lirik & susunan slide"
                    >
                      ✎
                    </button>
                    <button
                      onClick={() => setConfirmId(song.id)}
                      className="text-[9px] px-1.5 py-0.5 rounded"
                      style={{ background: '#3b1515', color: '#fca5a5' }}
                      title="Hapus lagu"
                    >
                      🗑
                    </button>
                  </div>
                </div>
              ) : (
                /* Confirm delete row */
                <div
                  className="flex items-center gap-2 px-2.5 py-2 rounded-lg"
                  style={{ background: '#1f1515', border: '1px solid #3b1515' }}
                >
                  <span className="text-[10px] flex-1" style={{ color: '#fca5a5' }}>
                    Hapus &quot;{song.title}&quot;?
                  </span>
                  <button
                    onClick={() => handleDelete(song.id)}
                    disabled={deletingId === song.id}
                    className="text-[9px] px-2 py-1 rounded font-semibold"
                    style={{ background: '#dc2626', color: 'white', opacity: deletingId === song.id ? 0.6 : 1 }}
                  >
                    {deletingId === song.id ? '...' : 'Hapus'}
                  </button>
                  <button
                    onClick={() => setConfirmId(null)}
                    className="text-[9px] px-2 py-1 rounded"
                    style={{ background: '#1e2535', color: '#94a3b8' }}
                  >
                    Batal
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {showAdd && (
        <AddSongModal
          onClose={() => setShowAdd(false)}
          onAdded={handleAdded}
        />
      )}

      {menu && (
        <ContextMenu
          pos={menu.pos}
          title={menu.song.title}
          onClose={() => setMenu(null)}
          items={[
            { label: '📝  Edit Lagu', onSelect: () => setEditing(menu.song) },
            { label: '♫  Atur Arrangement', onSelect: () => setArrSong(menu.song) },
            { label: '🗑  Hapus Lagu', onSelect: () => setConfirmId(menu.song.id), danger: true },
          ]}
        />
      )}

      {arrSong && (
        <ArrangementModal
          title={arrSong.title}
          slides={arrSong.slides.map(s => ({ id: String(s.id), label: s.label, text: s.lyrics }))}
          arrangements={arrSong.settings?.arrangements ?? []}
          defaultId={arrSong.settings?.defaultArrangementId}
          savesToSong
          onSave={(list, defaultId) => saveSongArrangements({ id: arrSong.id, zh: false }, list, defaultId)}
          onClose={() => setArrSong(null)}
        />
      )}

      {editing && (
        <AddSongModal
          song={{ ...editing, animation: songAnimationOf(editing.settings), lyricVideo: editing.settings?.lyricVideo ?? null }}
          onClose={() => setEditing(null)}
        />
      )}

      {showImport && (
        <ImportSongsModal
          onClose={() => setShowImport(false)}
          onImported={fetchSongs}
          onReviewSpelling={ids => { setShowImport(false); setSpellReview({ ids }) }}
        />
      )}

      {spellReview && (
        <SpellReviewModal
          ids={spellReview.ids}
          onClose={() => setSpellReview(null)}
          onChanged={fetchSongs}
        />
      )}
    </>
  )
}
