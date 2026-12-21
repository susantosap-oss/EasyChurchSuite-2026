'use client'

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { TopBar } from './TopBar'
import { StatusBar } from './StatusBar'
import { SecondScreenNotice } from './SecondScreenNotice'
import { RemoteModal } from './RemoteModal'
import { ITEM_KIND, remoteBg, type RemoteCommand, type RemoteSnapshot } from '@/lib/remote'
import { useSpeakerDecks, markSpeakerDeck, type SpeakerDeck } from '@/lib/speakerDecks'
import { convertPdfToSlides } from '@/lib/pdfToSlides'
import { LeftPanel } from './left/LeftPanel'
import { CenterPanel } from './center/CenterPanel'
import { RightPanel } from './right/RightPanel'
import { SlideEditModal } from './center/SlideEditModal'
import { useBgLibrary } from './center/BackgroundPanels'
import { useAppSettings } from './settings/useAppSettings'
import { applyAppDefaults, applySettingsChange, defaultTextStyle, defaultGroupAnimations, chromaColor, chromaApplies, propsShownOn, bumperSource, type AppSettings } from './settings/appSettings'
import { SettingsModal } from './settings/SettingsModal'
import { switchWall } from '@/lib/matrix'
import { openOutputChannel, type OutputMessage, type OutputState, type RunningText } from '@/lib/outputBus'
import type { ServiceItem, SlideBackground, TextStyle, Slide, ImageFill, SongArrangement } from './types'
import { songRefOf, saveSongArrangements, SONG_ARRANGEMENTS_SAVED, type SongArrangementsSavedDetail } from './shared/songSettings'
import { isDefaultSongAnimation, SONG_ANIMATION_SAVED, type SongAnimation, type SongAnimationSavedDetail } from '@/lib/songAnimation'
import { ArrangementModal } from './center/ArrangementModal'
import { DEFAULT_TEXT_STYLE, DEFAULT_SONG_BG, DEFAULT_SCRIPTURE_BG, resolveTextStyle, pickedBackground, withUniqueSlideIds, songIdOf, resolveImageFill } from './types'
import { AddSongModal, SONG_EDITED, type EditableSong } from './left/AddSongModal'
import type { SceneRef } from './left/SaveSceneModal'
import type { TextAnimation, MediaControl, MediaStatus } from './types'
import { DEFAULT_MEDIA_CONTROL, DEFAULT_TEXT_ANIMATION } from './types'
import { TEXT_ANIM_PRESETS, presetAnimation, presetNameOf } from './center/TextAnimationPanel'
import type { ScriptureAddPayload } from './left/ScriptureSearch'
import type { MediaFile } from './left/MediaLibrary'
import { useUiScale } from '@/hooks/useUiScale'
import { useProps } from './right/useProps'
import { PropsPanel } from './right/PropsPanel'
import { StagePanel } from './right/StagePanel'
import { applyTimerAction, DEFAULT_STAGE_LAYOUT, type StageMessage, type StageSnapshot, type StageTimer, type TimerAction } from '@/lib/stage'
import { stageQuickSlide, stageSlide } from '@/lib/stageSnapshot'
import { playSlides, findPlayedSlide, sourceSlideId, remapSlideId } from '@/lib/arrangement'
import { pointerToken, mouseToken, pointerActionFor, worksInInput, globalPointerKeys, type PointerAction } from '@/lib/pointer'
import { pageForSlide, slideForPage, type ShowState } from '@/lib/slideshow'
import { SlideShowBar } from './center/SlideShowBar'
import { LyricVideoBar } from './center/LyricVideoBar'
import {
  playTime, segmentOf, slideAtTime, isClips, clipParts, OUT_FADE, SONG_LYRIC_VIDEO_SAVED,
  type LyricPlay, type LyricOut, type LyricClip, type LyricShow, type LyricVideo, type SongLyricVideoSavedDetail,
} from '@/lib/lyricVideo'

// Shown while the Urutan Ibadah is empty; never part of `items`, so edits to it are no-ops
const EMPTY_ITEM: ServiceItem = {
  id: '__empty__', type: 'announcement', title: '', subtitle: '',
  slides: [{ id: '__empty_s__', label: '', text: '' }],
  background: DEFAULT_SCRIPTURE_BG,
  textStyle: DEFAULT_TEXT_STYLE,
}

/** A verse put on air from a search box; version lets Prev / Next step to the neighbouring verse */
/** First slide an item plays (a song's arrangement may start with another group) */
const firstSlideId = (item: ServiceItem): string => playSlides(item)[0]?.id ?? ''

/** Service items opened from the Speaker remote: "spk_<media file>" */
const DECK_PREFIX = 'spk_'
/** Service items opened from the Operator remote's Media tab: "lib_<media file>" */
const LIB_PREFIX = 'lib_'

const deckToMedia = (d: SpeakerDeck): MediaFile => ({
  id: d.file, name: d.name, url: d.url, size: 0,
  mediaType: d.pages.length ? 'slides' : d.kind,
  pages: d.pages.length ? d.pages : undefined,
})

interface QuickSlide { text: string; label: string; version: string }

