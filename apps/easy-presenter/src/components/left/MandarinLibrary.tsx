'use client'

import { useEffect, useMemo, useState, useDeferredValue } from 'react'
import type { ServiceItem, SongSettings } from '../types'
import { hasLookSettings } from '../types'
import { DEFAULT_SONG_BG, DEFAULT_TEXT_STYLE, DEFAULT_MANDARIN_LINES } from '../types'
import {
  applySongSettings, SONG_SETTINGS_SAVED, SONG_ARRANGEMENTS_SAVED, mergeSavedSettings, withArrangements,
  saveSongArrangements, type SongSettingsSavedDetail, type SongArrangementsSavedDetail,
} from '../shared/songSettings'
import { zhSlideText, zhSearchText, zhQueryParts, type ZhRow } from '@/lib/mandarin'
import { ImportMandarinModal } from './ImportMandarinModal'
import { ArrangementModal } from '../center/ArrangementModal'

interface ZhSong {
  id: number
  title: string
  source: string | null
  settings: SongSettings | null
  slides: { label: string; rows: ZhRow[] }[]
}

const ZH_FONT = '"Microsoft YaHei", sans-serif'

/** Mandarin song library — its own table, added to the service as a normal song item */
export function MandarinLibrary({ onAdd }: { onAdd: (item: ServiceItem, hasSavedSettings?: boolean) => void }) {
  const [songs, setSongs]     = useState<ZhSong[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ]             = useState('')
  const [showImport, setShowImport] = useState(false)
  const [confirmId, setConfirmId]   = useState<number | null>(null)
  const [arrSong, setArrSong] = useState<ZhSong | null>(null)

  const fetchSongs = async () => {
    try {
      const res = await fetch('/api/songs-zh/')
      const data = await res.json() as { songs?: ZhSong[] }
      setSongs(data.songs ?? [])
    } catch { /* ignore */ }
    finally { setLoading(false) }
  }
  useEffect(() => { fetchSongs() }, [])

  // Saved presenter defaults (★ Simpan) of a Mandarin song
  useEffect(() => {
    const onSaved = (e: Event) => {
      const { songId, zh, settings } = (e as CustomEvent<SongSettingsSavedDetail>).detail
      if (zh) setSongs(prev => prev.map(s => (s.id === songId ? { ...s, settings: mergeSavedSettings(s.settings, settings) } : s)))
    }
    const onArr = (e: Event) => {
      const d = (e as CustomEvent<SongArrangementsSavedDetail>).detail
      if (d.zh) setSongs(prev => prev.map(s => (s.id === d.songId ? { ...s, settings: withArrangements(s.settings, d) } : s)))
    }
    window.addEventListener(SONG_SETTINGS_SAVED, onSaved)
    window.addEventListener(SONG_ARRANGEMENTS_SAVED, onArr)
    return () => {
      window.removeEventListener(SONG_SETTINGS_SAVED, onSaved)
      window.removeEventListener(SONG_ARRANGEMENTS_SAVED, onArr)
    }
  }, [])

  // Search: title, 汉字, pinyin (with or without tones) or the Indonesian translation
  const index = useMemo(() => songs.map(s => ({ song: s, hay: zhSearchText(s.title, s.slides) })), [songs])
  const dq = useDeferredValue(q)
  const filtered = useMemo(() => {
    const parts = zhQueryParts(dq)
    return parts.length ? index.filter(x => parts.every(p => x.hay.includes(p))).map(x => x.song) : songs
  }, [index, dq, songs])
  const titles = useMemo(() => new Set(songs.map(s => s.title.trim().toLowerCase())), [songs])

  const addToService = (song: ZhSong) => {
    const itemId = `songzh_${song.id}_${Date.now()}`
    const item: ServiceItem = {
      id: itemId,
      songZhId: song.id,
      type: 'song',
      title: song.title,
      subtitle: '中文',
      slides: song.slides.map((s, i) => ({ id: `${itemId}_s${i + 1}`, label: s.label, text: zhSlideText(s.rows) })),
      background: { ...DEFAULT_SONG_BG },
      textStyle: { ...DEFAULT_TEXT_STYLE, mandarin: { ...DEFAULT_MANDARIN_LINES } },
    }
    const withSettings = applySongSettings(item, song.settings)
    // Saved settings from before keep the 3-line layout on
    if (!withSettings.textStyle.mandarin) withSettings.textStyle = { ...withSettings.textStyle, mandarin: { ...DEFAULT_MANDARIN_LINES } }
    onAdd(withSettings, hasLookSettings(song.settings))
  }

  const remove = async (id: number) => {
    const res = await fetch(`/api/songs-zh/${id}/`, { method: 'DELETE' }).catch(() => null)
    if (res?.ok) setSongs(prev => prev.filter(s => s.id !== id))
    setConfirmId(null)
  }

  return (
    <>
      <div className="flex flex-col h-full">
        <div className="p-2 flex-shrink-0 flex gap-1.5">
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg flex-1 min-w-0"
            style={{ background: '#1e2535', border: '1px solid #2a3347' }}>
            <input value={q} onChange={e => setQ(e.target.value)}
              placeholder="Cari 汉字 / pinyin / judul…"
              title="Ketik judul, huruf Mandarin, pinyin (boleh tanpa nada) atau terjemahan"
              className="bg-transparent text-xs focus:outline-none w-full" style={{ color: '#e2e8f0' }} />
          </div>
          <button onClick={() => setShowImport(true)}
            className="px-2 py-1.5 rounded-lg text-xs font-medium flex-shrink-0"
            style={{ background: '#1d4ed8', color: 'white' }} title="Import lagu Mandarin dari PPT / Word">
            ⬆ Import
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-1.5 pb-2 space-y-0.5">
          {loading && <div className="text-center py-6 text-[10px]" style={{ color: '#475569' }}>Memuat lagu…</div>}
          {!loading && filtered.length === 0 && (
            <div className="text-center py-6 px-3 space-y-2">
              <p className="text-[10px]" style={{ color: '#64748b' }}>
                {songs.length === 0 ? 'Belum ada lagu Mandarin' : 'Tidak ada lagu yang cocok'}
              </p>
              {songs.length === 0 && (
                <button onClick={() => setShowImport(true)} className="text-xs px-3 py-1.5 rounded-lg"
                  style={{ background: '#1d4ed8', color: 'white' }}>⬆ Import dari PPT / Word</button>
              )}
            </div>
          )}
          {!loading && filtered.map(song => confirmId === song.id ? (
            <div key={song.id} className="flex items-center gap-2 px-2.5 py-2 rounded-lg"
              style={{ background: '#1f1515', border: '1px solid #3b1515' }}>
              <span className="text-[10px] flex-1 truncate" style={{ color: '#fca5a5', fontFamily: ZH_FONT }}>Hapus &quot;{song.title}&quot;?</span>
              <button onClick={() => remove(song.id)} className="text-[9px] px-2 py-1 rounded font-semibold"
                style={{ background: '#dc2626', color: 'white' }}>Hapus</button>
              <button onClick={() => setConfirmId(null)} className="text-[9px] px-2 py-1 rounded"
                style={{ background: '#1e2535', color: '#94a3b8' }}>Batal</button>
            </div>
          ) : (
            <div key={song.id} className="flex items-center px-2.5 py-1.5 rounded-lg group hover:bg-[#1e2535]">
              <div className="flex-1 min-w-0 mr-2 cursor-pointer" onClick={() => addToService(song)}>
                <div className="text-xs font-medium truncate" style={{ color: '#cbd5e1', fontFamily: ZH_FONT }}>{song.title}</div>
                <div className="text-[10px] truncate" style={{ color: '#475569' }}>
                  {song.slides.length} bagian{song.slides[0]?.rows[0]?.py ? ` · ${song.slides[0].rows[0].py}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
                <button onClick={() => addToService(song)} className="text-[9px] px-2 py-0.5 rounded"
                  style={{ background: '#1d4ed8', color: 'white' }}>+ Ibadah</button>
                <button onClick={() => setArrSong(song)} className="text-[9px] px-1.5 py-0.5 rounded"
                  style={{ background: '#1e2535', color: '#93c5fd' }} title="Atur arrangement (urutan bagian lagu)">♫</button>
                <button onClick={() => setConfirmId(song.id)} className="text-[9px] px-1.5 py-0.5 rounded"
                  style={{ background: '#3b1515', color: '#fca5a5' }} title="Hapus lagu">🗑</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {showImport && (
        <ImportMandarinModal existingTitles={titles} onClose={() => setShowImport(false)} onImported={fetchSongs} />
      )}
      {arrSong && (
        <ArrangementModal
          title={arrSong.title}
          slides={arrSong.slides.map((s, i) => ({ id: String(i), label: s.label, text: '' }))}
          arrangements={arrSong.settings?.arrangements ?? []}
          defaultId={arrSong.settings?.defaultArrangementId}
          savesToSong
          onSave={(list, defaultId) => saveSongArrangements({ id: arrSong.id, zh: true }, list, defaultId)}
          onClose={() => setArrSong(null)}
        />
      )}
    </>
  )
}
