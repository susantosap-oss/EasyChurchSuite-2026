'use client'

import React, { useState, useRef, useEffect } from 'react'
import type { ServiceItem, TextStyle, TextAnimation, MediaControl, MediaStatus, SlideBackground, ImageFill } from '../types'
import { pickedBackground, songIdOf, resolveImageFill, resolveTextStyle, textEffectStyle, IMAGE_FILL_LABEL } from '../types'
import { SlideGrid } from './SlideGrid'
import { SlideCanvas } from '../shared/SlideCanvas'
import {
  BackgroundPlaylistPanel, BackgroundLibraryPanel, PanelHeader, playlistInsert, playlistStep, type BgLibrary,
} from './BackgroundPanels'
import { saveSongSettings } from '../shared/songSettings'
import { TextAnimationPanel } from './TextAnimationPanel'
import { MediaRemote } from './MediaRemote'
import { FontDropdown } from '../shared/FontDropdown'
import { FontSizeControl } from '../shared/FontSizeControl'
import { playOrder, nextGroupStart, groupKind, JUMP_KEYS } from '@/lib/arrangement'

interface Props {
  item: ServiceItem
  activeSlideId: string
  liveSlideId: string | null
  isLive: boolean                        // global live state
  onSelectSlide: (id: string) => void   // single click — preview only
  onGoLiveSlide: (id: string) => void   // double click / Ctrl+Z — go live
  onGoLiveBackground: (bgId: string) => void  // double click in Background Playlist — background on air
  onClearLive: () => void               // Ctrl+C — clear text / page, keep background
  isClearLive: boolean                  // current clear-text state
  /** The other Clear layers: background (toggle), props (switch all off), everything */
  clearLayers: { bg: boolean; propsOn: boolean; onBg: () => void; onProps: () => void; onAll: () => void }
  onEditSlide: (slideId: string) => void
  onEditSong: () => void                 // whole song text (Edit Lagu)
  onUpdateSlide: (slideId: string, updates: Partial<ServiceItem['slides'][0]>) => void
  bgLibrary: BgLibrary
  onUpdateItem: (patch: Partial<ServiceItem>) => void   // applies to this item
  onUpdateTextStyle: (style: Partial<TextStyle>) => void
  onUpdateGroupAnimation: (group: string, anim: TextAnimation | null) => void
  mediaControl: MediaControl
  mediaStatus: MediaStatus
  onMediaControl: (patch: Partial<MediaControl>) => void
  /** Store a background as the Settings default for new songs / scripture */
  onSaveDefaultBackground: (kind: 'song' | 'scripture', bg: SlideBackground) => Promise<void>
  /** Settings default for the sides of 4:3 presentation pages */
  defaultImageFill: ImageFill
  /** Songs: pick an arrangement (undefined = Default) / open the arrangement editor */
  onSetArrangement: (id: string | undefined) => void
  onEditArrangements: () => void
  /** Songs: open / close the Video Lirik panel */
  onLyricVideo?: () => void
  /** Video Lirik with several parts on the live slide: ←/→ step through them first. true = handled */
  onLyricStep?: (dir: 1 | -1) => boolean
}

/** Width / height of a picture (null until loaded / when it fails) */
function useImageRatio(url: string | undefined): number | null {
  const [ratio, setRatio] = useState<{ url: string; r: number } | null>(null)
  useEffect(() => {
    if (!url) return
    let alive = true
    const img = new Image()
    img.onload = () => { if (alive && img.naturalHeight) setRatio({ url, r: img.naturalWidth / img.naturalHeight }) }
    img.src = url
    return () => { alive = false }
  }, [url])
  return ratio && ratio.url === url ? ratio.r : null
}

const TYPE_BADGE: Record<string, { label: string; color: string }> = {
  song:         { label: 'LAGU',       color: '#3b82f6' },
  scripture:    { label: 'ALKITAB',    color: '#22c55e' },
  announcement: { label: 'PENGUMUMAN', color: '#f59e0b' },
  media:        { label: 'MEDIA',      color: '#a855f7' },
}

