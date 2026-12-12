// Props: graphics over the slide (logo, "LIVE" text, lower third) that stay put while slides and
// backgrounds change. The library lives in SQLite (presenter_props); which props are ON is operator
// session state only. No React here.

export type PropKind = 'image' | 'text' | 'lowerThird' | 'lowerThird2'
export const PROP_KINDS: PropKind[] = ['image', 'text', 'lowerThird', 'lowerThird2']
/** 9 anchor points: t/m/b (top / middle / bottom) + l/c/r (left / centre / right) */
export type PropAnchor = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br'

export interface PropDef {
  id: string
  name: string
  kind: PropKind
  /** Toggled together by the ⭐ Logo button / L key */
  isLogo: boolean
  anchor: PropAnchor
  /** px @1920-wide design, inwards from the anchored edge */
  offsetX: number
  offsetY: number
  /** image: width in % of the frame; text / lower third: font size in px @1920 */
  size: number
  opacity: number      // 0–1
  fadeInMs: number
  fadeOutMs: number
  imageUrl?: string
  /** text: the text; lower third: the name */
  text?: string
  /** lower third: role / title under the name */
  subtitle?: string
  fontFamily?: string
  color?: string
  bold?: boolean
  /** Box behind text / the lower third bar ('' = none) */
  boxColor?: string
  /** lower third (2): up to 5 lines, each with its own font and size (empty lines are not shown) */
  lines?: PropLine[]
  /** lower third (2): text alignment inside the bar */
  align?: PropAlign
}

export type PropAlign = 'left' | 'center' | 'right'

export interface PropLine {
  text: string
  /** CSS font stack */
  fontFamily: string
  /** px @1920 */
  size: number
  bold: boolean
  /** Space above this line (from the line before it), px @1920 — not used on the first line */
  gapAbove?: number
}

/** Plus Jakarta Sans ships with the app (next/font, works offline): its CSS variable, then the name */
export const JAKARTA_STACK = 'var(--font-jakarta), "Plus Jakarta Sans", sans-serif'
export const LOWER_THIRD2_LINES = 5

export function defaultLines(): PropLine[] {
  const sizes = [56, 36, 30, 30, 30]
  const texts = ['Nama', 'Jabatan', '', '', '']
  return sizes.map((size, i) => ({ text: texts[i]!, fontFamily: JAKARTA_STACK, size, bold: true, gapAbove: 4 }))
}

/** Always exactly 5 lines (older / partial data padded with the defaults) */
export function propLines(p: Pick<PropDef, 'lines'>): PropLine[] {
  const d = defaultLines()
  return d.map((def, i) => {
    const l = p.lines?.[i]
    return l ? { ...def, ...l } : p.lines ? { ...def, text: '' } : def
  })
}

export const PROP_KIND_LABEL: Record<PropKind, string> = { image: 'Gambar', text: 'Teks', lowerThird: 'Lower Third', lowerThird2: 'Lower Third (2)' }
export const PROP_KIND_ICON: Record<PropKind, string> = { image: '🖼', text: 'T', lowerThird: '▭', lowerThird2: '☰' }

export const ANCHORS: PropAnchor[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br']

export function defaultProp(kind: PropKind): Omit<PropDef, 'id'> {
  const base = { kind, isLogo: false, opacity: 1, fadeInMs: 400, fadeOutMs: 400, bold: true, color: '#ffffff', fontFamily: 'Tahoma, sans-serif' }
  switch (kind) {
    case 'image':
      return { ...base, name: 'Logo', isLogo: true, anchor: 'tr', offsetX: 48, offsetY: 40, size: 12, boxColor: '' }
    case 'text':
      return { ...base, name: 'LIVE', text: 'LIVE', anchor: 'tl', offsetX: 48, offsetY: 40, size: 40, color: '#ffffff', boxColor: '#dc2626' }
    case 'lowerThird':
      return { ...base, name: 'Lower Third', text: 'Nama', subtitle: 'Jabatan', anchor: 'bl', offsetX: 96, offsetY: 120, size: 52, boxColor: '#1e3a8a', fadeInMs: 500 }
    case 'lowerThird2':
      return { ...base, name: 'Lower Third (2)', fontFamily: JAKARTA_STACK, lines: defaultLines(), align: 'left', anchor: 'bl', offsetX: 96, offsetY: 120, size: 56, boxColor: '#1e3a8a', fadeInMs: 500 }
  }
}

/** Absolute position of a prop in a frame scaled by `scale` (frame width / 1920) */
export function anchorStyle(p: Pick<PropDef, 'anchor' | 'offsetX' | 'offsetY'>, scale: number): Record<string, string | number> {
  const v = p.anchor[0], h = p.anchor[1]
  const x = p.offsetX * scale, y = p.offsetY * scale
  const s: Record<string, string | number> = {}
  const tx = h === 'c' ? '-50%' : '0', ty = v === 'm' ? '-50%' : '0'
  if (h === 'l') s.left = x
  else if (h === 'r') s.right = x
  else s.left = `calc(50% + ${x}px)`
  if (v === 't') s.top = y
  else if (v === 'b') s.bottom = y
  else s.top = `calc(50% + ${y}px)`
  s.transform = `translate(${tx}, ${ty})`
  return s
}

/** Parse a stored row's JSON, falling back to the kind's defaults for missing fields */
export function propFromRow(row: { id: number; name: string; kind: string; is_logo: number; data: string | null }): PropDef {
  const kind = ((PROP_KINDS as string[]).includes(row.kind) ? row.kind : 'text') as PropKind
  let data: Partial<PropDef> = {}
  try { data = row.data ? JSON.parse(row.data) as Partial<PropDef> : {} } catch { /* keep defaults */ }
  return { ...defaultProp(kind), ...data, id: String(row.id), name: row.name, kind, isLogo: !!row.is_logo }
}

/** Upload / serve URLs of prop images (data/props) */
export function propFileUrl(name: string): string {
  // No trailing slash: with trailingSlash=true Next redirects paths ending in a file extension
  return `/api/props/file/${encodeURIComponent(name)}`
}