export function UnifiedLayout() {
  const [items, setItems]                 = useState<ServiceItem[]>([])
  const [activeItemId, setActiveItemId]   = useState('')
  const [activeSlideId, setActiveSlideId] = useState('')
  const [liveSlideId, setLiveSlideId]     = useState<string | null>(null)
  const [isBlank, setIsBlank]             = useState(false)
  const [isClearText, setIsClearText]     = useState(false)
  const [isLive, setIsLive]               = useState(false)
  const [quickSlide, setQuickSlide]       = useState<QuickSlide | null>(null)
  // Slide Show PowerPoint running for a presentation item (PowerPoint on Display 1, ECS follows)
  const [show, setShow]                   = useState<ShowState | null>(null)
  const [showBusy, setShowBusy]           = useState(false)
  const [showError, setShowError]         = useState('')
  const [runningText, setRunningText]     = useState<RunningText | null>(null)
  // Stage display: timer (also on the congregation's screens when asked) and message (Stage only)
  const [stageTimer, setStageTimer]       = useState<StageTimer | null>(null)
  const [stageMessage, setStageMessage]   = useState<StageMessage | null>(null)
  const timerAction  = useCallback((a: TimerAction) => setStageTimer(t => applyTimerAction(t, a, Date.now())), [])
  const sendStageMessage = useCallback((text: string, flash: boolean) => {
    const t = text.trim().slice(0, 120)
    if (t) setStageMessage({ id: Date.now(), text: t, flash })
  }, [])
  // Clear per layer: text (isClearText), background, props (props are simply switched off)
  const [isClearBg, setIsClearBg]         = useState(false)
  // Props switched on — session only, every start begins with none
  const propsApi = useProps()
  const [activePropIds, setActivePropIds] = useState<string[]>([])
  const [showRemote, setShowRemote]       = useState(false)
  const [remoteClients, setRemoteClients] = useState<RemoteInfo['clients']>({ operator: 0, speaker: 0, stage: 0 })
  const speakerDecks                      = useSpeakerDecks()
  // A marked PDF without pages (a ✓ Speaker PPTX that was converted to PDF): render its pages once
  const deckRendering = useRef(new Set<string>())
  useEffect(() => {
    const deck = speakerDecks.find(d => d.kind === 'pdf' && !d.pages.length && !deckRendering.current.has(d.file))
    if (!deck) return
    deckRendering.current.add(deck.file)
    void (async () => {
      const blob  = await fetch(deck.url).then(r => r.blob())
      const pages = await convertPdfToSlides(new File([blob], `${deck.name}.pdf`, { type: 'application/pdf' }))
      if (pages.length && pages.every(p => p.startsWith('/api/'))) await markSpeakerDeck({ ...deck, pages })
    })().catch(() => { /* stays without pages; retried on the next launch */ })
  }, [speakerDecks])
  const [editSlideId, setEditSlideId]     = useState<string | null>(null)
  const bgLibrary                         = useBgLibrary()
  const { settings: appSettings, save: saveAppSettings } = useAppSettings()
  const [showSettings, setShowSettings]   = useState(false)
  const ui = useUiScale()

  /** Settings ⚙ → Simpan: stored, and the songs / verses already in the list follow right away (no restart) */
  const handleSaveSettings = useCallback(async (next: AppSettings) => {
    const prev = appSettings
    await saveAppSettings(next)
    setItems(cur => cur.map(i => applySettingsChange(i, prev, next)))
  }, [appSettings, saveAppSettings])

  /** "★ Simpan Default" in the Background Playlist → Settings → Background (Display 1) */
  const saveDefaultBackground = useCallback((kind: 'song' | 'scripture', bg: SlideBackground) => {
    const key = kind === 'song' ? 'songBackground' : 'scriptureBackground'
    return saveAppSettings({ ...appSettings, display1: { ...appSettings.display1, [key]: { ...bg } } })
  }, [appSettings, saveAppSettings])
  const [scaleToast, setScaleToast]       = useState(false)
  useEffect(() => {
    if (!ui.changedAt) return
    setScaleToast(true)
    const t = setTimeout(() => setScaleToast(false), 1500)
    return () => clearTimeout(t)
  }, [ui.changedAt])
  const [currentScene, setCurrentScene]   = useState<SceneRef | null>(null)
  // Wall mode — the matrix state is not read back, so the app starts assuming OFF
  const [wallOn, setWallOn]               = useState(false)
  const [wallBusy, setWallBusy]           = useState(false)
  const [wallMsg, setWallMsg]             = useState<{ ok: boolean; text: string; sticky: boolean } | null>(null)
  useEffect(() => {
    if (!wallMsg || wallMsg.sticky) return
    const t = setTimeout(() => setWallMsg(null), 3500)
    return () => clearTimeout(t)
  }, [wallMsg])
  const [mediaControl, setMediaControl]   = useState<MediaControl>(DEFAULT_MEDIA_CONTROL)
  const [mediaStatus, setMediaStatus]     = useState<MediaStatus>({ url: null, currentTime: 0, duration: 0, ended: false })

  const activeItem  = items.find(i => i.id === activeItemId) ?? items[0] ?? EMPTY_ITEM
  const isEmpty     = activeItem === EMPTY_ITEM
  // Slides in played order (song arrangement); a repeated slide has its own id per appearance
  const activePlay  = playSlides(activeItem)
  const activeSlide = activePlay.find(s => s.id === activeSlideId) ?? activePlay[0]!
  const livePlayed  = findPlayedSlide(items, liveSlideId)
  const liveSlide   = livePlayed?.slide ?? null
  const liveItem    = livePlayed?.item ?? null

  const baseLiveSlide = isLive && !isBlank ? (liveSlide ?? activeSlide) : null
  const liveIsScripture = quickSlide != null || (liveItem ?? activeItem).type === 'scripture'
  // Scripture on the output: reference on its own line above the quoted verse (Settings ⚙ → Teks → Ayat Alkitab)
  const withReference = (s: Slide): Slide =>
    liveIsScripture && appSettings.scripture.showReference && s.label && s.text
      ? { ...s, text: `${s.label}\n“${s.text}”` }
      : s
  const rawLiveSlide: Slide | null = quickSlide
    ? { id: '__quick__', label: quickSlide.label, text: quickSlide.text }
    : baseLiveSlide
  // Clear: empty text and no presentation page — the background stays on screen (quick verses too)
  const effectiveLiveSlide: Slide | null = rawLiveSlide && (isClearText ? { ...rawLiveSlide, text: '', image: undefined } : withReference(rawLiveSlide))

  const quickItem = items.find(i => i.id === '__quick__')

  // A verse from the Urutan Ibadah on air (not a quick verse): the Alkitab Pustaka follows it,
  // so ↑↓ there continue from the list item that is live
  const scriptureFollow = useMemo(() => (
    isLive && !quickSlide && liveItem?.type === 'scripture' && liveItem.id !== '__quick__' && liveSlide?.label
      ? { label: liveSlide.label, version: liveItem.subtitle || 'TB' } : null
  ), [isLive, quickSlide, liveItem?.type, liveItem?.id, liveItem?.subtitle, liveSlide?.label])

  const liveBackground: SlideBackground = (() => {
    // Settings → Background "always use": songs / verses ignore their own and playlist backgrounds
    const d1 = appSettings.display1
    if (quickSlide && d1.alwaysScriptureBackground) return d1.scriptureBackground
    if (!quickSlide) {
      const t = (liveItem ?? activeItem).type
      if (t === 'song' && d1.alwaysSongBackground) return d1.songBackground
      if (t === 'scripture' && d1.alwaysScriptureBackground) return d1.scriptureBackground
    }
    // Quick-launched verse: use the reusable Quick item's background (Format panel / playlist)
    if (quickSlide) return (quickItem && (pickedBackground(quickItem) ?? quickItem.background)) ?? appSettings.display1.scriptureBackground
    // Operator-picked background from the playlist wins (songs, announcements, scripture)
    const bgItem = liveItem ?? activeItem
    const picked = pickedBackground(bgItem)
    // Presentation decks: pages stay on black; the playlist background shows while the deck is cleared,
    // and behind 4:3 pages in "Blur background" mode
    if (picked && (bgItem.type !== 'media' || (isClearText && bgItem.mediaType === 'slides'))) return picked
    if (picked && bgItem.mediaType === 'slides' && resolveImageFill(bgItem, appSettings.presentation.imageFill) === 'bg') return picked
    const ls = liveSlide ?? activeSlide
    return ls?.backgroundOverride ?? liveItem?.background ?? activeItem.background
  })()

  const liveImageFill: ImageFill = resolveImageFill(liveItem ?? activeItem, appSettings.presentation.imageFill)

  const liveTextStyle: TextStyle = (() => {
    if (quickSlide) return quickItem ? resolveTextStyle(quickItem, quickItem.slides[0]) : defaultTextStyle(appSettings, 'scripture')
    return resolveTextStyle(liveItem ?? activeItem, liveSlide ?? activeSlide)
  })()

  // Media props for output panel — presentation decks ('slides') render as normal slides instead
  const isLiveMediaPlayer = isLive && !isBlank && !quickSlide && liveItem?.type === 'media'
    && liveItem.mediaType !== 'slides' && liveItem.mediaType !== 'ppt'
  const liveMediaUrl  = isLiveMediaPlayer ? liveItem!.mediaUrl : undefined
  const liveMediaType = isLiveMediaPlayer
    ? liveItem!.mediaType as 'image' | 'video' | 'pdf' | undefined
    : undefined

  // A new live video starts playing; mute / volume carry over between videos
  useEffect(() => {
    if (liveMediaUrl) setMediaControl(c => ({ ...c, playing: true }))
  }, [liveMediaUrl])

  const updateMediaControl = useCallback((patch: Partial<MediaControl>) =>
    setMediaControl(c => ({ ...c, ...patch })), [])

  const handleMediaStatus = useCallback((s: MediaStatus) => {
    setMediaStatus(s)
    if (s.ended) setMediaControl(c => (c.loop || !c.playing ? c : { ...c, playing: false }))
  }, [])

  // ── Props ──
  const activeProps = propsApi.props.filter(p => activePropIds.includes(p.id))   // library order = stacking order
  const logoIds     = propsApi.props.filter(p => p.isLogo).map(p => p.id)
  const logoOn      = logoIds.length > 0 && logoIds.every(id => activePropIds.includes(id))
  const toggleProp  = (id: string, on?: boolean) => setActivePropIds(prev => {
    const want = on ?? !prev.includes(id)
    return want ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter(x => x !== id)
  })
  const handleLogo  = () => setActivePropIds(prev => logoOn
    ? prev.filter(id => !logoIds.includes(id))
    : [...prev, ...logoIds.filter(id => !prev.includes(id))])
  const handleClearProps = () => setActivePropIds([])
  const handleClearBg    = () => setIsClearBg(v => !v)
  /** Clear Semua: text + background off and props off; again (all cleared) → text + background back */
  const handleClearAll   = () => {
    if (isClearText && isClearBg && activeProps.length === 0) { setIsClearText(false); setIsClearBg(false); return }
    setIsClearText(true); setIsClearBg(true); setActivePropIds([])
  }
  // Props that were deleted from the library drop out of the ON list
  useEffect(() => {
    setActivePropIds(prev => prev.filter(id => propsApi.props.some(p => p.id === id)))
  }, [propsApi.props])
  const propsOn = { display1: propsShownOn(appSettings, 'display1'), display2: propsShownOn(appSettings, 'display2') }
  // Lyrics in subtitle mode (chroma key, text always at the bottom) share the bottom with a lower third
  const subtitleClash = activeProps.some(p => p.anchor[0] === 'b')
    ? ([1, 2] as const).filter(n => {
        const o = appSettings.output[`display${n}`]
        return propsOn[`display${n}`] && o.subtitle && chromaColor(o) != null
      })
    : []

  // L = Logo on/off, Shift+L = Clear Props (not while typing; Ctrl/Alt combos stay free)
  const propKeys = useRef({ logo: handleLogo, clear: handleClearProps })
  propKeys.current = { logo: handleLogo, clear: handleClearProps }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyL' || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
      const t = e.target as HTMLElement | null
      if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable)) return
      e.preventDefault()
      if (e.shiftKey) propKeys.current.clear()
      else propKeys.current.logo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ── Video Lirik: a song's transparent lyric video replaces its text on the outputs ──
  // Two kinds: one video for the whole song (markers per slide), or one numbered clip per slide.
  const [lyricPlay, setLyricPlay] = useState<LyricPlay | null>(null)
  const [lyricOut, setLyricOut]   = useState<LyricOut | null>(null)
  /** Clips: which part of the live slide is on air (a slide number can hold several files) */
  const [lyricPart, setLyricPart] = useState(0)
  const [lyricBarItemId, setLyricBarItemId] = useState<string | null>(null)
  const lvItem = isLive && !quickSlide && liveItem?.type === 'song' && liveItem.lyricVideo && !liveItem.lyricVideo.off ? liveItem : null
  const lv     = lvItem?.lyricVideo ?? null
  const lvClips = isClips(lv)
  const lvPlay = lvItem ? playSlides(lvItem) : []
  const lvIndex = lvItem ? lvPlay.findIndex(s => s.id === liveSlideId) : -1
  /** Clips: the parts of a played slide — by its number in the song (a repeated slide reuses its clips) */
  const partsFor = (slideId: string | null | undefined): LyricClip[] => {
    if (!lvItem || !lv?.clips || !slideId) return []
    const n = lvItem.slides.findIndex(s => s.id === sourceSlideId(slideId)) + 1
    return n > 0 ? clipParts(lv, n) : []
  }
  const lvParts = lvClips ? partsFor(liveSlideId) : []
  const lvClip = lvParts[Math.min(lyricPart, lvParts.length - 1)] ?? null
  const lvNextClip = !lvClips ? null
    : lvParts[lyricPart + 1] ?? (lvIndex >= 0 ? partsFor(lvPlay[lvIndex + 1]?.id)[0] ?? null : null)
  const lvKey  = lvItem && lv
    ? `${lvItem.id}|${lv.kind ?? 'song'}|${lvClips ? `${lv.prefix}:${Object.keys(lv.clips ?? {}).length}` : `${lv.url}|${lv.mode}`}` : ''
  /** The ECS text stays off while the video carries the lyric (clips: only on slides that have a clip) */
  const lvHidesText = !!lvItem && (!lvClips || !!lvClip)
  // Slide changes made by the video itself (following markers) must not seek it again
  const lvFollowed = useRef<string | null>(null)
  const lyricPlayRef = useRef(lyricPlay)
  lyricPlayRef.current = lyricPlay

  useEffect(() => { if (!lvKey) { setLyricPlay(null); setLyricOut(null) } }, [lvKey])

  // A slide goes live. Clips: the old clip plays its out-animation while the new one comes in (overlap) and
  // holds. One video: Per slide = play its segment and hold; Putar utuh = jump to its marker.
  useEffect(() => {
    if (!lvKey || !lv) return
    if (lvFollowed.current && lvFollowed.current === liveSlideId) { lvFollowed.current = null; return }
    const now = Date.now()
    if (lvClips) {
      // stepping back (Prev) into a slide with several clips: its last clip, like the slide before in ProPresenter
      const k = lvBack.current ? Math.max(0, lvParts.length - 1) : 0
      lvBack.current = false
      setLyricPart(k)
      startClip(lvParts[k] ?? null, now)
      return
    }
    const i = Math.max(0, lvIndex)
    if (lv.mode === 'slide') {
      const seg = segmentOf(lv.markers, i)
      setLyricPlay({ url: lv.url, playing: true, base: seg.base, at: now, stopAt: seg.stopAt })
    } else {
      setLyricPlay(prev => {
        const from = lv.markers[i] ?? (prev && prev.url === lv.url ? playTime(prev, now) : 0)
        return { url: lv.url, playing: prev && prev.url === lv.url ? prev.playing : true, base: from, at: now, stopAt: null }
      })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveSlideId, lvKey])

  /** Clips: the clip on air plays its out-animation while `clip` comes in and holds (overlap) */
  function startClip(clip: LyricClip | null, now = Date.now()) {
    const prev = lyricPlayRef.current
    if (prev && prev.end != null) {
      const t = playTime(prev, now)
      // still before its hold (phrases left to play): the rest must not run on behind the new clip
      const early = prev.stopAt != null && t < prev.stopAt - 0.05
      setLyricOut(early
        ? { url: prev.url, from: t, at: now, end: t + OUT_FADE, fade: true }
        : { url: prev.url, from: t, at: now, end: prev.end })
    } else setLyricOut(null)
    setLyricPlay(clip ? { url: clip.url, playing: true, base: 0, at: now, stopAt: clip.hold, end: clip.duration } : null)
  }
  /** Next / Prev on a slide with several parts: step through its parts first. true = handled */
  const lvBack = useRef(false)
  const lyricStep = (dir: 1 | -1): boolean => {
    if (!lvClips || activeItemId !== lvItem?.id) return false
    const to = lyricPart + dir
    if (to < 0 || to >= lvParts.length) {
      // leaving the slide backwards: the slide before starts on its last clip (only this step)
      if (dir < 0) { lvBack.current = true; setTimeout(() => { lvBack.current = false }, 300) }
      return false
    }
    setLyricPart(to)
    startClip(lvParts[to]!)
    return true
  }

  // The leaving clip is dropped once its out-animation is over
  useEffect(() => {
    if (!lyricOut) return
    const o = lyricOut
    const t = setTimeout(() => setLyricOut(cur => (cur === o ? null : cur)), Math.max(0, (o.end - o.from) * 1000) + 200)
    return () => clearTimeout(t)
  }, [lyricOut])

  // While one song video runs freely, the live slide follows the markers (Putar utuh, or ▶ after a hold)
  const lvFollowRef = useRef(() => {})
  lvFollowRef.current = () => {
    if (!lvItem || !lv || lvClips || !lyricPlay?.playing || lyricPlay.stopAt != null) return
    const i = slideAtTime(lv.markers, playTime(lyricPlay))
    const s = lvPlay[i]
    if (!s || s.id === liveSlideId) return
    lvFollowed.current = s.id
    setLiveSlideId(s.id)
    if (activeItemId === lvItem.id) setActiveSlideId(s.id)
  }
  useEffect(() => {
    if (!lvKey || lvClips || !lyricPlay?.playing || lyricPlay.stopAt != null) return
    const t = setInterval(() => lvFollowRef.current(), 200)
    return () => clearInterval(t)
  }, [lvKey, lvClips, lyricPlay])

  const lyricCmd = (cmd: 'toggle' | 'restart') => {
    if (!lv) return
    const now = Date.now()
    if (cmd === 'restart') {
      if (lvClips) {
        if (lvClip) setLyricPlay({ url: lvClip.url, playing: true, base: 0, at: now, stopAt: lvClip.hold, end: lvClip.duration })
        return
      }
      const seg = lv.mode === 'slide' ? segmentOf(lv.markers, Math.max(0, lvIndex)) : { base: lv.markers[Math.max(0, lvIndex)] ?? 0, stopAt: null }
      setLyricPlay({ url: lv.url, playing: true, base: seg.base, at: now, stopAt: seg.stopAt })
      return
    }
    setLyricPlay(prev => {
      if (!prev) return lvClips ? null : { url: lv.url, playing: true, base: lv.markers[Math.max(0, lvIndex)] ?? 0, at: now, stopAt: null }
      const t = playTime(prev, now)
      const held = prev.stopAt != null && t >= prev.stopAt - 0.001
      if (prev.playing && !held) return { ...prev, playing: false, base: t, at: now }
      // ▶ after a pause: on to the same hold point. ▶ at a hold: run on (one video: through the next
      // slides, the live slide follows the markers; a clip: its out-animation)
      return { ...prev, playing: true, base: t, at: now, stopAt: held ? (prev.end ?? null) : prev.stopAt }
    })
  }

  /** Attach / change / detach a song's lyric video: this item, every copy of the song, and the song in the library */
  const setItemLyricVideo = (itemId: string, next: LyricVideo | null) => {
    const item = items.find(i => i.id === itemId)
    if (!item) return
    const songId = !item.songZhId ? songIdOf(item) : undefined
    setItems(prev => prev.map(i => (i.id === itemId || (songId != null && !i.songZhId && songIdOf(i) === songId))
      ? { ...i, lyricVideo: next ?? undefined } : i))
    if (songId == null) return
    void fetch(`/api/songs/${songId}/`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lyricVideo: next }),
    }).then(r => {
      if (r.ok) window.dispatchEvent(new CustomEvent<SongLyricVideoSavedDetail>(SONG_LYRIC_VIDEO_SAVED, { detail: { songId, lyricVideo: next } }))
    }).catch(() => {})
  }

  // Saved in Edit Lagu (Video Lirik per slide): every copy of the song in the service follows
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<SongLyricVideoSavedDetail>).detail
      setItems(prev => {
        let changed = false
        const next = prev.map(i => {
          if (i.songZhId || songIdOf(i) !== d.songId || i.lyricVideo === (d.lyricVideo ?? undefined)) return i
          changed = true
          return { ...i, lyricVideo: d.lyricVideo ?? undefined }
        })
        return changed ? next : prev
      })
    }
    window.addEventListener(SONG_LYRIC_VIDEO_SAVED, on)
    return () => window.removeEventListener(SONG_LYRIC_VIDEO_SAVED, on)
  }, [])

  const lyricShow: LyricShow | null = lvItem && !isClearText && (lyricPlay || lyricOut)
    ? { play: lyricPlay, out: lyricOut, next: lvNextClip?.url ?? null } : null

  // ── Live state → output windows (/output?display=1|2) ──
  // Bumper: until something goes live (ECS just opened / live stopped); Blank hides it
  const bumperSrc = bumperSource(appSettings.bumper)
  const bumperNow = !isLive && !isBlank && bumperSrc
    ? { ...bumperSrc, display1: appSettings.bumper.display1, display2: appSettings.bumper.display2 }
    : null
  const out1 = appSettings.output.display1
  const out2 = appSettings.output.display2
  const outputState: OutputState = {
    blank: isBlank || !isLive,
    // Video Lirik on air: the video carries the lyrics, the slide keeps only its background
    slide: effectiveLiveSlide ? { text: lvHidesText ? '' : effectiveLiveSlide.text, image: effectiveLiveSlide.image } : null,
    imageFill: liveImageFill,
    itemType: quickSlide ? 'scripture' : (liveItem ?? activeItem).type,
    background: liveBackground,
    textStyle: liveTextStyle,
    media: liveMediaUrl && liveMediaType ? { url: liveMediaUrl, type: liveMediaType } : null,
    video: liveMediaType === 'video' && mediaStatus.url === liveMediaUrl
      ? { playing: mediaControl.playing && !mediaStatus.ended, currentTime: mediaStatus.currentTime, loop: mediaControl.loop }
      : null,
    runningText,
    key: {
      display1: { color: chromaColor(out1), for: out1.chromaFor, subtitle: out1.subtitle, subtitleSize: out1.subtitleSize },
      display2: { color: chromaColor(out2), for: out2.chromaFor, subtitle: out2.subtitle, subtitleSize: out2.subtitleSize },
    },
    display2: appSettings.display2,
    display2Mode: appSettings.output.display2.mode,
    lowSpec: appSettings.performance.lowSpecMode,
    props: activeProps,
    propsOn,
    clearBg: isClearBg,
    hardBlank: isBlank,
    timer: stageTimer?.showOnOutput ? stageTimer : null,
    lyricVideo: lyricShow,
    bumper: bumperNow,
  }
  const outputJson    = JSON.stringify(outputState)
  const outputChannel = useRef<BroadcastChannel | null>(null)
  const outputLatest  = useRef(outputState)
  outputLatest.current = outputState

  useEffect(() => {
    const ch = openOutputChannel()
    outputChannel.current = ch
    if (ch) {
      ch.onmessage = (e: MessageEvent<OutputMessage>) => {
        if (e.data.type === 'request-state') ch.postMessage({ type: 'state', state: outputLatest.current } satisfies OutputMessage)
      }
    }
    return () => { ch?.close(); outputChannel.current = null }
  }, [])

  useEffect(() => {
    outputChannel.current?.postMessage({ type: 'state', state: JSON.parse(outputJson) as OutputState } satisfies OutputMessage)
  }, [outputJson])

  // Settings ⚙ → "Buat Scene": start a new, saved Urutan Ibadah with one welcome slide
  const handleCreateScene = async (name: string, date: string | null) => {
    const id = `ann_${Date.now()}`
    const first: ServiceItem = {
      id, type: 'announcement', title: 'Selamat Datang', subtitle: name,
      slides: [{ id: `${id}_s1`, label: 'Slide 1', text: `Selamat Datang
${name}` }],
      background: { ...appSettings.display1.scriptureBackground },
      textStyle: defaultTextStyle(appSettings),
    }
    const res  = await fetch('/api/scenes/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, service_date: date, items: [first] }),
    })
    const data = await res.json() as { id?: number; error?: string }
    if (!res.ok || !data.id) throw new Error(data.error ?? 'Gagal membuat scene')
    setItems([first])
    setActiveItemId(first.id)
    setActiveSlideId(firstSlideId(first))
    setLiveSlideId(null)
    setIsLive(false)
    setQuickSlide(null)
    setCurrentScene({ id: data.id, name, date })
  }

  // ── Handlers ──

  const handleGoLive = () => {
    if (isEmpty && !isLive) return
    if (isLive) {
      setIsLive(false)
      setQuickSlide(null)
    } else {
      setLiveSlideId(activeSlideId)
      setIsLive(true)
      setIsBlank(false)
      setQuickSlide(null)
    }
  }

  const handleBlank     = () => { setIsBlank(v => !v); setIsClearText(false) }
  const handleClearText = () => setIsClearText(v => !v)

  // Quick verse on air: Prev / Next go to the previous / next verse ("Yoh 3:16" → "Yoh 3:17")
  const stepQuickVerse = (delta: 1 | -1): boolean => {
    const m = quickSlide?.label.match(/^(.+?)\s+(\d+):(\d+)$/)
    if (!quickSlide || !m) return false
    const verse = Number(m[3]) + delta
    if (verse < 1) return true
    const { version } = quickSlide
    fetch(`/api/quick-search/?q=${encodeURIComponent(`${m[1]} ${m[2]}:${verse}`)}&v=${encodeURIComponent(version)}`)
      .then(r => r.json() as Promise<{ found: boolean; label?: string; text?: string }>)
      .then(d => { if (d.found && d.label && d.text) handleQuickLaunch(d.text, d.label, version) })
      .catch(() => {})
    return true
  }

  const handleNext = () => {
    if (show && activeItem.id === show.itemId) { showCmd('next'); return }
    if (lyricStep(1)) return
    if (stepQuickVerse(1)) return
    setQuickSlide(null)
    const slides = activePlay
    const idx = slides.findIndex(s => s.id === activeSlideId)
    const next = slides[idx + 1]
    if (next) {
      setActiveSlideId(next.id)
      if (isLive) setLiveSlideId(next.id)
    } else {
      const itemIdx  = items.findIndex(i => i.id === activeItem.id)
      const nextItem = items[itemIdx + 1]
      if (nextItem) {
        setActiveItemId(nextItem.id)
        setActiveSlideId(firstSlideId(nextItem))
        if (isLive) setLiveSlideId(firstSlideId(nextItem))
      }
    }
  }

  const handlePrev = () => {
    if (show && activeItem.id === show.itemId) { showCmd('prev'); return }
    if (lyricStep(-1)) return
    if (stepQuickVerse(-1)) return
    setQuickSlide(null)
    const slides = activePlay
    const idx = slides.findIndex(s => s.id === activeSlideId)
    const prev = slides[idx - 1]
    if (prev) {
      setActiveSlideId(prev.id)
      if (isLive) setLiveSlideId(prev.id)
    }
  }

  // Presentation pointer (speaker's clicker, Settings → Pointer) — drives the PPT / PDF deck:
  // the deck on air (even while the operator has another item open), else the deck open in the
  // Center Panel (preview only). Songs / scripture are not touched. Returns false = not handled.
  const isDeckItem = (i: ServiceItem | null): i is ServiceItem => !!i && i.type === 'media' && i.mediaType === 'slides'
  const pointerDo = (action: PointerAction, dry = false): boolean => {
    // Slide Show PowerPoint running: every click goes to PowerPoint (animations per click)
    if (show) {
      if (!dry) showCmd(action === 'blank' ? 'black' : action)
      return true
    }
    const liveDeck = isLive && !quickSlide && isDeckItem(liveItem) ? liveItem : null
    const deck = liveDeck ?? (isDeckItem(activeItem) ? activeItem : null)
    if (!deck) return false
    if (dry) return true
    if (action === 'blank') {
      if (liveDeck) handleClearText()
      return true
    }
    const dir = action === 'next' ? 1 : -1
    const slides = playSlides(deck)
    const fromId = liveDeck ? liveSlideId : activeSlideId
    const idx = slides.findIndex(s => s.id === fromId)
    const to = slides[(idx < 0 ? 0 : idx + dir)]
    if (!to) return true                               // first / last page: stay
    if (liveDeck) {
      setLiveSlideId(to.id)
      setIsClearText(false)                            // next after Blank shows the page again (like PowerPoint)
      if (deck.id === activeItem.id) setActiveSlideId(to.id)
    } else {
      setActiveSlideId(to.id)
    }
    return true
  }
  const pointerDoRef = useRef(pointerDo)
  pointerDoRef.current = pointerDo
  const showArrowRef = useRef(false)
  showArrowRef.current = !!show && activeItem.id === show.itemId
  const pointerCfg = appSettings.pointer
  useEffect(() => {
    // (pointerActionFor ignores the buttons when the pointer is switched off; ← / → for a slide show still work)
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName ?? ''
      if (tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return
      const token = pointerToken(e)
      // While Slide Show PowerPoint plays the open item, ← / → step its clicks too (not whole pages)
      const arrow = showArrowRef.current && (token === 'ArrowRight' ? 'next' : token === 'ArrowLeft' ? 'prev' : null)
      const action = pointerActionFor(token, pointerCfg) ?? (arrow || null)
      // In a single-line input (search box) only keys that do nothing there: Page Up / Down, media, F keys
      if (!action || (tag === 'INPUT' && !worksInInput(token!))) return
      // Holding the button: no auto-repeat through the deck (but no scrolling either)
      if (pointerDoRef.current(action, e.repeat)) e.preventDefault()   // e.g. Page Down no longer scrolls the page
    }
    // Pointers in mouse mode: the Back / Forward mouse buttons
    const onMouse = (e: MouseEvent) => {
      const action = pointerActionFor(mouseToken(e), pointerCfg)
      if (!action) return
      e.preventDefault()                                // never browser Back / Forward
      if (e.type === 'mouseup') pointerDoRef.current(action)
    }
    // Capture on document: before the Center Panel shortcuts (window, bubble), after Settings → Pointer
    // recording / test (window, capture), so testing there never moves the deck on air.
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onMouse, true)
    document.addEventListener('mouseup', onMouse, true)
    document.addEventListener('auxclick', onMouse, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('mousedown', onMouse, true)
      document.removeEventListener('mouseup', onMouse, true)
      document.removeEventListener('auxclick', onMouse, true)
    }
  }, [pointerCfg])

  // Pointer while another program has the focus (Settings → Pointer): only while a PPT / PDF is on air
  // or Slide Show PowerPoint runs — Electron takes those keys Windows-wide only while ECS is not focused
  const deckOnAir = !!show || (isLive && !quickSlide && isDeckItem(liveItem))
  const globalKeys = pointerCfg?.enabled && pointerCfg.global && deckOnAir ? globalPointerKeys(pointerCfg) : null
  const globalKeysJson = JSON.stringify(globalKeys)
  useEffect(() => {
    window.electronAPI?.pointerGlobal?.(JSON.parse(globalKeysJson))
  }, [globalKeysJson])
  useEffect(() => window.electronAPI?.onPointerAction?.(a => { pointerDoRef.current(a) }), [])

  // ── Slide Show PowerPoint ──
  const showCmd = (cmd: string) => window.electronAPI?.slideshowCmd?.(cmd)
  const showPending = useRef<{ itemId: string; file: string } | null>(null)
  const releaseShowFonts = (file: string) => {
    void fetch('/api/media/slideshow/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'release', file }) }).catch(() => {})
  }
  useEffect(() => window.electronAPI?.onSlideshowEvent?.(e => {
    if (e.t === 'started') {
      const p = showPending.current
      if (p) setShow({ ...p, total: e.total, visible: e.visible, slide: e.visible[0] ?? 1, click: 0, clicks: 0, black: false })
    } else if (e.t === 'state') {
      setShow(s => s && { ...s, slide: e.slide, click: e.click, clicks: e.clicks, black: e.black })
    } else if (e.t === 'error') {
      setShowError(e.msg)
    } else if (e.t === 'ended') {
      const p = showPending.current
      showPending.current = null
      setShow(null)
      if (p) releaseShowFonts(p.file)
    }
  }), [])

  const startSlideShow = async (item: ServiceItem) => {
    const api = window.electronAPI
    if (!item.sourceFile || !api?.slideshowStart || show || showBusy) return
    setShowBusy(true); setShowError('')
    const file = item.sourceFile
    try {
      const prep = await fetch('/api/media/slideshow/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'prepare', file }) }).then(r => r.json() as Promise<{ path?: string; replace?: { from: string; to: string }[]; error?: string }>)
      if (!prep.path) throw new Error(prep.error ?? 'File presentasi tidak ditemukan')
      showPending.current = { itemId: item.id, file }
      const res = await api.slideshowStart({ path: prep.path, replace: prep.replace })
      if ('error' in res) { showPending.current = null; releaseShowFonts(file); throw new Error(res.error) }
      // Start where the operator is: the page on air (or selected) in ECS
      const at = item.slides.findIndex(sl => sl.id === (liveItem?.id === item.id ? liveSlideId : activeSlideId))
      if (at > 0) showCmd(`goto ${slideForPage(res, at, item.slides.length)}`)
    } catch (err) {
      setShowError(err instanceof Error ? err.message : String(err))
    } finally {
      setShowBusy(false)
    }
  }

  // ECS follows the show: that page live (Display 2, Stage, phones, preview); Blank = page hidden
  useEffect(() => {
    if (!show) return
    const item = items.find(i => i.id === show.itemId)
    const slide = item?.slides[pageForSlide(show, show.slide, item.slides.length)]
    if (!slide) return
    setLiveSlideId(slide.id)
    setIsLive(true)
    setIsBlank(false)
    setIsClearText(show.black)
    setQuickSlide(null)
    if (activeItemId === show.itemId) setActiveSlideId(slide.id)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.itemId, show?.slide, show?.black])

  // Another item put on air (or the item removed): the show ends, ECS's own Display 1 comes back
  useEffect(() => {
    if (!show) return
    const gone = !items.some(i => i.id === show.itemId)
    const other = isLive && liveItem != null && liveItem.id !== show.itemId
    if (gone || other || quickSlide) showCmd('stop')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveItem?.id, isLive, items, quickSlide])

  // Single click: hanya pilih untuk preview / edit
  const handleSelectSlide = (id: string) => {
    setActiveSlideId(id)
    setQuickSlide(null)
  }

  // Double click atau auto-advance tap tempo: langsung Go Live
  const handleGoLiveSlide = (id: string) => {
    if (show && activeItem.id === show.itemId) {
      const at = activeItem.slides.findIndex(sl => sl.id === id)
      if (at >= 0) { showCmd(`goto ${slideForPage(show, at, activeItem.slides.length)}`); return }
    }
    setActiveSlideId(id)
    setLiveSlideId(id)
    setIsLive(true)
    setIsBlank(false)
    setIsClearText(false)
    setQuickSlide(null)
  }

  /**
   * Double click in the Background Playlist: when the item is not on air yet, put only that background
   * on air (text / page cleared) — a double click on a slide brings the text back. On an item that is
   * already live the background just changes (same as a single click), the text stays.
   */
  const handleGoLiveBackground = (bgId: string) => {
    if (isEmpty) return
    updateItem({ activeBgId: bgId })
    if (isLive && !isBlank && liveItem?.id === activeItem.id) return
    setLiveSlideId(activeSlide.id)
    setIsLive(true)
    setIsBlank(false)
    setIsClearText(true)
    setQuickSlide(null)
  }

  const updateBackground = (bg: SlideBackground) =>
    setItems(prev => prev.map(i => i.id === activeItemId ? { ...i, background: bg } : i))

  const updateTextStyle = (style: Partial<TextStyle>) =>
    setItems(prev => prev.map(i =>
      i.id === activeItemId ? { ...i, textStyle: { ...i.textStyle, ...style } } : i
    ))

  const updateItem = (patch: Partial<ServiceItem>) =>
    setItems(prev => prev.map(i => i.id === activeItemId ? { ...i, ...patch } : i))

  /**
   * Switch a song's arrangement (and optionally its list of arrangements). The selected / live slide
   * stays on the same lyric when it still plays, so switching on air does not jump the output.
   */
  const setItemArrangement = (itemId: string, patch: Pick<ServiceItem, 'arrangementId'> & Partial<Pick<ServiceItem, 'arrangements' | 'defaultArrangementId'>>) => {
    const old = items.find(i => i.id === itemId)
    if (!old) return
    const updated: ServiceItem = { ...old, ...patch }
    setItems(prev => prev.map(i => (i.id === itemId ? updated : i)))
    if (activeItemId === itemId || activeItem.id === itemId) setActiveSlideId(cur => remapSlideId(updated, cur))
    if (liveItem?.id === itemId) setLiveSlideId(cur => (cur ? remapSlideId(updated, cur) : cur))
  }

  // anim = null → group follows the item's default animation again
  const updateGroupAnimation = (group: string, anim: TextAnimation | null) =>
    setItems(prev => prev.map(i => {
      if (i.id !== activeItemId) return i
      const next = { ...(i.groupAnimations ?? {}) }
      if (anim) next[group] = anim
      else delete next[group]
      return { ...i, groupAnimations: next }
    }))

  const updateSlide = (slideId: string, updates: Partial<typeof activeItem.slides[0]>) =>
    setItems(prev => prev.map(item => ({
      ...item,
      // A repeated slide (arrangement) edits the slide it comes from — every appearance follows
      slides: item.slides.map(s => s.id === sourceSlideId(slideId) ? { ...s, ...updates } : s),
    })))

  // ── Song text edits (Edit Lagu from the Library, the Urutan Ibadah or the slide grid) ──
  const itemsRef = useRef(items)
  itemsRef.current = items
  const [songEditItemId, setSongEditItemId] = useState<string | null>(null)
  const [arrEditItemId, setArrEditItemId]   = useState<string | null>(null)
  const arrEditItem = arrEditItemId ? items.find(i => i.id === arrEditItemId) ?? null : null

  /**
   * Arrangement editor saved: the song in the library (when it is there), every copy of the song in
   * the service gets the new list; the edited item keeps / switches its pick.
   */
  const saveArrangements = async (item: ServiceItem, list: SongArrangement[], defaultId: string | undefined, use: string | undefined) => {
    // Library song: the SONG_ARRANGEMENTS_SAVED listener updates the other copies in the service
    const ref = songRefOf(item)
    if (ref) await saveSongArrangements(ref, list, defaultId)
    const keep = (i: ServiceItem) => (i.arrangementId && list.some(a => a.id === i.arrangementId) ? i.arrangementId : undefined)
    setItemArrangement(item.id, { arrangements: list, defaultArrangementId: defaultId, arrangementId: use ?? keep(item) })
  }

  /**
   * New lyrics for every copy of the song in the service (or only `onlyItemId` for a song that is not
   * in the library). Slides keep their id and per-slide settings by position, so the slide on air stays
   * on air with its new text; when the song got shorter, selection / live move to its last slide.
   */
  const applySongEdit = (edited: EditableSong, onlyItemId?: string) => {
    const matches = (i: ServiceItem) =>
      onlyItemId ? i.id === onlyItemId : edited.id != null && songIdOf(i) === edited.id
    const stamp = Date.now().toString(36)
    const prev  = itemsRef.current
    const next  = prev.map(item => {
      if (!matches(item)) return item
      const slides = edited.slides.map((s, idx) => {
        const old = item.slides[idx]
        return old
          ? { ...old, label: s.label, text: s.lyrics }
          : { id: `${item.id}_e${stamp}_${idx + 1}`, label: s.label, text: s.lyrics }
      })
      return { ...item, title: edited.title, subtitle: edited.artist, slides }
    })
    if (!next.some((item, i) => item !== prev[i])) return
    const exists   = (id: string | null) => !!id && next.some(i => playSlides(i).some(s => s.id === id))
    const fallback = (id: string | null) => {
      const before = findPlayedSlide(prev, id)?.item
      const after  = next.find(i => i.id === before?.id)
      return after ? playSlides(after).at(-1)?.id ?? null : null
    }
    itemsRef.current = next
    setItems(next)
    setActiveSlideId(cur => (exists(cur) ? cur : fallback(cur) ?? cur))
    setLiveSlideId(cur => (cur == null || exists(cur) ? cur : fallback(cur)))
  }

  const applySongEditRef = useRef(applySongEdit)
  applySongEditRef.current = applySongEdit
  useEffect(() => {
    const onEdited = (e: Event) => applySongEditRef.current((e as CustomEvent<EditableSong>).detail)
    window.addEventListener(SONG_EDITED, onEdited)
    return () => window.removeEventListener(SONG_EDITED, onEdited)
  }, [])

  // Arrangements edited from the Pustaka: copies of that song in the service get the new list
  const onArrangementsSavedRef = useRef((_d: SongArrangementsSavedDetail) => {})
  onArrangementsSavedRef.current = d => {
    for (const item of items) {
      const r = songRefOf(item)
      if (!r || r.id !== d.songId || r.zh !== d.zh) continue
      const keep = item.arrangementId && d.arrangements.some(a => a.id === item.arrangementId) ? item.arrangementId : undefined
      setItemArrangement(item.id, { arrangements: d.arrangements, defaultArrangementId: d.defaultArrangementId, arrangementId: keep })
    }
  }
  useEffect(() => {
    const on = (e: Event) => onArrangementsSavedRef.current((e as CustomEvent<SongArrangementsSavedDetail>).detail)
    window.addEventListener(SONG_ARRANGEMENTS_SAVED, on)
    return () => window.removeEventListener(SONG_ARRANGEMENTS_SAVED, on)
  }, [])

  const songEditItem = songEditItemId ? items.find(i => i.id === songEditItemId) ?? null : null

  // Text animation chosen in Edit Lagu: every copy of the song in the service follows (or one service-only song)
  const applySongAnimation = (a: SongAnimation, match: (i: ServiceItem) => boolean) =>
    setItems(prev => prev.map(i => {
      if (i.type !== 'song' || !match(i)) return i
      const textStyle = { ...i.textStyle }
      if (a.all) textStyle.animation = a.all
      else delete textStyle.animation
      const groupAnimations = isDefaultSongAnimation(a) ? defaultGroupAnimations(appSettings) : (a.groups ?? {})
      return { ...i, textStyle, groupAnimations }
    }))
  const applySongAnimationRef = useRef(applySongAnimation)
  applySongAnimationRef.current = applySongAnimation
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<SongAnimationSavedDetail>).detail
      applySongAnimationRef.current(d.animation, i => !i.songZhId && songIdOf(i) === d.songId)
    }
    window.addEventListener(SONG_ANIMATION_SAVED, on)
    return () => window.removeEventListener(SONG_ANIMATION_SAVED, on)
  }, [])

  const handleAddScripture = ({ title, subtitle, slides }: ScriptureAddPayload) => {
    const newId = `sc_${Date.now()}`
    const newItem: ServiceItem = {
      id: newId,
      type: 'scripture',
      title,
      subtitle,
      slides: slides.map((s, i) => ({
        id: `${newId}_v${i + 1}`,
        label: s.label,
        text: s.text,
      })),
      background: { ...appSettings.display1.scriptureBackground },
      textStyle: defaultTextStyle(appSettings, 'scripture'),
    }
    setItems(prev => [...prev, newItem])
    setActiveItemId(newId)
    setActiveSlideId(newItem.slides[0]!.id)
  }

  // App defaults (Settings ⚙) apply unless the song already has its own saved defaults.
  // A saved song with no animation of its own still gets the Verse / Chorus / Bridge defaults.
  const handleAddSong = (raw: ServiceItem, hasSavedSettings = false) => {
    const base = !hasSavedSettings ? applyAppDefaults(raw, appSettings)
      : raw.groupAnimations === undefined && raw.textStyle.animation === undefined
        ? { ...raw, groupAnimations: defaultGroupAnimations(appSettings) } : raw
    const item = withUniqueSlideIds(base, items)
    setItems(prev => [...prev, item])
    setActiveItemId(item.id)
    setActiveSlideId(firstSlideId(item))
  }

  const makeMediaItem = (file: MediaFile, newId = `media_${Date.now()}`): ServiceItem => {
    const SUBTITLES: Record<MediaFile['mediaType'], string> = {
      image: 'Gambar', video: 'Video', ppt: 'PowerPoint', pdf: 'PDF', slides: 'Presentasi',
    }
    const newItem: ServiceItem = {
      id: newId,
      type: 'media',
      title: file.name,
      subtitle: file.pages ? `${SUBTITLES.slides} · ${file.pages.length} hal` : SUBTITLES[file.mediaType],
      // Presentation: one slide per page image; other media: a single slide
      slides: file.pages
        ? file.pages.map((url, i) => ({ id: `${newId}_p${i + 1}`, label: `Hal ${i + 1}`, text: '', image: url }))
        : [{ id: `${newId}_s0`, label: file.name, text: '' }],
      background: { type: 'solid', color: '#000000' },
      textStyle: { ...DEFAULT_TEXT_STYLE },
      mediaUrl: file.url,
      mediaType: file.mediaType,
      ...(file.pages ? { sourceFile: file.id } : {}),
    }
    return newItem
  }

  // Operator remote → Media tab: library file as a service item (reused if already added).
  // PDFs reuse the pages rendered for the Speaker, otherwise they are rendered here.
  const openLibraryMedia = async (file: string) => {
    const id = LIB_PREFIX + file
    const existing = items.find(i => i.id === id)
    if (existing) { setActiveItemId(id); setActiveSlideId(existing.slides[0]!.id); return }
    const list = await fetch('/api/media/').then(r => r.json() as Promise<{
      files?: { file: string; name: string; kind: MediaFile['mediaType'] | 'audio'; url: string; playable?: boolean }[]
    }>)
    const m = list.files?.find(f => f.file === file)
    if (!m || m.kind === 'ppt' || m.kind === 'audio' || m.playable === false) return
    let media: MediaFile = { id: m.file, name: m.name, url: m.url, size: 0, mediaType: m.kind }
    if (m.kind === 'pdf') {
      const deck  = speakerDecks.find(d => d.file === m.file && d.pages.length)
      const pages = deck?.pages ?? await convertPdfToSlides(
        new File([await fetch(m.url).then(r => r.blob())], m.name, { type: 'application/pdf' }))
      if (!pages.length) return
      media = { ...media, mediaType: 'slides', url: pages[0]!, pages, name: m.name.replace(/\.pdf$/i, '') }
    }
    const item = makeMediaItem(media, id)
    setItems(prev => prev.some(i => i.id === id) ? prev : [...prev, item])
    setActiveItemId(id)
    setActiveSlideId(item.slides[0]!.id)
  }

  const handleAddMedia = (file: MediaFile) => {
    const newItem = makeMediaItem(file)
    setItems(prev => [...prev, newItem])
    setActiveItemId(newItem.id)
    setActiveSlideId(newItem.slides[0]!.id)
  }

  const handleQuickLaunch = (text: string, label: string, version = 'TB') => {
    setQuickSlide({ text, label, version })
    setIsLive(true)
    setIsBlank(false)
    setIsClearText(false)   // a new verse always shows its text
    // Also show in CenterPanel (monitor view): add/replace a single reusable Quick item
    const qSlide = { id: '__qs__', label, text }
    setItems(prev => {
      const idx = prev.findIndex(i => i.id === '__quick__')
      const old = idx >= 0 ? prev[idx] : undefined
      // Keep the operator's background / text style / playlist across quick verses
      const qItem: ServiceItem = {
        id: '__quick__',
        type: 'scripture',
        title: label,
        subtitle: 'Quick',
        slides: [qSlide],
        background: old?.background ?? { ...appSettings.display1.scriptureBackground },
        textStyle:  old?.textStyle  ?? defaultTextStyle(appSettings, 'scripture'),
        bgPlaylist: old?.bgPlaylist,
        activeBgId: old?.activeBgId,
      }
      if (idx >= 0) { const n = [...prev]; n[idx] = qItem; return n }
      return [...prev, qItem]
    })
    setActiveItemId('__quick__')
    setActiveSlideId('__qs__')
    setLiveSlideId('__qs__')
  }

  const handleGotoItem = (itemId: string) => {
    const item = items.find(i => i.id === itemId)
    if (!item) return
    setActiveItemId(itemId)
    setActiveSlideId(firstSlideId(item))
    setLiveSlideId(firstSlideId(item))
    setIsLive(true)
    setIsBlank(false)
    setQuickSlide(null)
  }

  const handleDeleteItem = (id: string) => {
    const idx = items.findIndex(i => i.id === id)
    if (idx < 0) return
    const newItems = items.filter(i => i.id !== id)
    setItems(newItems)
    if (id === activeItem.id) {
      const next = newItems[Math.min(idx, newItems.length - 1)]
      setActiveItemId(next?.id ?? '')
      setActiveSlideId(next ? firstSlideId(next) : '')
    }
    // Removing what is on air takes it off air
    if (id === liveItem?.id || (id === '__quick__' && quickSlide)) {
      setIsLive(false)
      setLiveSlideId(null)
      setQuickSlide(null)
    }
  }

  /** Move item `id` so it lands at index `to` (Urutan Ibadah drag-drop / ▲▼). Live & selection stay put. */
  const handleMoveItem = (id: string, to: number) => {
    setItems(prev => {
      const from = prev.findIndex(i => i.id === id)
      if (from < 0) return prev
      const target = Math.max(0, Math.min(prev.length - 1, to))
      if (target === from) return prev
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(target, 0, moved!)
      return next
    })
  }

  const handleLoadScene = (loadedItems: ServiceItem[], scene: SceneRef) => {
    if (!loadedItems.length) return
    setCurrentScene(scene)
    // Scenes saved before slide ids were unique per item may hold the same song twice
    const normalized: ServiceItem[] = []
    for (const item of loadedItems.filter(i => i.id !== '__quick__')) {
      normalized.push(withUniqueSlideIds({
        ...item,
        background: item.background ?? (item.type === 'song' ? DEFAULT_SONG_BG : DEFAULT_SCRIPTURE_BG),
        textStyle: item.textStyle ?? DEFAULT_TEXT_STYLE,
      }, normalized))
    }
    setItems(normalized)
    const first = normalized[0] ?? loadedItems[0]!
    setActiveItemId(first.id)
    setActiveSlideId(firstSlideId(first))
    setLiveSlideId(null)
    setIsLive(false)
    setQuickSlide(null)
  }

  // ── Phone remote (Operator / Speaker) — snapshot out, commands in ──

  const scriptureText = (type: ServiceItem['type'], s: Slide) =>
    type === 'scripture' && appSettings.scripture.showReference && s.label && s.text ? `${s.label}\n“${s.text}”` : s.text

  const remoteNext = ((): RemoteSnapshot['next'] => {
    if (quickSlide || isEmpty) return null
    if (!isLive) return { label: activeSlide.label, text: scriptureText(activeItem.type, activeSlide) || activeItem.title }
    const base = liveItem ?? activeItem
    const basePlay   = playSlides(base)
    const idx  = basePlay.findIndex(s => s.id === liveSlideId)
    const nextInItem = basePlay[idx + 1]
    const nextItem   = nextInItem ? base : items[items.findIndex(i => i.id === base.id) + 1]
    const slide      = nextInItem ?? (nextItem ? playSlides(nextItem)[0] : undefined)
    return slide && nextItem ? { label: slide.label || nextItem.title, text: scriptureText(nextItem.type, slide) || nextItem.title } : null
  })()

  // Songs, scripture, announcements and presentation decks have a Background Playlist
  const hasBgPlaylist = !isEmpty && (activeItem.type !== 'media' || activeItem.mediaType === 'slides')

  const remoteSnapshot: RemoteSnapshot = {
    isLive, isBlank, isClear: isClearText,
    live: rawLiveSlide ? {
      title: quickSlide ? quickSlide.label : (liveItem ?? activeItem).title,
      label: quickSlide ? '' : rawLiveSlide.label,
      text: withReference(rawLiveSlide).text || (liveItem ?? activeItem).title,
    } : null,
    next: remoteNext,
    items: items.map(i => ({ id: i.id, title: i.title, subtitle: i.subtitle, kind: ITEM_KIND[i.type] })),
    activeItemId: isEmpty ? '' : activeItem.id,
    activeTitle: activeItem.title,
    liveItemId: liveItem?.id ?? null,
    slides: isEmpty ? [] : activePlay.map(s => ({ id: s.id, label: s.label, text: s.text, image: s.image })),
    activeSlideId: activeSlide.id,
    liveSlideId,
    runningText: runningText?.text ?? null,
    decks: speakerDecks
      .filter(d => d.kind !== 'pdf' || d.pages.length)   // a PDF waits until its pages are rendered
      .map(d => ({ id: d.file, name: d.name, kind: d.kind, pages: d.pages.length ? d.pages : [d.url] })),
    liveDeck: isLive && liveItem?.id.startsWith(DECK_PREFIX)
      ? { id: liveItem.id.slice(DECK_PREFIX.length), page: Math.max(0, liveItem.slides.findIndex(s => s.id === liveSlideId)) }
      : null,
    liveImage: isLive && !isBlank && !isClearText ? (rawLiveSlide?.image ?? (liveMediaType === 'image' ? liveMediaUrl ?? null : null)) : null,
    textAnim: isEmpty || activeItem.type === 'media' ? null : {
      presets: TEXT_ANIM_PRESETS.map(p => p.name),
      current: presetNameOf(activeItem.textStyle.animation),
    },
    bgPlaylist: !hasBgPlaylist ? null : {
      entries: (activeItem.bgPlaylist ?? []).map(remoteBg),
      activeId: activeItem.activeBgId ?? null,
    },
    props: propsApi.props.map(p => ({ id: p.id, name: p.name, on: activePropIds.includes(p.id), logo: p.isLogo })),
    clear: { text: isClearText, bg: isClearBg },
    stage: { message: stageMessage, timer: stageTimer },
    arrangement: isEmpty || activeItem.type !== 'song' ? null : {
      list: (activeItem.arrangements ?? []).map(a => ({ id: a.id, name: a.name })),
      activeId: activeItem.arrangementId && activeItem.arrangements?.some(a => a.id === activeItem.arrangementId) ? activeItem.arrangementId : null,
    },
  }
  const remoteJson = JSON.stringify(remoteSnapshot)
  useEffect(() => { window.electronAPI?.remoteSendState?.(remoteJson) }, [remoteJson])

  // ── Stage display (pulpit screen): live + next slide, items, timer, message ──
  const stageState = ((): Omit<StageSnapshot, 'now'> => {
    const onAir = isLive
    const blank = isBlank
    let live: StageSnapshot['live'] = null
    let next: StageSnapshot['next'] = null
    let liveTitle: string | null = null
    let nextTitle: string | null = null
    if (quickSlide) {
      live = blank ? null : stageQuickSlide(quickSlide.label, quickSlide.text)
      liveTitle = `Alkitab · ${quickSlide.label}`
    } else if (!isEmpty) {
      // Live: the slide on air and what follows it (into the next item); standby: the selected slide
      const base  = isLive ? (liveItem ?? activeItem) : activeItem
      const play  = playSlides(base)
      const cur   = isLive ? (liveSlide ?? activeSlide) : activeSlide
      const idx   = play.findIndex(x => x.id === cur.id)
      const after = items[items.findIndex(i => i.id === base.id) + 1]
      if (isLive) {
        if (!blank) live = stageSlide(base, cur)
        liveTitle = base.title
        const n = play[idx + 1]
        const nItem = n ? base : after
        const nSlide = n ?? (after ? playSlides(after)[0] : undefined)
        if (nItem && nSlide && !blank) next = stageSlide(nItem, nSlide)
        nextTitle = after?.title ?? null
      } else {
        next = stageSlide(base, cur)
        nextTitle = base.title
      }
    }
    return {
      onAir, blank, live, next, liveItem: liveTitle, nextItem: nextTitle,
      timer: stageTimer, message: stageMessage,
      layout: appSettings.stage ?? DEFAULT_STAGE_LAYOUT,
      lowSpec: appSettings.performance.lowSpecMode,
    }
  })()
  const stageJson = JSON.stringify(stageState)
  // The remote server stamps each send with the PC clock ("now"), so screens with a wrong clock still agree
  useEffect(() => { window.electronAPI?.stageSendState?.(stageJson) }, [stageJson])
  const stageShownOn = [
    ...(appSettings.output.display3.enabled ? ['Display 3'] : []),
    ...(appSettings.output.display2.enabled && appSettings.output.display2.mode === 'stage' ? ['Display 2'] : []),
    ...(remoteClients.stage > 0 ? [`${remoteClients.stage} layar terhubung`] : []),
  ]

  // Commands arrive asynchronously — always run them against the latest handlers / state
  const remoteCommand = useRef<(cmd: RemoteCommand) => void>(() => {})
  remoteCommand.current = (cmd: RemoteCommand) => {
    switch (cmd.type) {
      case 'prev':  handlePrev(); break
      case 'next':  handleNext(); break
      case 'live':  handleGoLive(); break
      case 'blank': handleBlank(); break
      case 'clear': handleClearText(); break
      case 'prop':  if (propsApi.props.some(p => p.id === cmd.id)) toggleProp(cmd.id, cmd.on); break
      case 'logo':  handleLogo(); break
      case 'stageMessage': if (typeof cmd.text === 'string') sendStageMessage(cmd.text, !!cmd.flash); break
      case 'stageClear': setStageMessage(null); break
      case 'timer': timerAction(cmd.timer); break
      case 'clearLayer':
        if (cmd.layer === 'all') handleClearAll()
        else if (cmd.layer === 'text') handleClearText()
        else if (cmd.layer === 'bg') handleClearBg()
        else if (cmd.layer === 'props') handleClearProps()
        break
      case 'selectItem': {
        const item = items.find(i => i.id === cmd.id)
        if (item) { setActiveItemId(item.id); setActiveSlideId(firstSlideId(item)) }
        break
      }
      case 'moveItem': {
        const idx = items.findIndex(i => i.id === cmd.id)
        if (idx >= 0 && (cmd.delta === 1 || cmd.delta === -1)) handleMoveItem(cmd.id, idx + cmd.delta)
        break
      }
      case 'deck': {
        // Marked file → its own service item (added once), that page on air
        const deck = speakerDecks.find(d => d.file === cmd.id)
        if (!deck) break
        const id   = DECK_PREFIX + deck.file
        const item = items.find(i => i.id === id) ?? makeMediaItem(deckToMedia(deck), id)
        if (!items.some(i => i.id === id)) setItems(prev => [...prev, item])
        const slide = item.slides[cmd.page] ?? item.slides[0]!
        setActiveItemId(id)
        handleGoLiveSlide(slide.id)
        break
      }
      case 'deckStep': {
        if (show && liveItem?.id === show.itemId) { showCmd(cmd.delta > 0 ? 'next' : 'prev'); break }
        // Only moves a Speaker presentation that is on air — never songs / verses
        if (!isLive || !liveItem?.id.startsWith(DECK_PREFIX)) break
        const idx  = liveItem.slides.findIndex(s => s.id === liveSlideId)
        const next = liveItem.slides[idx + cmd.delta]
        if (next) { setActiveItemId(liveItem.id); handleGoLiveSlide(next.id) }
        break
      }
      case 'media':
        void openLibraryMedia(cmd.file).catch(() => {})
        break
      case 'quick':
        if (cmd.text && cmd.label) handleQuickLaunch(cmd.text, cmd.label, cmd.version)
        break
      case 'liveSlide': {
        const item = items.find(i => i.id === cmd.itemId)
        if (item && playSlides(item).some(s => s.id === cmd.slideId)) { setActiveItemId(item.id); handleGoLiveSlide(cmd.slideId) }
        break
      }
      case 'textAnim': {
        // Same as a preset button in Animasi Teks with "Semua slide" — on the selected item
        if (isEmpty || activeItem.type === 'media') break
        const current = activeItem.textStyle.animation ?? DEFAULT_TEXT_ANIMATION
        if (cmd.preset === 'none') { updateTextStyle({ animation: { ...DEFAULT_TEXT_ANIMATION } }); break }
        const preset = TEXT_ANIM_PRESETS.find(p => p.name === cmd.preset)
        if (preset) updateTextStyle({ animation: presetAnimation(preset.anim, current) })
        break
      }
      case 'bg': {
        // Same as clicking a tile in Background Playlist (live when the item is on air)
        if (!hasBgPlaylist) break
        if (cmd.id === null || activeItem.bgPlaylist?.some(e => e.id === cmd.id)) updateItem({ activeBgId: cmd.id ?? undefined })
        break
      }
      case 'arrangement': {
        // Same as the Urutan dropdown in the item header
        if (isEmpty || activeItem.type !== 'song') break
        if (cmd.id === null || activeItem.arrangements?.some(a => a.id === cmd.id)) setItemArrangement(activeItem.id, { arrangementId: cmd.id ?? undefined })
        break
      }
    }
  }
  useEffect(() => window.electronAPI?.onRemoteCommand?.(cmd => remoteCommand.current(cmd as RemoteCommand)), [])
  useEffect(() => window.electronAPI?.onRemoteClients?.(setRemoteClients), [])

  const editingSlide = editSlideId
    ? items.flatMap(i => i.slides).find(s => s.id === sourceSlideId(editSlideId)) ?? null
    : null
  const editingItem = editSlideId
    ? items.find(i => i.slides.some(s => s.id === sourceSlideId(editSlideId))) ?? activeItem
    : activeItem

  return (
    <div className="flex flex-col select-none"
      style={{ background: '#0f1117', color: '#f1f5f9', zoom: ui.zoom, height: `${100 / ui.zoom}vh` }}>
      <TopBar
        isLive={isLive}
        isBlank={isBlank}
        onGoLive={handleGoLive}
        onBlank={handleBlank}
        service={items}
        onQuickLaunch={handleQuickLaunch}
        onGotoItem={handleGotoItem}
        onOpenSettings={() => setShowSettings(true)}
        onOpenRemote={() => setShowRemote(true)}
        remoteCount={remoteClients.operator + remoteClients.speaker}
        wall={{
          visible: appSettings.wall.matrix.control !== 'off',
          on: wallOn,
          busy: wallBusy,
          onToggle: async () => {
            const next = !wallOn
            setWallBusy(true)
            try {
              const r = await switchWall(appSettings.wall.matrix, next)
              // Manual: the operator presses the matrix buttons, so the reminder stays until dismissed
              setWallMsg({ ok: r.ok, text: r.message, sticky: appSettings.wall.matrix.control === 'manual' || !r.ok })
              if (r.ok) setWallOn(next)
            } finally {
              setWallBusy(false)
            }
          },
        }}
      />

      <SecondScreenNotice enabled={appSettings.output.display1.enabled} />

      <div className="flex flex-1 overflow-hidden">
        <LeftPanel
          service={items}
          activeItemId={activeItemId}
          liveItemId={liveItem?.id ?? null}
          onSelectItem={id => {
            setActiveItemId(id)
            const item = items.find(i => i.id === id)
            if (item) setActiveSlideId(firstSlideId(item))
          }}
          onDeleteItem={handleDeleteItem}
          onMoveItem={handleMoveItem}
          onEditSong={setSongEditItemId}
          onSetArrangement={(id, arrangementId) => setItemArrangement(id, { arrangementId })}
          onEditArrangements={setArrEditItemId}
          onAddScripture={handleAddScripture}
          onAddSong={handleAddSong}
          onAddMedia={handleAddMedia}
          onQuickLaunch={handleQuickLaunch}
          scriptureFollow={scriptureFollow}
          onLoadScene={handleLoadScene}
          currentScene={currentScene}
          onSceneSaved={setCurrentScene}
        />

        {isEmpty ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 min-w-0 text-center px-6"
            style={{ background: '#0f1117' }}>
            <div className="text-sm font-medium" style={{ color: '#94a3b8' }}>Urutan Ibadah masih kosong</div>
            <div className="text-xs" style={{ color: '#475569' }}>
              Tambahkan lagu, ayat, atau media dari Pustaka di kiri — atau buka Scene yang sudah disimpan.
            </div>
          </div>
        ) : (
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {(show || (activeItem.type === 'media' && activeItem.mediaType === 'slides' && activeItem.sourceFile)) && (
          <SlideShowBar
            show={show}
            showTitle={show ? items.find(i => i.id === show.itemId)?.title ?? '' : ''}
            item={activeItem}
            busy={showBusy}
            error={showError}
            canRun={typeof window !== 'undefined' && !!window.electronAPI?.slideshowStart}
            onStart={() => void startSlideShow(activeItem)}
            onCmd={showCmd}
            onOpenShowItem={() => {
              const it = show && items.find(i => i.id === show.itemId)
              if (it) { setActiveItemId(it.id); if (liveSlideId) setActiveSlideId(liveSlideId) }
            }}
            onDismissError={() => setShowError('')}
          />
        )}
        {activeItem.type === 'song' && (activeItem.lyricVideo || lyricBarItemId === activeItem.id) && (
          <LyricVideoBar
            item={activeItem}
            live={lvItem?.id === activeItem.id}
            play={lvItem?.id === activeItem.id ? lyricPlay : null}
            liveIndex={lvItem?.id === activeItem.id ? lvIndex : -1}
            livePart={lyricPart}
            onChange={next => setItemLyricVideo(activeItem.id, next)}
            onCmd={lyricCmd}
            onClose={() => setLyricBarItemId(null)}
          />
        )}
        <CenterPanel
          item={activeItem}
          onLyricStep={lyricStep}
          onLyricVideo={() => setLyricBarItemId(id => (id === activeItem.id ? null : activeItem.id))}
          activeSlideId={activeSlideId}
          liveSlideId={liveSlideId}
          isLive={isLive}
          onSelectSlide={handleSelectSlide}
          onGoLiveSlide={handleGoLiveSlide}
          onGoLiveBackground={handleGoLiveBackground}
          onClearLive={handleClearText}
          isClearLive={isClearText}
          clearLayers={{
            bg: isClearBg, propsOn: activeProps.length > 0,
            onBg: handleClearBg, onProps: handleClearProps, onAll: handleClearAll,
          }}
          onEditSlide={setEditSlideId}
          onEditSong={() => setSongEditItemId(activeItem.id)}
          onUpdateSlide={updateSlide}
          bgLibrary={bgLibrary}
          onUpdateItem={updateItem}
          onUpdateTextStyle={updateTextStyle}
          onUpdateGroupAnimation={updateGroupAnimation}
          mediaControl={mediaControl}
          mediaStatus={mediaStatus}
          onMediaControl={updateMediaControl}
          onSaveDefaultBackground={saveDefaultBackground}
          defaultImageFill={appSettings.presentation.imageFill}
          onSetArrangement={arrangementId => setItemArrangement(activeItem.id, { arrangementId })}
          onEditArrangements={() => setArrEditItemId(activeItem.id)}
        />
        </div>
        )}

        <RightPanel
          previewProps={propsOn.display1 ? activeProps : []}
          clearBg={isClearBg}
          propsOnCount={activeProps.length}
          stageActive={!!stageMessage || !!stageTimer?.running}
          stagePanel={
            <StagePanel
              timer={stageTimer}
              message={stageMessage}
              onTimer={timerAction}
              onMessage={sendStageMessage}
              onClearMessage={() => setStageMessage(null)}
              shownOn={stageShownOn}
            />
          }
          propsPanel={
            <PropsPanel
              api={propsApi}
              activeIds={activePropIds}
              onToggle={id => toggleProp(id)}
              logoOn={logoOn}
              hasLogo={logoIds.length > 0}
              onLogo={handleLogo}
              onClearProps={handleClearProps}
              hiddenEverywhere={!propsOn.display1 && !propsOn.display2}
              subtitleClash={subtitleClash.map(n => `Display ${n}`)}
              chromaKey={([1, 2] as const).map(n => (propsOn[`display${n}`] ? chromaColor(appSettings.output[`display${n}`]) : null)).find(c => c != null) ?? null}
            />
          }
          isEmpty={isEmpty}
          runningText={runningText}
          onRunningText={setRunningText}
          chromaKey={chromaColor(out1)}
          keyLive={chromaColor(out1) != null && chromaApplies(out1.chromaFor, outputState.itemType)}
          subtitle={out1.subtitle}
          subtitleSize={out1.subtitleSize}
          liveSlide={effectiveLiveSlide && lvHidesText ? { ...effectiveLiveSlide, text: '' } : effectiveLiveSlide}
          lyricShow={lyricShow}
          bumper={bumperNow?.display1 ? bumperNow : null}
          isBlank={isBlank}
          isLive={isLive}
          onNext={handleNext}
          onPrev={handlePrev}
          onBlank={handleBlank}
          onGoLive={handleGoLive}
          activeItem={activeItem}
          liveBackground={liveBackground}
          liveImageFill={liveImageFill}
          liveTextStyle={liveTextStyle}
          liveMediaUrl={liveMediaUrl}
          liveMediaType={liveMediaType}
          mediaControl={mediaControl}
          onMediaStatus={handleMediaStatus}
          onUpdateBackground={updateBackground}
          bgLibrary={bgLibrary}
          onUpdateTextStyle={updateTextStyle}
        />
      </div>

      <StatusBar
        item={activeItem}
        slide={quickSlide ? { id: '__qs__', label: quickSlide.label, text: quickSlide.text } : activeSlide}
        liveSlideId={quickSlide ? '__quick__' : liveSlideId}
        isLive={isLive}
        remotes={remoteClients}
        onOpenRemote={() => setShowRemote(true)}
      />

      {scaleToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg text-xs font-semibold pointer-events-none"
          style={{ background: 'rgba(15,17,23,0.92)', border: '1px solid #2a3347', color: '#e2e8f0', zIndex: 100 }}>
          Ukuran tampilan {Math.round(ui.zoom * 100)}%{ui.mode === 'auto' ? ' (otomatis)' : ''}
          <span style={{ color: '#64748b' }}> · Ctrl + / − · Ctrl 0 = otomatis</span>
        </div>
      )}

      {wallMsg && (
        <button onClick={() => setWallMsg(null)}
          className="fixed top-16 right-4 max-w-md px-3 py-2 rounded-lg text-xs font-semibold text-left"
          style={{
            background: wallMsg.ok ? 'rgba(6,78,59,0.95)' : 'rgba(127,29,29,0.95)',
            border: `1px solid ${wallMsg.ok ? '#059669' : '#dc2626'}`, color: '#f8fafc', zIndex: 100,
          }}>
          🧱 {wallMsg.text}
          {wallMsg.sticky && <span className="block text-[10px] font-normal mt-0.5" style={{ color: '#cbd5e1' }}>Klik untuk menutup</span>}
        </button>
      )}

      {showRemote && <RemoteModal clients={remoteClients} onClose={() => setShowRemote(false)} />}

      {showSettings && (
        <SettingsModal
          settings={appSettings}
          bgLibrary={bgLibrary}
          currentScene={currentScene}
          onSave={handleSaveSettings}
          onCreateScene={handleCreateScene}
          onClose={() => setShowSettings(false)}
        />
      )}

      {editingSlide && (
        <SlideEditModal
          slide={editingSlide}
          item={editingItem}
          onSave={updateSlide}
          onClose={() => setEditSlideId(null)}
        />
      )}

      {songEditItem && (
        <AddSongModal
          song={{
            id: songIdOf(songEditItem),
            title: songEditItem.title,
            artist: songEditItem.subtitle,
            slides: songEditItem.slides.map(s => ({ label: s.label, lyrics: s.text })),
            // what the operator sees now (the Center Panel may have changed it without saving to the song)
            animation: songEditItem.textStyle.animation || songEditItem.groupAnimations
              ? { all: songEditItem.textStyle.animation ?? null, groups: songEditItem.groupAnimations ?? {} }
              : { all: null, groups: null },
            lyricVideo: songEditItem.lyricVideo ?? null,
          }}
          // Library songs reach every copy through SONG_EDITED / SONG_ANIMATION_SAVED; a service-only song changes just this item
          onSaved={edited => {
            if (edited.id != null) return
            applySongEdit(edited, songEditItem.id)
            if (edited.animation) applySongAnimation(edited.animation, i => i.id === songEditItem.id)
            if (edited.lyricVideo !== undefined) {
              const lv = edited.lyricVideo ?? undefined
              setItems(prev => prev.map(i => (i.id === songEditItem.id ? { ...i, lyricVideo: lv } : i)))
            }
          }}
          onClose={() => setSongEditItemId(null)}
        />
      )}

      {arrEditItem && (
        <ArrangementModal
          title={arrEditItem.title}
          slides={arrEditItem.slides}
          arrangements={arrEditItem.arrangements ?? []}
          defaultId={arrEditItem.defaultArrangementId}
          initialId={arrEditItem.arrangementId}
          savesToSong={!!songRefOf(arrEditItem)}
          canUse
          onSave={(list, defaultId, use) => saveArrangements(arrEditItem, list, defaultId, use)}
          onClose={() => setArrEditItemId(null)}
        />
      )}
    </div>
  )
}
