// Application-wide presenter defaults (Settings ⚙). Stored in app_settings as JSON.
import type { SlideBackground, TextAnimation, TextStyle, ServiceItem, VerticalPosition, ItemType, ImageFill } from '../types'
import { DEFAULT_TEXT_STYLE, DEFAULT_SONG_BG, DEFAULT_SCRIPTURE_BG, DEFAULT_TEXT_ANIMATION } from '../types'
import { DEFAULT_STAGE_LAYOUT, type StageLayout } from '@/lib/stage'
import { DEFAULT_POINTER, type PointerSettings } from '@/lib/pointer'

export type TextPosition = 'top' | 'center' | 'bottom'

export interface DisplayTextSettings {
  /** Songs (and other text items) */
  fontFamily: string
  bold: boolean
  /** Bible verses have their own font */
  scriptureFontFamily: string
  scriptureBold: boolean
  italic: boolean
  shadow: boolean
  fontSize: number          // px @ 1920-wide design
  /** Songs (and other text items) */
  position: TextPosition
  /** Bible verses — long verses shrink to fit the screen */
  scripturePosition: TextPosition
  /** Bible verses font size, px @ 1920-wide design */
  scriptureFontSize: number
}

/** Which position setting a live item follows */
export type TextKind = 'song' | 'scripture'

export interface DisplaySettings {
  text: DisplayTextSettings
  songBackground: SlideBackground
  scriptureBackground: SlideBackground
  /**
   * Always use the background above for every live song / verse on this display, ignoring the
   * song's own saved background and Background Playlist (e.g. a livestream PC keyed by an ATEM)
   */
  alwaysSongBackground: boolean
  alwaysScriptureBackground: boolean
}

/** Solid presets offered in Settings → Background (chroma key colours first) */
export const SOLID_PRESETS: { label: string; color: string }[] = [
  { label: 'Biru Chroma', color: '#0000FF' },
  { label: 'Hijau Chroma', color: '#00FF00' },
  { label: 'Hitam', color: '#000000' },
]

/** '#0000ff' → [0, 0, 255]; anything unreadable → black */
export function hexToRgb(hex: string | undefined): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? '').trim())
  if (!m) return [0, 0, 0]
  const n = parseInt(m[1]!, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v || 0))).toString(16).padStart(2, '0')
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase()
}

/**
 * How Display 2 renders the live slide:
 * - custom: own font / position / backgrounds (Display 2 settings)
 * - mirror: identical to Display 1
 * - stage: the Stage display (pulpit monitor: live + next slide, clock, timer, operator messages)
 */
export type Display2Mode = 'custom' | 'mirror' | 'stage'

/**
 * Chroma key for a video switcher (ATEM). For the item types it is set for, the slide background
 * becomes the key colour so the keyer lays only the text over the camera; other items keep their
 * own background. Blank / nothing live / around media is the key colour too, so the running text
 * can still be keyed.
 */
export type ChromaKey = 'off' | 'green' | 'blue'

/** Which live items get the key-colour background (and the subtitle position) */
export type ChromaTarget = 'song' | 'scripture' | 'both'

export const CHROMA_COLORS: Record<Exclude<ChromaKey, 'off'>, string> = { green: '#00FF00', blue: '#0000FF' }

export interface OutputTarget {
  enabled: boolean
  displayId: number | null   // Electron display id; null = auto (first secondary screen)
  chromaKey: ChromaKey
  chromaFor: ChromaTarget
  /** Keyed items: text forced to the bottom of the frame (subtitles over the camera) */
  subtitle: boolean
  /** Subtitle font size, px @ 1920-wide design (replaces the item's own size while shown as subtitle) */
  subtitleSize: number
}

/** Display 3 (Stage): a screen of its own, no chroma / text settings */
export interface StageTarget {
  enabled: boolean
  displayId: number | null
}

/** Key colour for an output, or null when chroma key is off */
export function chromaColor(t: OutputTarget): string | null {
  return t.chromaKey === 'off' ? null : CHROMA_COLORS[t.chromaKey]
}

