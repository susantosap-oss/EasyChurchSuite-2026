export type ItemType = 'song' | 'scripture' | 'announcement' | 'media'
// 'slides' = presentation converted to one image per slide (e.g. PDF pages)
export type MediaType = 'image' | 'video' | 'ppt' | 'pdf' | 'slides'
export type AnimatedBgType = 'gradient-pulse' | 'aurora' | 'worship' | 'fire' | 'custom'
export type VerticalPosition = 'top' | 'upper' | 'center' | 'lower' | 'bottom'
export type TextAlignMode = 'left' | 'center' | 'right'

export interface SlideBackground {
  type: 'solid' | 'gradient' | 'image' | 'video' | 'animated'
  color?: string
  gradient?: string
  imageUrl?: string
  videoUrl?: string
  imageOverlayOpacity?: number  // 0–1 dark overlay for image/video/custom-animated
  animated?: AnimatedBgType
  animatedCustomUrl?: string   // blob URL for custom video/GIF animated background
  animatedCustomType?: 'video' | 'gif'
}

export interface TextStyle {
  fontFamily: string
  fontSize: number          // px @ 1920-wide design
  fontWeight: 'normal' | 'bold'
  fontStyle?: 'normal' | 'italic'
  textAlign: TextAlignMode
  verticalPosition: VerticalPosition
  positionOffset: number    // extra px from edge (top→top offset, bottom→bottom offset)
  color: string
  shadow: boolean
  /** Shadow strength 0–100 (undefined = 50, the classic look) */
  shadowStrength?: number
  outline: boolean
  outlineColor: string
  /** Stroke (outline) width, px @ 1920-wide design (undefined = 2) */
  outlineWidth?: number
  lineHeight: number        // 1.0–3.0
  animation?: TextAnimation // optional — older scenes have none
  /** Mandarin song: slide text is 汉字 / pinyin / Indonesia triplets, drawn with their own sizes */
  mandarin?: MandarinLines
}

export interface MandarinLines {
  pinyin: boolean           // show the pinyin line
  indo: boolean             // show the Indonesian line
  pinyinScale: number       // size relative to 汉字 (0.3–1)
  indoScale: number
  indoColor: string
}

export const DEFAULT_MANDARIN_LINES: MandarinLines = {
  pinyin: true, indo: true, pinyinScale: 0.5, indoScale: 0.6, indoColor: '#fde68a',
}

export type TextEnterEffect =
  | 'none' | 'fade' | 'zoom-in' | 'zoom-out' | 'slide-up' | 'slide-down'
  | 'blur' | 'bounce' | 'pop' | 'flip' | 'type' | 'shatter' | 'glitch' | 'dissolve'
export type TextLoopEffect = 'none' | 'pulse' | 'glow' | 'neon' | 'float' | 'bounce' | 'breathe'
export type TextAnimUnit = 'slide' | 'line' | 'word' | 'char'

export interface TextAnimation {
  enter: TextEnterEffect    // plays each time the slide changes
  loop: TextLoopEffect      // runs continuously after the entrance
  unit: TextAnimUnit        // animate the whole slide, or per line / word / character
  duration: number          // ms — entrance duration per unit
  stagger: number           // ms — delay between consecutive units
  loopSpeed: number         // s  — one loop cycle
  glowColor: string         // glow / neon color
  /** Exit when the slide changes: the entrance played backwards at this speed (undefined / 'none' = cut) */
  exit?: TextExitSpeed
}

export type TextExitSpeed = 'none' | 'fast' | 'medium' | 'slow'
export const TEXT_EXIT_MS: Record<TextExitSpeed, number> = { none: 0, fast: 250, medium: 500, slow: 800 }

/** Exit duration (ms) of a slide's text animation — 0 when it has no exit or no entrance to reverse */
export function textExitMs(anim: TextAnimation | undefined): number {
  return anim && anim.enter !== 'none' && anim.exit ? TEXT_EXIT_MS[anim.exit] : 0
}

export const DEFAULT_TEXT_ANIMATION: TextAnimation = {
  enter: 'none',
  loop: 'none',
  unit: 'slide',
  duration: 600,
  stagger: 60,
  loopSpeed: 2,
  glowColor: '#60a5fa',
}