export function CenterPanel({
  item, activeSlideId, liveSlideId, isLive,
  onSelectSlide, onGoLiveSlide, onGoLiveBackground, onClearLive, isClearLive, clearLayers, onEditSlide, onEditSong, bgLibrary, onUpdateItem, onUpdateTextStyle, onUpdateGroupAnimation,
  mediaControl, mediaStatus, onMediaControl, onSaveDefaultBackground, defaultImageFill, onSetArrangement, onEditArrangements, onLyricVideo, onLyricStep,
}: Props) {
  const badge        = TYPE_BADGE[item.type] ?? TYPE_BADGE.announcement!
  const hasOverrides = item.slides.some(s => s.backgroundOverride || s.textStyleOverride)
  // Presentation decks (PDF pages) behave like normal slides, not a media player
  const isDeck       = item.type === 'media' && item.mediaType === 'slides'
  // Deck pages that are not 16:9 (4:3): sides filled by blur / blurred background / black
  const pageRatio    = useImageRatio(isDeck ? item.slides[0]?.image : undefined)
  const isNarrowDeck = isDeck && pageRatio !== null && Math.abs(pageRatio - 16 / 9) > 0.04
  const deckFill     = resolveImageFill(item, defaultImageFill)
  const deckGridBg   = isDeck && deckFill === 'bg' ? pickedBackground(item) ?? item.background : item.background
  const isMedia      = item.type === 'media' && !isDeck
  const isSong       = item.type === 'song'

  // Whether THIS item is currently on live output
  // Played order — a song's arrangement may repeat groups (each appearance has its own slide id)
  const play        = playOrder(item)
  const isSongLive  = isLive && play.slides.some(s => s.id === liveSlideId)
  const isScripture = item.type === 'scripture'
  const activeSlide = play.slides.find(s => s.id === activeSlideId) ?? play.slides[0] ?? null

  // Scripture monitor: auto-shrink font so text always fits without clipping
  const monitorAreaRef = useRef<HTMLDivElement>(null)
  const textRef        = useRef<HTMLParagraphElement>(null)
  const [autoFontSize, setAutoFontSize] = useState<number | null>(null)

  useEffect(() => {
    if (!isScripture) return
    const id = setTimeout(() => {
      const p    = textRef.current
      const area = monitorAreaRef.current
      if (!p || !area) return

      p.style.fontSize = ''                       // reset to CSS clamp value
      const availH = area.clientHeight - 80       // minus padding (py-6=48) + label (~32)

      if (p.offsetHeight <= availH) { setAutoFontSize(null); return }

      // Binary search: find largest font that fits
      let lo = 12, hi = 64
      while (lo < hi - 1) {
        const mid = (lo + hi) >> 1
        p.style.fontSize = `${mid}px`
        if (p.offsetHeight <= availH) lo = mid
        else hi = mid
      }
      p.style.fontSize = ''
      setAutoFontSize(lo)
    }, 40)
    return () => clearTimeout(id)
  }, [activeSlide?.text, isScripture])

  const [songSave, setSongSave] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const canSaveSong = isSong && (!!songIdOf(item) || !!item.songZhId)

  useEffect(() => { setSongSave('idle') }, [item.id])

  const handleSaveSong = async () => {
    setSongSave('saving')
    try {
      await saveSongSettings(item)
      setSongSave('saved')
      setTimeout(() => setSongSave(cur => (cur === 'saved' ? 'idle' : cur)), 2500)
    } catch {
      setSongSave('error')
    }
  }

  // Background Playlist | Font tab (songs). Tap Tempo is hidden (not used in services).
  const [bgTab, setBgTab] = useState<'playlist' | 'font'>('playlist')

  const [numpadDisplay, setNumpadDisplay] = useState('')
  const numpadBufferRef = useRef('')
  const numpadTimerRef  = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Clear numpad buffer when item changes
  useEffect(() => {
    numpadBufferRef.current = ''
    setNumpadDisplay('')
    if (numpadTimerRef.current) clearTimeout(numpadTimerRef.current)
  }, [item.id])

  // Slide number: type the digits (Numpad or the number row), then Enter → that slide LIVE at once (the
  // number on the slide thumbnails, in played order). Backspace edits, Esc cancels; digits without Enter
  // are dropped after 4 s. Capture phase + stop on Enter: it runs before the other Enter shortcuts
  // (e.g. the verse list in Alkitab), so "10 Enter" never also puts a verse on air.
  useEffect(() => {
    if (isMedia) return
    const slides = playOrder(item).slides
    const setBuffer = (v: string) => {
      numpadBufferRef.current = v
      setNumpadDisplay(v)
      if (numpadTimerRef.current) clearTimeout(numpadTimerRef.current)
      if (v) numpadTimerRef.current = setTimeout(() => setBuffer(''), 4000)
    }
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable)) return
      if (e.ctrlKey || e.altKey || e.metaKey) return
      const typing = numpadBufferRef.current !== ''
      if (/^\d$/.test(e.key) && !e.shiftKey && (e.code.startsWith('Numpad') || e.code.startsWith('Digit'))) {
        e.preventDefault()
        if (numpadBufferRef.current.length < 3) setBuffer(numpadBufferRef.current + e.key)
        return
      }
      if (!typing) return
      if (e.key === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault(); e.stopImmediatePropagation()
        const n = parseInt(numpadBufferRef.current, 10) - 1
        setBuffer('')
        if (n >= 0 && n < slides.length) onGoLiveSlide(slides[n]!.id)
      } else if (e.key === 'Backspace') {
        e.preventDefault(); e.stopImmediatePropagation()
        setBuffer(numpadBufferRef.current.slice(0, -1))
      } else if (e.key === 'Escape') {
        e.preventDefault(); e.stopImmediatePropagation()
        setBuffer('')
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [isMedia, item, onGoLiveSlide])

  // Keyboard shortcuts — all non-media items
  // latest handler without re-binding the keys (it changes with every part on air)
  const lyricStepRef = useRef(onLyricStep)
  lyricStepRef.current = onLyricStep
  useEffect(() => {
    if (isMedia) return
    const slides  = playOrder(item).slides
    // prev / next slide in play order (live song follows live)
    const step = (dir: -1 | 1) => {
      if (isSongLive && lyricStepRef.current?.(dir)) return
      const curIdx = slides.findIndex(s => s.id === activeSlideId)
      const nextIdx = curIdx + dir
      if (nextIdx < 0 || nextIdx >= slides.length) return
      const nextId = slides[nextIdx]!.id
      if (isSongLive) onGoLiveSlide(nextId)
      else            onSelectSlide(nextId)
    }
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName ?? ''
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return
      // (Presentation pointer buttons are handled in UnifiedLayout — they drive the deck on air)
      if (e.defaultPrevented) return

      // Song-only shortcuts
      if (isSong && e.ctrlKey && e.code === 'KeyZ' && !e.shiftKey) { e.preventDefault(); onGoLiveSlide(activeSlideId); return }
      // Clear text / page (background stays) — songs, scripture and presentation decks
      if ((isSong || isScripture || isDeck) && e.ctrlKey && e.key === 'c') { e.preventDefault(); onClearLive(); return }

      if (e.ctrlKey || e.altKey || e.metaKey) return
      if ((e.target as HTMLElement | null)?.isContentEditable) return

      // Songs: V / C / B / P — jump to the next Verse / Chorus / Bridge / Pre-Chorus (no Shift, no repeat)
      const kind = isSong && !e.shiftKey ? JUMP_KEYS[e.code] : undefined
      if (kind) {
        e.preventDefault()
        if (e.repeat) return
        const target = nextGroupStart(item, activeSlideId, l => groupKind(l) === kind)
        if (target) (isSongLive ? onGoLiveSlide : onSelectSlide)(target)
        return
      }

      // ← / → and the left-hand A / D (physical keys, so Caps Lock doesn't matter): -1 prev, +1 next.
      // A/D ignore key auto-repeat so holding the key can't race through the song.
      const dir: -1 | 1 | 0 =
        e.key === 'ArrowLeft'  || (e.code === 'KeyA' && !e.repeat) ? -1 :
        e.key === 'ArrowRight' || (e.code === 'KeyD' && !e.repeat) ?  1 : 0
      if ((e.code === 'KeyA' || e.code === 'KeyD') && e.repeat) { e.preventDefault(); return }

      // Shift + ←/→ or Shift + A/D — prev / next background in playlist
      if (e.shiftKey && dir) {
        e.preventDefault()
        onUpdateItem({ activeBgId: playlistStep(item.bgPlaylist ?? [], item.activeBgId, dir) })
        return
      }

      // ←/→ or A/D — prev / next slide
      if (dir) {
        e.preventDefault()
        step(dir)
        return
      }

    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMedia, isSong, isScripture, isDeck, activeSlideId, isSongLive, item, onGoLiveSlide, onSelectSlide, onClearLive, item.bgPlaylist, item.activeBgId, onUpdateItem])

  return (
    <div className="flex-1 flex flex-col overflow-hidden min-w-0" style={{ background: '#0f1117' }}>
      {/* ── Toolbar ── */}
      <div className="flex items-center gap-2 px-4 h-11 flex-shrink-0"
        style={{ background: '#161b27', borderBottom: '1px solid #2a3347' }}>
        <span className="text-[10px] font-bold px-2 py-0.5 rounded flex-shrink-0"
          style={{ background: `${badge.color}22`, color: badge.color }}>
          {badge.label}
        </span>
        <span className="text-sm font-semibold truncate" style={{ color: '#f1f5f9' }}>{item.title}</span>
        {item.subtitle && (
          <span className="text-xs flex-shrink-0" style={{ color: '#475569' }}>— {item.subtitle}</span>
        )}
        <div className="flex-1" />
        {isSong && (
          <select
            value={item.arrangementId && item.arrangements?.some(a => a.id === item.arrangementId) ? item.arrangementId : ''}
            onChange={e => {
              if (e.target.value === '__edit__') { onEditArrangements(); return }
              onSetArrangement(e.target.value || undefined)
            }}
            title="Arrangement: urutan bagian lagu (Verse, Chorus, Bridge…) untuk ibadah ini"
            className="text-xs px-1.5 py-1 rounded flex-shrink-0 max-w-[160px]"
            style={{ background: item.arrangementId ? '#1e3a5f' : '#1e2535', color: item.arrangementId ? '#93c5fd' : '#94a3b8', border: '1px solid #2a3347' }}
          >
            <option value="">Urutan: Default</option>
            {(item.arrangements ?? []).map(a => <option key={a.id} value={a.id}>Urutan: {a.name}</option>)}
            <option value="__edit__">✎ Atur arrangement…</option>
          </select>
        )}
        {isSong && onLyricVideo && (
          <button onClick={onLyricVideo}
            title="Video Lirik: video teks transparan (After Effects) menggantikan teks ECS di output"
            className="text-xs px-2 py-1 rounded flex-shrink-0"
            style={{ background: item.lyricVideo && !item.lyricVideo.off ? '#4c1d95' : '#1e2535', color: item.lyricVideo && !item.lyricVideo.off ? '#ddd6fe' : '#94a3b8', border: '1px solid #2a3347' }}
          >🎬{item.lyricVideo ? (item.lyricVideo.off ? ' Mati' : ' Video') : ''}</button>
        )}
        {isSong && (
          <button
            onClick={handleSaveSong}
            disabled={!canSaveSong || songSave === 'saving'}
            title={canSaveSong
              ? 'Simpan background, playlist & animasi sebagai default lagu ini di database'
              : 'Lagu demo — tambahkan lagu dari Pustaka agar bisa disimpan'}
            className="text-xs px-2.5 py-1 rounded flex-shrink-0 transition-colors"
            style={{
              background: songSave === 'saved' ? '#14532d' : songSave === 'error' ? '#3b1515' : '#1e2535',
              color:      !canSaveSong ? '#475569' : songSave === 'saved' ? '#86efac' : songSave === 'error' ? '#fca5a5' : '#ffffff',
              border:     '1px solid #2a3347',
            }}
          >{songSave === 'saving' ? 'Menyimpan…' : songSave === 'saved' ? '✓ Tersimpan' : songSave === 'error' ? '✕ Gagal simpan' : '💾 Simpan ke Lagu'}</button>
        )}
        {hasOverrides && (
          <span className="text-[9px] px-1.5 py-0.5 rounded flex-shrink-0"
            style={{ background: '#f59e0b22', color: '#f59e0b' }}>
            ada override
          </span>
        )}
        {numpadDisplay && (
          <span className="text-xs font-mono px-2 py-0.5 rounded flex-shrink-0"
            style={{ background: '#1e3a5f', color: '#60a5fa', border: '1px solid #2563eb' }}>
            → slide {numpadDisplay} <span style={{ color: '#94a3b8' }}>· Enter = LIVE</span>
          </span>
        )}
        {!isMedia && (
          <span className="text-xs flex-shrink-0" style={{ color: '#374151' }}>
            {play.slides.length} slide{play.slides.length !== 1 ? 's' : ''}
          </span>
        )}

        {/* Clear per layer: Semua · Teks/Slide · Background · Props */}
        <div className="flex items-center flex-shrink-0 rounded overflow-hidden" style={{ border: '1px solid #3b1515' }}>
          <span className="text-[10px] px-1.5 self-stretch flex items-center" style={{ background: '#1e1215', color: '#94a3b8' }}>Clear</span>
          {(() => {
            const textCleared = isClearLive
            const allCleared  = textCleared && clearLayers.bg && !clearLayers.propsOn
            const seg = (on: boolean) => ({
              background: on ? '#7c2d12' : '#1e1215',
              color:      on ? '#fed7aa' : '#f87171',
              borderLeft: '1px solid #3b1515',
            })
            return (<>
              <button onClick={clearLayers.onAll} title="Clear semua layer: teks, background & props — klik lagi untuk tampilkan teks & background"
                className="text-xs px-2 py-1 transition-colors" style={seg(allCleared)}>Semua</button>
              {(isSong || isScripture || isDeck) && (
                <button
                  onClick={onClearLive}
                  title={isDeck
                    ? 'Clear slide: layar menampilkan background playlist (Ctrl+C) — klik 2× slide untuk tayang lagi'
                    : 'Clear teks output, background tetap (Ctrl+C)'}
                  className="text-xs px-2 py-1 transition-colors" style={seg(textCleared)}
                >{isDeck ? 'Slide' : 'Teks'}</button>
              )}
              <button onClick={clearLayers.onBg} title="Clear background: hitam (atau warna chroma), teks tetap"
                className="text-xs px-2 py-1 transition-colors" style={seg(clearLayers.bg)}>BG</button>
              <button onClick={clearLayers.onProps} disabled={!clearLayers.propsOn} title="Matikan semua props (Shift+L)"
                className="text-xs px-2 py-1 transition-colors"
                style={{ ...seg(false), color: clearLayers.propsOn ? '#f87171' : '#4b5563' }}>Props</button>
            </>)
          })()}
        </div>

        {/* Go Live shortcut hint + button */}
        {isSong && (
          <button
            onClick={() => onGoLiveSlide(activeSlideId)}
            title="Go Live slide ini (Ctrl+Z)"
            className="text-xs px-2.5 py-1 rounded flex-shrink-0 transition-colors"
            style={{
              background: isSongLive ? '#14532d' : '#1e2535',
              color:      isSongLive ? '#86efac' : '#94a3b8',
              border:     `1px solid ${isSongLive ? '#166534' : '#2a3347'}`,
            }}
          >▶ Live  <span style={{ opacity: 0.5, fontSize: 9 }}>Ctrl+Z</span></button>
        )}

        {!isMedia && (
          <button
            onClick={() => onEditSlide(activeSlideId)}
            className="text-xs px-2.5 py-1 rounded flex-shrink-0 transition-colors"
            style={{ background: '#1e2535', color: '#3b82f6', border: '1px solid #2a3347' }}
          >Edit</button>
        )}
      </div>

      {/* ── SCRIPTURE FULL-PANEL MONITOR VIEW ── */}
      {isScripture ? (
        <div className="flex-1 flex flex-col overflow-x-hidden overflow-y-auto min-h-0">
        <div className="flex flex-col overflow-hidden min-h-0" style={{ flex: '50 1 0', minHeight: 260 }}>
          {/* Monitor canvas — fills all available space */}
          <div ref={monitorAreaRef} className="flex-1 relative overflow-hidden m-3 mb-2 rounded-2xl min-h-0 cursor-pointer"
            onDoubleClick={() => onGoLiveSlide(activeSlideId)}
            title="Klik 2× untuk Go Live"
            style={{
              background: '#0a0f1a',
              border:    isSongLive ? '2px solid #dc2626' : '2px solid #2a3347',
              boxShadow: isSongLive ? '0 0 28px rgba(220,38,38,0.3)' : 'none',
            }}
          >
            {/* Background layer — same renderer as output (solid/gradient/image/video/animated) */}
            <div className="absolute inset-0" style={{ zIndex: 0 }}>
              <SlideCanvas text=""
                background={pickedBackground(item) ?? activeSlide?.backgroundOverride ?? item.background}
                textStyle={item.textStyle} />
            </div>

            {/* Verse text — centered, auto-fit font */}
            <div className="absolute inset-0 flex flex-col items-center justify-center px-8 py-6"
              style={{ zIndex: 2 }}>
              <p ref={textRef} style={{
                fontFamily:       item.textStyle.fontFamily,
                fontSize:         autoFontSize != null ? `${autoFontSize}px` : 'clamp(22px, 3.8vw, 72px)',
                fontWeight:       item.textStyle.fontWeight,
                fontStyle:        item.textStyle.fontStyle ?? 'normal',
                textAlign:        item.textStyle.textAlign,
                color:            item.textStyle.color,
                lineHeight:       item.textStyle.lineHeight,
                whiteSpace:       'pre-line',
                ...textEffectStyle(item.textStyle),
                margin:           0,
                maxWidth:         '100%',
              }}>
                {activeSlide?.text ?? ''}
              </p>
              {activeSlide?.label && (
                <p className="mt-4 text-sm font-semibold"
                  style={{ color: item.textStyle.color, opacity: 0.6 }}>
                  {activeSlide.label}
                </p>
              )}
            </div>

            {/* LIVE indicator */}
            {isSongLive && (
              <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 px-2 py-1 rounded-lg"
                style={{ background: 'rgba(0,0,0,0.65)', zIndex: 3 }}>
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                <span className="text-[10px] font-bold" style={{ color: '#fca5a5' }}>LIVE</span>
              </div>
            )}
          </div>

          {/* Controls strip */}
          <div className="px-3 pb-3 space-y-2 flex-shrink-0">
            {/* Go Live button */}
            <button
              onClick={() => onGoLiveSlide(activeSlideId)}
              className="w-full py-2 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-all"
              style={{
                background: isSongLive ? '#14532d' : '#1d4ed8',
                color:      'white',
                border:     `1px solid ${isSongLive ? '#166534' : '#1e40af'}`,
              }}
            >
              <span className="w-1.5 h-1.5 rounded-full"
                style={{ background: isSongLive ? '#86efac' : '#93c5fd' }} />
              {isSongLive ? 'Sudah Live — klik ayat lain untuk ganti' : '▶ Go Live — tampilkan ke output (atau klik 2× layar)'}
            </button>

            {/* Verse selector (multiple slides) */}
            {item.slides.length > 1 && (
              <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                {item.slides.map(s => (
                  <div
                    key={s.id}
                    onClick={() => { if (isSongLive) onGoLiveSlide(s.id); else onSelectSlide(s.id) }}
                    onDoubleClick={() => onGoLiveSlide(s.id)}
                    title="Klik 2× untuk Go Live"
                    className="flex-shrink-0 px-3 py-1.5 rounded-lg cursor-pointer"
                    style={{
                      background: s.id === activeSlideId ? '#1e3a5f' : '#1e2535',
                      border:     `1px solid ${s.id === activeSlideId ? '#2563eb' : '#2a3347'}`,
                    }}
                  >
                    <div className="text-[10px] font-semibold"
                      style={{ color: s.id === activeSlideId ? '#93c5fd' : '#64748b' }}>
                      {s.label}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

          {/* ── BACKGROUND PLAYLIST + LIBRARY — same as songs ── */}
          <BackgroundPlaylistPanel
            playlist={item.bgPlaylist ?? []}
            activeBgId={item.activeBgId}
            isLive={isSongLive}
            onUpdate={onUpdateItem}
            onGoLive={onGoLiveBackground}
            onUploadFiles={bgLibrary.addUploads}
            defaultLabel="Alkitab"
            onSaveDefault={bg => onSaveDefaultBackground('scripture', bg)}
          />
          <BackgroundLibraryPanel
            lib={bgLibrary}
            onAddToPlaylist={entry => onUpdateItem({ bgPlaylist: playlistInsert(item.bgPlaylist ?? [], entry) })}
          />
        </div>

      ) : isMedia ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 overflow-hidden">
          {item.mediaType === 'ppt' && (
            <div className="text-center space-y-3">
              <div className="text-5xl">📊</div>
              <p className="text-sm font-semibold" style={{ color: '#f1f5f9' }}>{item.title}</p>
              <div className="px-4 py-3 rounded-xl text-xs text-left"
                style={{ background: '#1a2235', border: '1px solid #2a3347', color: '#94a3b8', maxWidth: 360 }}>
                <p className="font-semibold mb-1" style={{ color: '#f59e0b' }}>PowerPoint</p>
                <p>File PPT/PPTX belum bisa ditampilkan langsung.</p>
                <p className="mt-1" style={{ color: '#475569' }}>
                  Di PowerPoint: File → Save As → PDF, lalu import PDF-nya di tab Media — tiap halaman otomatis jadi slide.
                </p>
              </div>
              <button
                onClick={() => onGoLiveSlide(item.slides[0]?.id ?? '')}
                className="px-4 py-2 rounded-lg text-xs font-semibold"
                style={{ background: '#a855f7', color: 'white' }}
              >▶ Go Live (slide pertama)</button>
            </div>
          )}

          {item.mediaType === 'image' && item.mediaUrl && (
            <div className="relative w-full h-full flex flex-col items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.mediaUrl} alt={item.title}
                className="max-w-full max-h-full rounded-xl object-contain"
                style={{ maxHeight: 'calc(100% - 48px)' }} />
              <button
                onClick={() => onGoLiveSlide(item.slides[0]?.id ?? '')}
                className="mt-3 px-4 py-2 rounded-lg text-xs font-semibold flex-shrink-0"
                style={{ background: '#a855f7', color: 'white' }}
              >▶ Go Live — ke Output</button>
            </div>
          )}

          {item.mediaType === 'video' && item.mediaUrl && (
            <div className="relative w-full h-full flex flex-col items-center justify-center gap-3">
              <MediaRemote
                key={item.mediaUrl}
                url={item.mediaUrl}
                isLive={isSongLive}
                control={mediaControl}
                status={mediaStatus}
                onControl={onMediaControl}
                onGoLive={time => {
                  onGoLiveSlide(item.slides[0]?.id ?? '')
                  onMediaControl({ playing: true, seek: { url: item.mediaUrl!, time, nonce: Date.now() } })
                }}
              />
            </div>
          )}

          {item.mediaType === 'pdf' && item.mediaUrl && (
            <div className="relative w-full h-full flex flex-col gap-2">
              <iframe
                src={item.mediaUrl}
                className="flex-1 w-full rounded-xl"
                style={{ border: 'none', background: '#1a1a1a', minHeight: 0 }}
                title={item.title}
              />
              <button
                onClick={() => onGoLiveSlide(item.slides[0]?.id ?? '')}
                className="px-4 py-2 rounded-lg text-xs font-semibold flex-shrink-0"
                style={{ background: '#a855f7', color: 'white' }}
              >▶ Go Live — ke Output</button>
            </div>
          )}

          {item.mediaType && !item.mediaUrl && (
            <div className="text-center space-y-2">
              <div className="text-4xl">❌</div>
              <p className="text-xs" style={{ color: '#94a3b8' }}>File media tidak tersedia</p>
            </div>
          )}
        </div>
      ) : (
        // Sections share the height by ratio but never shrink below a usable minimum —
        // on short screens (1366×768, 150% scaling) the column scrolls instead of squashing them
        <div className="flex-1 flex flex-col overflow-x-hidden overflow-y-auto min-h-0">
          {/* ── SLIDE GRID — 50 (presentation decks: full height) ── */}
          <div className="overflow-hidden min-h-0" style={{ flex: '50 1 0', minHeight: 180 }}>
            <SlideGrid
              slides={play.slides}
              playMeta={play.meta}
              activeSlideId={activeSlideId}
              liveSlideId={liveSlideId}
              background={deckGridBg}
              imageFill={isDeck ? deckFill : undefined}
              textStyle={item.textStyle}
              onSelect={onSelectSlide}
              onGoLive={onGoLiveSlide}
              isItemLive={isSongLive}
              onEditSlide={isMedia ? undefined : onEditSlide}
              onEditAll={isSong && !item.songZhId ? onEditSong : undefined}
              groupAnimations={item.groupAnimations}
            />
          </div>

          {/* ── PRESENTATION DECK: background shown while the deck is cleared (Ctrl+C) ── */}
          {isDeck && (<>
            {isNarrowDeck && (
              <div className="flex items-center gap-2 px-3 py-1.5 flex-shrink-0 flex-wrap"
                style={{ background: '#161b27', borderTop: '1px solid #2a3347' }}>
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ background: '#3b2f0b', color: '#fcd34d' }}>
                  {Math.abs(pageRatio! - 4 / 3) < 0.04 ? '4:3' : 'Bukan 16:9'}
                </span>
                <span className="text-[10px]" style={{ color: '#94a3b8' }}>Isi samping slide:</span>
                {(['blur', 'bg', 'black'] as const).map(f => {
                  const on = (item.imageFill ?? defaultImageFill) === f
                  return (
                    <button key={f} onClick={() => onUpdateItem({ imageFill: f })}
                      title={f === 'bg' ? 'Background yang dipilih di Background Playlist, di-blur (belum ada pilihan → Blur slide)' :
                        f === 'blur' ? 'Slide itu sendiri diperbesar dan di-blur di belakangnya' : 'Bar hitam di kiri-kanan'}
                      className="text-[10px] px-2 py-0.5 rounded font-semibold"
                      style={{ background: on ? '#1d4ed8' : '#1e2535', color: on ? '#fff' : '#94a3b8', border: '1px solid #2a3347' }}
                    >{IMAGE_FILL_LABEL[f]}</button>
                  )
                })}
                {item.imageFill === 'bg' && !pickedBackground(item) && (
                  <span className="text-[9px]" style={{ color: '#fbbf24' }}>Pilih background di playlist di bawah (klik 1×) — sementara pakai Blur slide</span>
                )}
                {item.imageFill === undefined && (
                  <span className="text-[9px]" style={{ color: '#475569' }}>default dari Pengaturan</span>
                )}
              </div>
            )}
            <BackgroundPlaylistPanel
              playlist={item.bgPlaylist ?? []}
              activeBgId={item.activeBgId}
              isLive={isSongLive && isClearLive}
              onUpdate={onUpdateItem}
              onGoLive={onGoLiveBackground}
              onUploadFiles={bgLibrary.addUploads}
              hint="Tampil saat Clear Slide (Ctrl+C) · 2× = tayangkan background"
            />
            <BackgroundLibraryPanel
              lib={bgLibrary}
              onAddToPlaylist={entry => onUpdateItem({ bgPlaylist: playlistInsert(item.bgPlaylist ?? [], entry) })}
            />
          </>)}

          {!isDeck && (<>
          {/* ── BACKGROUND PLAYLIST | FONT — 25 ── */}
          <div className="flex flex-col min-h-0 overflow-hidden" style={{ flex: '25 1 0', minHeight: 140 }}>
            {(() => {
              // Real tabs: boxed, the open one filled blue, a divider after them
              const tabs = isSong ? (
                <div className="flex items-end gap-1 h-full flex-shrink-0 -ml-1 pt-1">
                  {([['playlist', '🖼 Background Playlist'], ['font', '🔤 Font']] as const).map(([id, label]) => {
                    const on = bgTab === id
                    return (
                      <button key={id} onClick={() => setBgTab(id)}
                        className="text-[10px] font-bold uppercase tracking-wider h-full px-3 flex items-center flex-shrink-0 whitespace-nowrap rounded-t-md"
                        style={{
                          background: on ? '#1d4ed8' : '#0f1117',
                          color:      on ? '#ffffff' : '#94a3b8',
                          border:     `1px solid ${on ? '#3b82f6' : '#2a3347'}`,
                          borderBottom: 'none',
                        }}>
                        {label}
                      </button>
                    )
                  })}
                  <span className="self-center w-px h-4 ml-1.5" style={{ background: '#475569' }} />
                </div>
              ) : undefined
              return (
                <>
                  {(!isSong || bgTab === 'playlist') && (
                    <BackgroundPlaylistPanel
                      embedded
                      title={tabs}
                      playlist={item.bgPlaylist ?? []}
                      activeBgId={item.activeBgId}
                      isLive={isSongLive}
                      onUpdate={onUpdateItem}
                      onGoLive={onGoLiveBackground}
                      onUploadFiles={bgLibrary.addUploads}
                      {...(isSong ? { defaultLabel: 'Lagu', onSaveDefault: (bg: SlideBackground) => onSaveDefaultBackground('song', bg) } : {})}
                    />
                  )}
                  {/* Font tab — pick from the dropdown, applied to every slide at once (live output follows) */}
                  {isSong && bgTab === 'font' && (() => {
                    const ownFont = item.slides.filter(sl => sl.textStyleOverride?.fontFamily).length
                    const ownSize = item.slides.filter(sl => sl.textStyleOverride?.fontSize != null).length
                    // Set on the song, and slides with their own value for these keys follow too ("semua slide")
                    const applyPatch = (patch: Partial<TextStyle>) => onUpdateItem({
                      textStyle: { ...item.textStyle, ...patch },
                      slides: item.slides.map(sl => {
                        const o = sl.textStyleOverride
                        if (!o || !Object.keys(patch).some(k => k in o)) return sl
                        const rest = { ...o }
                        for (const k of Object.keys(patch)) delete rest[k as keyof TextStyle]
                        return { ...sl, textStyleOverride: Object.keys(rest).length ? rest : undefined }
                      }),
                    })
                    const applyAll = <K extends 'fontFamily' | 'fontSize'>(key: K, val: TextStyle[K]) => applyPatch({ [key]: val })
                    const applyFont = (fontFamily: string) => applyAll('fontFamily', fontFamily)
                    const ts = item.textStyle
                    const shadowPct = ts.shadowStrength ?? 50
                    const strokePx  = ts.outlineWidth ?? 2
                    const styleCol = (
                      <div className="flex flex-col gap-1.5 flex-shrink-0" style={{ width: 'min(250px, 34%)' }}>
                        <span className="text-[9px] uppercase tracking-widest" style={{ color: '#64748b' }}>Gaya huruf</span>
                        <div className="flex gap-1">
                          {([['normal', 'Normal'], ['bold', 'Bold']] as const).map(([w, label]) => (
                            <button key={w} onClick={() => applyPatch({ fontWeight: w })}
                              className="flex-1 text-[11px] py-1 rounded"
                              style={{
                                fontWeight: w === 'bold' ? 700 : 400,
                                background: ts.fontWeight === w ? '#1d4ed8' : '#1e2535',
                                color: '#ffffff', border: `1px solid ${ts.fontWeight === w ? '#3b82f6' : '#2a3347'}`,
                              }}>{label}</button>
                          ))}
                        </div>
                        {/* Shadow: on/off + strength */}
                        <div className="flex items-center gap-1.5">
                          <button onClick={() => applyPatch({ shadow: !ts.shadow })}
                            className="text-[10px] w-16 py-0.5 rounded flex-shrink-0 font-semibold"
                            style={{ background: ts.shadow ? '#1d4ed8' : '#1e2535', color: '#fff', border: `1px solid ${ts.shadow ? '#3b82f6' : '#2a3347'}` }}
                            title="Bayangan di belakang huruf">Shadow</button>
                          <input type="range" min={5} max={100} step={5} value={shadowPct} disabled={!ts.shadow}
                            onKeyDown={e => e.stopPropagation()}
                            onChange={e => applyPatch({ shadow: true, shadowStrength: Number(e.target.value) })}
                            className="flex-1 min-w-0" title="Kekuatan shadow" />
                          <span className="text-[9px] font-mono w-8 text-right flex-shrink-0" style={{ color: '#94a3b8' }}>{ts.shadow ? `${shadowPct}%` : 'off'}</span>
                        </div>
                        {/* Stroke: on/off + width + colour */}
                        <div className="flex items-center gap-1.5">
                          <button onClick={() => applyPatch({ outline: !ts.outline })}
                            className="text-[10px] w-16 py-0.5 rounded flex-shrink-0 font-semibold"
                            style={{ background: ts.outline ? '#1d4ed8' : '#1e2535', color: '#fff', border: `1px solid ${ts.outline ? '#3b82f6' : '#2a3347'}` }}
                            title="Garis tepi huruf">Stroke</button>
                          <input type="range" min={1} max={12} step={1} value={strokePx} disabled={!ts.outline}
                            onKeyDown={e => e.stopPropagation()}
                            onChange={e => applyPatch({ outline: true, outlineWidth: Number(e.target.value) })}
                            className="flex-1 min-w-0" title="Tebal stroke (px, layar 1920)" />
                          <span className="text-[9px] font-mono w-8 text-right flex-shrink-0" style={{ color: '#94a3b8' }}>{ts.outline ? `${strokePx}px` : 'off'}</span>
                          <input type="color" value={ts.outlineColor} disabled={!ts.outline}
                            onChange={e => applyPatch({ outline: true, outlineColor: e.target.value })}
                            className="w-6 h-5 rounded cursor-pointer p-0 flex-shrink-0" title="Warna stroke"
                            style={{ background: 'transparent', border: '1px solid #2a3347', opacity: ts.outline ? 1 : 0.4 }} />
                        </div>
                      </div>
                    )
                    return (
                      <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                        <PanelHeader title={tabs}>
                          <span className="text-[9px] truncate min-w-0" style={{ color: '#94a3b8' }}>Berlaku untuk semua slide lagu ini</span>
                        </PanelHeader>
                        <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 flex items-start gap-3">
                          <div className="flex flex-col gap-1 flex-shrink-0" style={{ width: 'min(240px, 33%)' }}>
                            <span className="text-[9px] uppercase tracking-widest" style={{ color: '#64748b' }}>Jenis font</span>
                            <FontDropdown value={item.textStyle.fontFamily} onChange={applyFont} />
                            {ownFont > 0 && (
                              <span className="text-[9px]" style={{ color: '#94a3b8' }}>
                                {ownFont} slide punya font sendiri — ikut diganti
                              </span>
                            )}
                            <span className="text-[9px] uppercase tracking-widest mt-1.5" style={{ color: '#64748b' }}>{item.textStyle.mandarin ? 'Ukuran 汉字 (Mandarin)' : 'Ukuran font'}</span>
                            <FontSizeControl value={item.textStyle.fontSize} onChange={px => applyAll('fontSize', px)} />
                            {ownSize > 0 && (
                              <span className="text-[9px]" style={{ color: '#94a3b8' }}>
                                {ownSize} slide punya ukuran sendiri — ikut diganti
                              </span>
                            )}
                            <span className="text-[9px]" style={{ color: '#475569' }}>Teks panjang tetap mengecil otomatis agar muat</span>
                          </div>
                          {styleCol}
                          {item.textStyle.mandarin ? (() => {
                            // Mandarin song: which lines show + their size (relative to 汉字) — all slides, live follows
                            const m = item.textStyle.mandarin
                            const setM = (patch: Partial<typeof m>) => onUpdateItem({ textStyle: { ...item.textStyle, mandarin: { ...m, ...patch } } })
                            const line = (key: 'pinyin' | 'indo', scaleKey: 'pinyinScale' | 'indoScale', label: string) => (
                              <div className="flex items-center gap-2">
                                <label className="flex items-center gap-1.5 text-[11px] w-24 flex-shrink-0 cursor-pointer" style={{ color: '#e2e8f0' }}>
                                  <input type="checkbox" checked={m[key]} onChange={e => setM({ [key]: e.target.checked })} />
                                  {label}
                                </label>
                                <input type="range" min={30} max={100} step={5} value={Math.round(m[scaleKey] * 100)}
                                  disabled={!m[key]} onKeyDown={e => e.stopPropagation()}
                                  onChange={e => setM({ [scaleKey]: Number(e.target.value) / 100 })}
                                  className="flex-1 min-w-0" title="Ukuran dibanding huruf 汉字" />
                                <span className="text-[9px] font-mono w-16 text-right flex-shrink-0" style={{ color: '#64748b' }}
                                  title={`${Math.round(m[scaleKey] * 100)}% dari 汉字`}>
                                  {Math.round(m[scaleKey] * 100)}% · {Math.round(item.textStyle.fontSize * m[scaleKey])}px
                                </span>
                              </div>
                            )
                            return (
                              <div className="flex-1 min-w-0 self-stretch flex flex-col justify-center gap-1.5 rounded-lg px-3 py-2"
                                style={{ background: '#0f1117', border: '1px solid #2a3347' }}>
                                <span className="text-[9px] uppercase tracking-widest" style={{ color: '#64748b' }}>Ukuran baris 中文</span>
                                {/* 汉字 = the song's font size; pinyin / Indonesia follow it as a share */}
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] w-24 flex-shrink-0 pl-5" style={{ color: '#e2e8f0', fontFamily: '"Microsoft YaHei", sans-serif' }}>汉字</span>
                                  <input type="range" min={24} max={300} step={2} value={item.textStyle.fontSize}
                                    onKeyDown={e => e.stopPropagation()}
                                    onChange={e => applyAll('fontSize', Number(e.target.value))}
                                    className="flex-1 min-w-0" title="Ukuran huruf Mandarin (px, layar 1920)" />
                                  <span className="text-[9px] font-mono w-16 text-right flex-shrink-0" style={{ color: '#64748b' }}>{item.textStyle.fontSize}px</span>
                                </div>
                                {line('pinyin', 'pinyinScale', 'Pinyin')}
                                {line('indo', 'indoScale', 'Indonesia')}
                                <label className="flex items-center gap-2 text-[11px]" style={{ color: '#94a3b8' }}>
                                  Warna Indonesia
                                  <input type="color" value={m.indoColor} onChange={e => setM({ indoColor: e.target.value })}
                                    className="w-8 h-5 rounded cursor-pointer p-0" style={{ background: 'transparent', border: '1px solid #2a3347' }} />
                                </label>
                              </div>
                            )
                          })() : (
                          // Preview: the selected slide on the song's background, as it looks on screen
                          <div className="flex-1 min-w-0 flex flex-col items-center gap-0.5">
                            <div className="relative rounded-md overflow-hidden flex-shrink-0" style={{ width: 200, aspectRatio: '16 / 9', border: '1px solid #2a3347' }}>
                              <SlideCanvas text={activeSlide?.text ?? 'Yesus Kristus adalah Tuhan'}
                                background={pickedBackground(item) ?? activeSlide?.backgroundOverride ?? item.background}
                                textStyle={{ ...resolveTextStyle(item, activeSlide), animation: undefined }} containerWidth={200} thumbnail />
                            </div>
                            <span className="text-[9px]" style={{ color: '#475569' }}>Preview slide terpilih</span>
                          </div>
                          )}
                        </div>
                      </div>
                    )
                  })()}
                </>
              )
            })()}
          </div>

          {/* ── TEXT ANIMATION — 20 ── */}
          <TextAnimationPanel
            item={item}
            activeSlide={activeSlide}
            background={pickedBackground(item) ?? activeSlide?.backgroundOverride ?? item.background}
            onChangeDefault={animation => onUpdateTextStyle({ animation })}
            onChangeGroup={onUpdateGroupAnimation}
          />

          {/* ── BACKGROUND LIBRARY — 15 ── */}
          <BackgroundLibraryPanel
            lib={bgLibrary}
            onAddToPlaylist={entry => onUpdateItem({ bgPlaylist: playlistInsert(item.bgPlaylist ?? [], entry) })}
          />
          </>)}
        </div>
      )}
    </div>
  )
}