/** Whether a live item of this type is keyed under the chosen target */
export function chromaApplies(target: ChromaTarget, itemType: ItemType | null): boolean {
  if (itemType === 'song')      return target === 'song' || target === 'both'
  if (itemType === 'scripture') return target === 'scripture' || target === 'both'
  return false
}

/** Older saved settings: subtitle was on/off or a per-type mode, and there was no chromaFor */
function normalizeTarget<T extends OutputTarget>(def: T, raw: Partial<Record<keyof T, unknown>> | undefined): T {
  const r = (raw ?? {}) as Record<string, unknown>
  const merged = { ...def, ...r } as T
  const sub = r.subtitle
  const legacyFor = sub === 'song' || sub === 'scripture' || sub === 'both' ? sub : undefined
  merged.subtitle  = sub === true || legacyFor !== undefined
  merged.chromaFor = r.chromaFor === 'song' || r.chromaFor === 'scripture' || r.chromaFor === 'both'
    ? r.chromaFor : (legacyFor ?? def.chromaFor)
  return merged
}

export interface VideoLimits {
  autoConvert: boolean
  maxHeight: 720 | 1080 | 2160
  maxBitrateKbps: number
  maxFps: 30 | 60
  keepOriginal: boolean
}

/**
 * Wall mode: the two side TVs show the wings of a canvas that spans the videotron.
 * The HDMI matrix switches the TV outputs between the wings (Wall ON) and the normal feed (OFF).
 */
export type MatrixControl = 'off' | 'manual' | 'serial'
export type LineEnding = 'none' | 'cr' | 'lf' | 'crlf'

/** One matrix route: output `out` shows input `in` (1-based, as printed on the matrix) */
export interface MatrixRoute { out: number; in: number }

export interface MatrixSettings {
  /** off = no Wall button; manual = remind the operator which buttons to press; serial = RS-232 */
  control: MatrixControl
  port: string                  // COM3 …
  baud: number
  lineEnding: LineEnding
  /** Pause after each command, ms */
  gapMs: number
  /** One command per route; {in} {out} = 1…4, {in2} {out2} = 01…04 */
  template: string
  wallOn: MatrixRoute[]
  wallOff: MatrixRoute[]
}

/** Known command formats of cheap 4×4 HDMI matrices — offered as "try this" buttons */
export const MATRIX_TEMPLATES: { label: string; template: string; lineEnding: LineEnding }[] = [
  { label: '2B3. (MT-VIKI)',  template: '{in}B{out}.',           lineEnding: 'none' },
  { label: 'SW I2 O3 + CRLF', template: 'SW I{in} O{out}',       lineEnding: 'crlf' },
  { label: 'LINK:O3I2;END',   template: 'LINK:O{out}I{in};END',  lineEnding: 'none' },
  { label: '2V3.',            template: '{in}V{out}.',           lineEnding: 'none' },
  { label: 's in 2 av out 3!', template: 's in {in} av out {out}!', lineEnding: 'none' },
  { label: 'MT00SW0203NT',    template: 'MT00SW{in2}{out2}NT',   lineEnding: 'none' },
  { label: 'SET SW in2 out3', template: 'SET SW in{in} out{out}', lineEnding: 'crlf' },
]

/** Commands for a set of routes */
export function matrixCommands(m: MatrixSettings, routes: MatrixRoute[]): string[] {
  const pad = (n: number) => String(n).padStart(2, '0')
  return routes.map(r => m.template
    .replace(/\{in2\}/g, pad(r.in)).replace(/\{out2\}/g, pad(r.out))
    .replace(/\{in\}/g, String(r.in)).replace(/\{out\}/g, String(r.out)))
}

/** "OUT3 ← IN2, OUT4 ← IN3" */
export function describeRoutes(routes: MatrixRoute[]): string {
  return routes.map(r => `OUT${r.out} ← IN${r.in}`).join(', ')
}