export const DEFAULT_TEXT_STYLE: TextStyle = {
  fontFamily: 'Tahoma, sans-serif',
  fontSize: 72,
  fontWeight: 'normal',
  textAlign: 'center',
  verticalPosition: 'center',
  positionOffset: 0,
  color: '#ffffff',
  shadow: true,
  outline: false,
  outlineColor: '#000000',
  lineHeight: 1.4,
}

/**
 * Shadow + stroke of slide text. Sizes are in em of the chosen font size so they shrink together with
 * auto-fit and with the preview scale. The stroke is painted behind the letters (paint-order), so it
 * thickens the outline without eating the fill.
 */
export function textEffectStyle(t: TextStyle): { textShadow: string; WebkitTextStroke: string; paintOrder?: string } {
  const em = (px: number) => `${(px / Math.max(1, t.fontSize)).toFixed(4)}em`
  const k = Math.max(0, Math.min(100, t.shadowStrength ?? 50)) / 50     // 0…2, 1 = classic
  const textShadow = t.shadow && k > 0
    ? `0 ${em(2 * k)} ${em(8 * k)} rgba(0,0,0,${Math.min(1, 0.5 + 0.4 * k).toFixed(2)}), 0 0 ${em(24 * k)} rgba(0,0,0,${Math.min(1, 0.6 * k).toFixed(2)})`
    : 'none'
  const w = Math.max(0, t.outlineWidth ?? 2)
  if (!t.outline || w === 0) return { textShadow, WebkitTextStroke: '0' }
  return { textShadow, WebkitTextStroke: `${em(w * 2)} ${t.outlineColor}`, paintOrder: 'stroke fill' }
}

export const DEFAULT_SONG_BG: SlideBackground = {
  type: 'animated',
  animated: 'gradient-pulse',
}

export const DEFAULT_SCRIPTURE_BG: SlideBackground = {
  type: 'solid',
  color: '#0a0f1a',
}

export interface Slide {
  id: string
  label: string
  text: string
  note?: string
  backgroundOverride?: SlideBackground
  textStyleOverride?: Partial<TextStyle>
  jedaBars?: number  // pause N bars before auto-advancing to next slide
  image?: string     // full-slide picture shown letterboxed above the background (presentation pages)
}

export interface ServiceItem {
  id: string
  type: ItemType
  title: string
  subtitle: string
  slides: Slide[]
  background: SlideBackground
  textStyle: TextStyle
  mediaUrl?: string
  mediaType?: MediaType
  /** Presentations: the library PDF the pages came from (Slide Show PowerPoint plays its kept PPTX) */
  sourceFile?: string
  groupAnimations?: Record<string, TextAnimation>  // per group ("Verse", "Chorus", …) — overrides textStyle.animation
  songId?: number          // songs.id in the database (songs only)
  songZhId?: number        // songs_zh.id — Mandarin song (operated like a song, own library)
  bgPlaylist?: BgEntry[]   // operator's background playlist for this item
  activeBgId?: string      // bgPlaylist entry currently used on output (undefined = item background)
  imageFill?: ImageFill    // presentation pages that are not 16:9 (4:3): what fills the sides (undefined = Settings default)
  /** Songs: the song's arrangements (copied in, so a saved scene keeps them even if the song changes) */
  arrangements?: SongArrangement[]
  /** Songs: arrangement in use — undefined = Default (slides in their own order) */
  arrangementId?: string
  /** Songs: the song's ★ default arrangement (kept so the editor does not lose it) */
  defaultArrangementId?: string
  /** Songs: transparent lyric video shown instead of the ECS text (see lib/lyricVideo.ts) */
  lyricVideo?: import('@/lib/lyricVideo').LyricVideo
}

/** A named order of a song's groups, e.g. ["Verse 1","Chorus","Verse 2","Chorus","Bridge","Chorus"] */
export interface SongArrangement {
  id: string
  name: string
  order: string[]   // group labels; a group with several slides plays all of them
}

/**
 * Sides of a presentation page that is not 16:9 (e.g. 4:3), the page itself stays whole in the middle:
 * blur  = the page itself, enlarged and blurred behind it (like CapCut)
 * bg    = the item's Background Playlist pick, blurred (no pick → blur)
 * black = black bars
 */
export type ImageFill = 'blur' | 'bg' | 'black'

export const IMAGE_FILL_LABEL: Record<ImageFill, string> = {
  blur: 'Blur slide', bg: 'Blur background', black: 'Hitam',
}

