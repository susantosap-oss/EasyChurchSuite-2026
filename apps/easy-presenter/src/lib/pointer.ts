// Presentation pointer / clicker support.
//
// Pointers are seen by the PC as a keyboard (or a mouse). Each brand sends different keys for its
// buttons: most send PageUp / PageDown, some arrow keys, media keys, or the mouse Back / Forward
// buttons. The defaults below cover the common ones; any other pointer is taught with
// Settings → Pointer → "Rekam tombol" (records whatever its button sends).

export type PointerAction = 'next' | 'prev' | 'blank'

export interface PointerSettings {
  enabled: boolean
  /**
   * Also while another program has the focus (Windows-wide), but only while a PPT / PDF is on air or Slide
   * Show PowerPoint runs, and only for keys nobody types with (Page Up / Down, media, F keys)
   */
  global: boolean
  /** Tokens from pointerToken() / mouseToken() per action */
  next: string[]
  prev: string[]
  blank: string[]
}

export const DEFAULT_POINTER: PointerSettings = {
  enabled: true,
  global: true,
  next:  ['PageDown', 'ArrowDown', 'MediaTrackNext', 'Mouse5'],
  prev:  ['PageUp', 'ArrowUp', 'MediaTrackPrevious', 'Mouse4'],
  blank: ['.'],
}

export const POINTER_ACTION_LABEL: Record<PointerAction, string> = {
  next: 'Slide berikutnya ▶',
  prev: '◀ Slide sebelumnya',
  blank: 'Blank halaman',
}

/** Keyboard event → token. Ctrl / Alt / Win combinations are never pointer buttons (null). */
export function pointerToken(e: KeyboardEvent): string | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null
  const k = e.key
  if (!k || k === 'Unidentified' || k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'Meta') return null
  if (k.length === 1) return k === ' ' ? 'Space' : k.toLowerCase()
  return e.shiftKey ? `Shift+${k}` : k   // e.g. Shift+F5 (the "play" button of many pointers)
}

/** Mouse button → token (Mouse4 = Back, Mouse5 = Forward; left / right / middle are never taken) */
export function mouseToken(e: MouseEvent): string | null {
  return e.button === 3 ? 'Mouse4' : e.button === 4 ? 'Mouse5' : null
}

/** Keys that do nothing in a single-line input — those still drive the slides while the search box has focus */
export function worksInInput(token: string): boolean {
  const k = token.startsWith('Shift+') ? token.slice(6) : token
  return k === 'PageUp' || k === 'PageDown' || /^F\d{1,2}$/.test(k) || k.startsWith('Media') || k.startsWith('Audio')
}

/** Buttons that may be taken Windows-wide (worksInInput keys) per action — for the Electron global shortcuts */
export function globalPointerKeys(s: PointerSettings): Record<PointerAction, string[]> {
  const pick = (a: string[]) => a.filter(worksInInput)
  return { next: pick(s.next), prev: pick(s.prev), blank: pick(s.blank) }
}

export function pointerActionFor(token: string | null, s: PointerSettings | undefined): PointerAction | null {
  if (!token || !s?.enabled) return null
  if (s.next.includes(token))  return 'next'
  if (s.prev.includes(token))  return 'prev'
  if (s.blank.includes(token)) return 'blank'
  return null
}

/** Friendly name of a token for the Settings list */
export function tokenLabel(t: string): string {
  const names: Record<string, string> = {
    PageDown: 'Page Down', PageUp: 'Page Up', ArrowDown: '↓', ArrowUp: '↑', ArrowLeft: '←', ArrowRight: '→',
    MediaTrackNext: 'Media ⏭', MediaTrackPrevious: 'Media ⏮', MediaPlayPause: 'Media ⏯',
    AudioVolumeUp: 'Volume +', AudioVolumeDown: 'Volume −',
    Mouse4: 'Mouse Back', Mouse5: 'Mouse Forward', Space: 'Spasi', Escape: 'Esc', '.': 'Titik (.)',
  }
  if (t.startsWith('Shift+')) return 'Shift + ' + tokenLabel(t.slice(6))
  return names[t] ?? (t.length === 1 ? t.toUpperCase() : t)
}

/** Put a token on one action only (removes it from the others) */
export function assignToken(s: PointerSettings, action: PointerAction, token: string): PointerSettings {
  const strip = (a: string[]) => a.filter(x => x !== token)
  const next = { ...s, next: strip(s.next), prev: strip(s.prev), blank: strip(s.blank) }
  next[action] = [...next[action], token]
  return next
}