export interface AppSettings {
  display1: DisplaySettings
  display2: DisplaySettings
  /** Default text animation per song group on Display 1 (null = none) */
  animations: { verse: TextAnimation | null; chorus: TextAnimation | null; bridge: TextAnimation | null }
  /** Bible verses on the output: reference line above the quoted verse, e.g. Yoh 3:16 / “Karena begitu besar…” */
  scripture: { showReference: boolean }
  /** Presentation pages that are not 16:9 (4:3): default fill of the sides (per file in the deck view) */
  presentation: { imageFill: ImageFill }
  output: {
    display1: OutputTarget
    display2: OutputTarget & { mode: Display2Mode }
    /** Optional third screen that only ever shows the Stage display (off by default) */
    display3: StageTarget
  }
  /** Stage display layout (Display 3, Display 2 mode Stage, and /stage in a browser) */
  stage: StageLayout
  performance: {
    hardwareAcceleration: boolean   // GPU compositing (restart required)
    gpuRasterization: boolean       // rasterize on GPU (restart required)
    maxMemoryMB: number             // V8 heap limit per window (restart required)
    /** Lighter rendering for low-end PCs: no text loop effects, no live video preview in the center panel */
    lowSpecMode: boolean
    /** Uploaded videos above these limits are converted to H.264 MP4 (needs FFmpeg) */
    video: VideoLimits
  }
  /** Reserved — NDI output is not implemented yet (needs the NDI SDK native addon) */
  ndi: { enabled: boolean; sourceName: string }
  wall: { matrix: MatrixSettings }
  /** Props (logo / text / lower third over the slide): where they show */
  props: PropsSettings
  /** Presentation pointer / clicker buttons → next / prev / blank */
  pointer: PointerSettings
  /** Bumper: picture / looping video on the outputs while nothing is live (e.g. when ECS opens) */
  bumper: BumperSettings
}

export interface BumperMedia { url: string; kind: 'image' | 'video'; name: string }
export type BumperSource = 'none' | 'file' | 'wallpaper'
/** Served picture of the PC's Windows desktop wallpaper */
export const WALLPAPER_URL = '/api/bumper/wallpaper/'
export interface BumperSettings {
  /** none = black; file = imported picture / video (media); wallpaper = the Windows desktop wallpaper of this PC */
  source: BumperSource
  media: BumperMedia | null
  display1: boolean
  display2: boolean
}

export type PropsOutput = 'display1' | 'display2' | 'stage' | 'browser'

export interface PropsSettings {
  /** Outputs that show props. Stage / Browser Source are kept for when those outputs exist */
  on: Record<PropsOutput, boolean>
}

/** Does this output show props? Only the per-output switch decides (also on a chroma-keyed / ATEM output) */
export function propsShownOn(s: AppSettings, out: PropsOutput): boolean {
  return !!s.props.on[out]
}

/** Default verse font — Inter ships with the app (globals.css @font-face), so it works on every PC */
export const DEFAULT_SCRIPTURE_FONT = 'Inter, sans-serif'