/** The fill a deck really uses: the item's own choice or the default; 'bg' without a playlist pick → 'blur' */
export function resolveImageFill(item: ServiceItem, fallback: ImageFill): ImageFill {
  const fill = item.imageFill ?? fallback
  return fill === 'bg' && !pickedBackground(item) ? 'blur' : fill
}

export interface BgEntry {
  id: string
  name: string
  group: 'solid' | 'gradient' | 'animated' | 'media'
  background: SlideBackground
}

/** Background picked in the item's playlist, if any */
export function pickedBackground(item: ServiceItem): SlideBackground | undefined {
  return item.bgPlaylist?.find(e => e.id === item.activeBgId)?.background
}

/**
 * Give every slide of `item` an id that no other service item uses. Slide ids identify what is
 * live, so the same song added twice must not share them — otherwise the output follows the
 * first copy and ignores background / animation changes made on the other one.
 */
export function withUniqueSlideIds(item: ServiceItem, others: ServiceItem[]): ServiceItem {
  const taken = new Set(others.filter(o => o.id !== item.id).flatMap(o => o.slides.map(s => s.id)))
  const ids = item.slides.map(s => s.id)
  const clean = ids.every(id => !taken.has(id)) && new Set(ids).size === ids.length
  if (clean) return item
  const base = `${item.id}_${Math.random().toString(36).slice(2, 6)}`
  return { ...item, slides: item.slides.map((s, i) => ({ ...s, id: `${base}_s${i + 1}` })) }
}

/** DB song id of an item — older scenes only encoded it in the item id ("song_12_…") */
export function songIdOf(item: ServiceItem): number | undefined {
  if (item.type !== 'song') return undefined
  if (item.songId) return item.songId
  const m = item.id.match(/^song_(\d+)(?:_|$)/)
  return m ? Number(m[1]) : undefined
}

/** Per-song presenter defaults stored in songs.settings */
export interface SongSettings {
  background: SlideBackground
  textStyle: TextStyle
  groupAnimations?: Record<string, TextAnimation>
  /** "Semua bagian" animation from Edit Lagu — also set when the song has no saved textStyle */
  animation?: TextAnimation
  /** Video Lirik attached to the song */
  lyricVideo?: import('@/lib/lyricVideo').LyricVideo
  bgPlaylist?: BgEntry[]
  activeBgId?: string
  /** Kept by the server when presenter settings are saved — written only through { arrangements } */
  arrangements?: SongArrangement[]
  defaultArrangementId?: string
}

/** Saved defaults that change how a song looks (an arrangement alone does not count) */
export function hasLookSettings(s: SongSettings | null | undefined): boolean {
  return !!s && (!!s.background || !!s.textStyle)
}

/** Drop session-only blob: URLs — they are dead after a reload */
export function stripBlobUrls<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_k, v) =>
    typeof v === 'string' && v.startsWith('blob:') ? undefined : v)) as T
}

export function songSettingsOf(item: ServiceItem): SongSettings {
  return stripBlobUrls({
    background: item.background,
    textStyle: item.textStyle,
    groupAnimations: item.groupAnimations,
    bgPlaylist: item.bgPlaylist,
    activeBgId: item.activeBgId,
    lyricVideo: item.lyricVideo,
  })
}

/** "Verse 2" → "Verse" — all slides of the same group type share one animation */
export function animGroupKey(label: string): string {
  return label.replace(/\s*\d+\s*$/, '').trim() || label
}

/** Effective text style of a slide: item style ← group animation ← slide override */
export function resolveTextStyle(item: ServiceItem, slide?: Slide | null): TextStyle {
  const base = slide?.textStyleOverride ? { ...item.textStyle, ...slide.textStyleOverride } : item.textStyle
  const groupAnim = slide ? item.groupAnimations?.[animGroupKey(slide.label)] : undefined
  if (groupAnim && !slide?.textStyleOverride?.animation) return { ...base, animation: groupAnim }
  return base
}

// ── Live video: the Output player is the master (picture + audio); the Center panel is a remote ──

export interface MediaControl {
  playing: boolean
  muted: boolean
  volume: number            // 0–1
  loop: boolean
  /** One-shot seek request; applied once per nonce, only to the matching video url */
  seek: { url: string; time: number; nonce: number } | null
}

export interface MediaStatus {
  url: string | null
  currentTime: number
  duration: number
  ended: boolean
}

export const DEFAULT_MEDIA_CONTROL: MediaControl = {
  playing: true, muted: false, volume: 1, loop: false, seek: null,
}