const DEFAULT_TEXT: DisplayTextSettings = {
  fontFamily: DEFAULT_TEXT_STYLE.fontFamily,   // Tahoma
  bold: true,
  scriptureFontFamily: DEFAULT_SCRIPTURE_FONT,
  scriptureBold: true,
  italic: false,
  shadow: true,
  fontSize: DEFAULT_TEXT_STYLE.fontSize,
  position: 'center',
  scripturePosition: 'center',
  scriptureFontSize: DEFAULT_TEXT_STYLE.fontSize,
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  display1: {
    text: { ...DEFAULT_TEXT }, songBackground: DEFAULT_SONG_BG, scriptureBackground: DEFAULT_SCRIPTURE_BG,
    alwaysSongBackground: false, alwaysScriptureBackground: false,
  },
  display2: {
    text: { ...DEFAULT_TEXT, fontSize: 56, position: 'bottom' },
    songBackground: { type: 'solid', color: '#000000' },
    scriptureBackground: { type: 'solid', color: '#000000' },
    alwaysSongBackground: true, alwaysScriptureBackground: true,
  },
  animations: { verse: null, chorus: null, bridge: null },
  scripture: { showReference: true },
  presentation: { imageFill: 'blur' },
  output: {
    display1: { enabled: true, displayId: null, chromaKey: 'off', chromaFor: 'both', subtitle: false, subtitleSize: 56 },
    display2: { enabled: false, displayId: null, mode: 'custom', chromaKey: 'off', chromaFor: 'both', subtitle: false, subtitleSize: 56 },
    display3: { enabled: false, displayId: null },
  },
  stage: { ...DEFAULT_STAGE_LAYOUT },
  performance: {
    hardwareAcceleration: true, gpuRasterization: true, maxMemoryMB: 4096, lowSpecMode: false,
    video: { autoConvert: true, maxHeight: 1080, maxBitrateKbps: 12000, maxFps: 30, keepOriginal: false },
  },
  ndi: { enabled: false, sourceName: 'EasyChurch Suite' },
  // Church: MT-VIKI MT-HD414. IN1 = ATEM, IN2 / IN3 = left / right wing from the PC, OUT3 / OUT4 = side TVs.
  // MT-VIKI ASCII format "<in>B<out>." (e.g. 2B3.) from the user's reference — not yet tested on the unit;
  // OEM boards may want "SW I<in> O<out>\r\n" instead (preset in Settings).
  wall: {
    matrix: {
      control: 'off', port: '', baud: 9600, lineEnding: 'none', gapMs: 300,
      template: '{in}B{out}.',
      wallOn:  [{ out: 3, in: 2 }, { out: 4, in: 3 }],
      wallOff: [{ out: 3, in: 1 }, { out: 4, in: 1 }],
    },
  },
  props: { on: { display1: true, display2: true, stage: false, browser: false } },
  pointer: { ...DEFAULT_POINTER },
  bumper: { source: 'none', media: null, display1: true, display2: false },
}

const OLD_DEFAULT_FONT = 'Inter, sans-serif'

/** Fill gaps from older saved JSON with defaults (one level deep per section) */
export function normalizeSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  const d = DEFAULT_APP_SETTINGS
  const r = raw ?? {}
  const disp = (x: Partial<DisplaySettings> | undefined, def: DisplaySettings): DisplaySettings => {
    const text = { ...def.text, ...x?.text }
    // Saved before verses had their own size: start from the song size
    if (x?.text && x.text.scriptureFontSize === undefined && x.text.fontSize !== undefined) text.scriptureFontSize = x.text.fontSize
    // Inter was the default slide font before Tahoma — settings that still hold it follow the new default
    if (text.fontFamily === OLD_DEFAULT_FONT) text.fontFamily = def.text.fontFamily
    // Saved before songs and verses had their own font: new defaults Tahoma Bold (songs) / Inter Bold (verses)
    if (x?.text && x.text.scriptureFontFamily === undefined) text.bold = true
    return { ...def, ...x, text }
  }
  return {
    display1: disp(r.display1, d.display1),
    display2: disp(r.display2, d.display2),
    animations: { ...d.animations, ...r.animations },
    scripture: { ...d.scripture, ...r.scripture },
    presentation: { ...d.presentation, ...r.presentation },
    output: {
      display1: normalizeTarget(d.output.display1, r.output?.display1),
      display2: normalizeTarget(d.output.display2, r.output?.display2),
      display3: { ...d.output.display3, ...r.output?.display3 },
    },
    stage: { ...d.stage, ...r.stage },
    performance: { ...d.performance, ...r.performance, video: { ...d.performance.video, ...r.performance?.video } },
    ndi: { ...d.ndi, ...r.ndi },
    wall: { ...d.wall, ...r.wall, matrix: { ...d.wall.matrix, ...r.wall?.matrix } },
    props: { ...d.props, ...r.props, on: { ...d.props.on, ...r.props?.on } },
    pointer: { ...d.pointer, ...r.pointer },
    bumper: { ...d.bumper, ...r.bumper, source: r.bumper?.source ?? (r.bumper?.media ? 'file' : 'none') },
  }
}

const POSITION_MAP: Record<TextPosition, VerticalPosition> = { top: 'top', center: 'center', bottom: 'bottom' }

/** Display text settings → the fields of TextStyle they control */
export function textSettingsToStyle(t: DisplayTextSettings, kind: TextKind = 'song'): Partial<TextStyle> {
  const sc = kind === 'scripture'
  return {
    fontFamily: sc ? t.scriptureFontFamily : t.fontFamily,
    fontWeight: (sc ? t.scriptureBold : t.bold) ? 'bold' : 'normal',
    fontStyle: t.italic ? 'italic' : 'normal',
    shadow: t.shadow,
    fontSize: kind === 'scripture' ? t.scriptureFontSize : t.fontSize,
    verticalPosition: POSITION_MAP[kind === 'scripture' ? t.scripturePosition : t.position],
  }
}

/** Text style for a new item, from Display 1 defaults */
export function defaultTextStyle(s: AppSettings, kind: TextKind = 'song'): TextStyle {
  return { ...DEFAULT_TEXT_STYLE, ...textSettingsToStyle(s.display1.text, kind) }
}

/** Group animations for a new song, from the Verse / Chorus / Bridge defaults */
export function defaultGroupAnimations(s: AppSettings): Record<string, TextAnimation> | undefined {
  const out: Record<string, TextAnimation> = {}
  if (s.animations.verse)  out.Verse  = s.animations.verse
  if (s.animations.chorus) { out.Chorus = s.animations.chorus; out.Reff = s.animations.chorus }
  if (s.animations.bridge) out.Bridge = s.animations.bridge
  return Object.keys(out).length ? out : undefined
}

/** Apply app defaults to a freshly created song / scripture item (before any saved song settings) */
export function applyAppDefaults(item: ServiceItem, s: AppSettings): ServiceItem {
  if (item.type === 'song') {
    return {
      ...item,
      background: { ...s.display1.songBackground },
      // a Mandarin song keeps its 汉字 / pinyin / Indonesia layout; an animation chosen for the song (Edit Lagu) stays
      textStyle: {
        ...defaultTextStyle(s),
        ...(item.textStyle.mandarin ? { mandarin: item.textStyle.mandarin } : {}),
        ...(item.textStyle.animation ? { animation: item.textStyle.animation } : {}),
      },
      groupAnimations: item.groupAnimations ?? defaultGroupAnimations(s),
    }
  }
  if (item.type === 'scripture') {
    return { ...item, background: { ...s.display1.scriptureBackground }, textStyle: defaultTextStyle(s, 'scripture') }
  }
  return item
}

/**
 * Settings were saved: bring the songs / verses already in the service up to date right away
 * (no restart). Only what changed in Settings is applied, so the operator's other per-song choices stay.
 */
export function applySettingsChange(item: ServiceItem, prev: AppSettings, next: AppSettings): ServiceItem {
  const kind: TextKind | null = item.type === 'song' ? 'song' : item.type === 'scripture' ? 'scripture' : null
  if (!kind) return item
  const before = textSettingsToStyle(prev.display1.text, kind)
  const after  = textSettingsToStyle(next.display1.text, kind)
  const patch: Partial<TextStyle> = {}
  for (const k of Object.keys(after) as (keyof TextStyle)[]) {
    if (before[k] !== after[k]) (patch as Record<string, unknown>)[k] = after[k]
  }
  let out = item
  if (Object.keys(patch).length) {
    out = {
      ...out,
      textStyle: { ...out.textStyle, ...patch },
      // slides with their own value for a changed key follow the new setting too
      slides: out.slides.map(sl => {
        const o = sl.textStyleOverride
        if (!o || !Object.keys(patch).some(k => k in o)) return sl
        const rest = { ...o }
        for (const k of Object.keys(patch)) delete rest[k as keyof TextStyle]
        return { ...sl, textStyleOverride: Object.keys(rest).length ? rest : undefined }
      }),
    }
  }
  const bgKey = kind === 'song' ? 'songBackground' : 'scriptureBackground'
  if (JSON.stringify(prev.display1[bgKey]) !== JSON.stringify(next.display1[bgKey])) {
    out = { ...out, background: { ...next.display1[bgKey] } }
  }
  if (kind === 'song') {
    const groups: [keyof AppSettings['animations'], string[]][] = [['verse', ['Verse']], ['chorus', ['Chorus', 'Reff']], ['bridge', ['Bridge']]]
    for (const [key, names] of groups) {
      if (JSON.stringify(prev.animations[key]) === JSON.stringify(next.animations[key])) continue
      const ga = { ...(out.groupAnimations ?? {}) }
      for (const n of names) {
        const a = next.animations[key]
        if (a) ga[n] = a
        else delete ga[n]
      }
      out = { ...out, groupAnimations: Object.keys(ga).length ? ga : undefined }
    }
  }
  return out
}

/** Animation presets offered in Settings (same family as the Animasi Teks panel) */
export const ANIMATION_PRESETS: { name: string; anim: TextAnimation | null }[] = [
  { name: 'Tidak ada',    anim: null },
  { name: 'Fade',         anim: { ...DEFAULT_TEXT_ANIMATION, enter: 'fade', unit: 'slide', duration: 600 } },
  { name: 'Smooth',       anim: { ...DEFAULT_TEXT_ANIMATION, enter: 'fade', unit: 'line', duration: 700, stagger: 150 } },
  { name: 'Zoom In',      anim: { ...DEFAULT_TEXT_ANIMATION, enter: 'zoom-in', unit: 'slide', duration: 600 } },
  { name: 'Slide Up',     anim: { ...DEFAULT_TEXT_ANIMATION, enter: 'slide-up', unit: 'line', duration: 600, stagger: 120 } },
  { name: 'Worship Glow', anim: { ...DEFAULT_TEXT_ANIMATION, enter: 'blur', loop: 'glow', unit: 'word', duration: 700, stagger: 80, loopSpeed: 3 } },
  { name: 'Neon Night',   anim: { ...DEFAULT_TEXT_ANIMATION, enter: 'fade', loop: 'neon', unit: 'slide', duration: 500, loopSpeed: 4, glowColor: '#e879f9' } },
  { name: 'Karaoke Pop',  anim: { ...DEFAULT_TEXT_ANIMATION, enter: 'pop', unit: 'char', duration: 400, stagger: 25 } },
  { name: 'Pulse',        anim: { ...DEFAULT_TEXT_ANIMATION, enter: 'fade', loop: 'pulse', unit: 'slide', duration: 500, loopSpeed: 2 } },
  { name: 'Shatter',      anim: { ...DEFAULT_TEXT_ANIMATION, enter: 'shatter', unit: 'char', duration: 700, stagger: 12 } },
  { name: 'Glitch',       anim: { ...DEFAULT_TEXT_ANIMATION, enter: 'glitch', unit: 'slide', duration: 700 } },
  { name: 'Dissolve',     anim: { ...DEFAULT_TEXT_ANIMATION, enter: 'dissolve', unit: 'char', duration: 800, stagger: 12 } },
]

export function presetNameOf(anim: TextAnimation | null): string {
  if (!anim) return 'Tidak ada'
  return ANIMATION_PRESETS.find(p => p.anim && JSON.stringify(p.anim) === JSON.stringify(anim))?.name ?? 'Kustom'
}

/** What the bumper shows (null = nothing, outputs stay black) */
export function bumperSource(b: BumperSettings): { url: string; kind: 'image' | 'video' } | null {
  if (b.source === 'wallpaper') return { url: WALLPAPER_URL, kind: 'image' }
  if (b.source === 'file' && b.media) return { url: b.media.url, kind: b.media.kind }
  return null
}
