// Mandarin songs: 汉字 + Pinyin + Indonesia per lyric line. Offline only (pinyin-pro is bundled).
// Shared by the import preview (browser) and the songs-zh API (server).
import { pinyin, customPinyin } from 'pinyin-pro'

// Church readings that differ from the dictionary default (祢 = "You" for God, 祂 = "He" for God)
customPinyin({ 祢: 'nǐ', 祂: 'tā', 袮: 'nǐ' })

/** One lyric line in three languages ('' when missing) */
export interface ZhRow { zh: string; py: string; id: string }

export interface ZhSlide {
  label: string
  rows: ZhRow[]
  /** Import preview only: rows whose pinyin was generated (not typed by the team) */
  autoPinyin?: number[]
}

export interface ZhSongDraft { title: string; slides: ZhSlide[]; source?: string }

const HANZI = /[㐀-䶿一-鿿豈-﫿]/
const TONE_MARK = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i
const LABEL = /^(verse|ver|v|bait|reff?|refrain|chorus|pre[- ]?chorus|pre[- ]?reff?|bridge|intro|outro|ending|coda|interlude|tag|主歌|副歌|桥段|間奏|间奏|尾声|尾聲)\s*\d*\s*[:.]?$/i

export const isHanziLine = (s: string) => HANZI.test(s)

const FULLWIDTH: Record<string, string> = { '，': ',', '。': '.', '！': '!', '？': '?', '；': ';', '：': ':', '、': ',', '“': '"', '”': '"', '‘': "'", '’': "'", '（': '(', '）': ')', '…': '…' }

/** Pinyin with tone marks for a line of 汉字, punctuation kept readable: "zhǔ a, nǐ shì wǒ de lì liàng" */
export function toPinyin(hanzi: string): string {
  const py = pinyin(hanzi, { nonZh: 'consecutive' })
  return py
    .replace(/[，。！？；：、“”‘’（）…]/g, ch => FULLWIDTH[ch] ?? ch)
    .replace(/\s+([,.!?;:)…"'])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Letters only, no tones, ü→u — to compare a typed pinyin line with the one computed from 汉字 */
function letters(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ü|v/g, 'u').replace(/[^a-z]/g, '')
}

function similar(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  // Levenshtein — lines are short (< 100 letters)
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return 1 - prev[b.length]! / Math.max(a.length, b.length)
}

/** Is `latin` the pinyin of `hanzi`? Works with or without tone marks; tolerates a few 多音字 differences */
export function isPinyinOf(latin: string, hanzi: string): boolean {
  if (!hanzi || isHanziLine(latin)) return false
  const want = letters(pinyin(hanzi, { toneType: 'none', nonZh: 'removed' }))
  return similar(letters(latin), want) >= 0.75
}

export const isLabelLine = (s: string) => LABEL.test(s.trim())

/**
 * Lines of one slide → rows. Any order the team uses works:
 *   per line  — 汉字 / pinyin / indo, 汉字 / pinyin / indo …
 *   per block — all 汉字, then all pinyin, then all indo
 * A latin line is pinyin when it matches the next 汉字 line still waiting for pinyin
 * (or carries tone marks); every other latin line is the Indonesian translation.
 * Pinyin that is missing is generated (and listed in autoPinyin).
 */
export function parseZhSlide(lines: string[], fallbackLabel: string): ZhSlide {
  const clean = lines.map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  let label = fallbackLabel
  if (clean.length > 1 && isLabelLine(clean[0]!)) label = clean.shift()!.replace(/[:.]$/, '')

  const zh: string[] = [], py: string[] = [], id: string[] = []
  for (const line of clean) {
    if (isHanziLine(line)) { zh.push(line); continue }
    const waiting = zh[py.length]
    if (waiting != null && (isPinyinOf(line, waiting) || TONE_MARK.test(line))) { py.push(line); continue }
    id.push(line)
  }

  const n = Math.max(zh.length, id.length)
  const rows: ZhRow[] = []
  const autoPinyin: number[] = []
  for (let i = 0; i < n; i++) {
    const z = zh[i] ?? ''
    let p = py[i] ?? ''
    if (z && !p) { p = toPinyin(z); autoPinyin.push(i) }
    rows.push({ zh: z, py: p, id: id[i] ?? '' })
  }
  return { label, rows, autoPinyin }
}

/** Slide text used on screen: three lines per row (汉字, pinyin, indo) — SlideCanvas draws them in triplets */
export function zhSlideText(rows: ZhRow[]): string {
  return rows.map(r => `${r.zh}\n${r.py}\n${r.id}`).join('\n')
}

/** Inverse of zhSlideText */
export function zhRowsFromText(text: string): ZhRow[] {
  const l = text.split('\n')
  const rows: ZhRow[] = []
  for (let i = 0; i < l.length; i += 3) rows.push({ zh: l[i] ?? '', py: l[i + 1] ?? '', id: l[i + 2] ?? '' })
  return rows
}

/** Search text of a song: title, 汉字, pinyin (toneless) and Indonesian */
export function zhSearchText(title: string, slides: { rows: ZhRow[] }[]): string {
  const all = [title, letters(pinyin(title, { toneType: 'none', nonZh: 'consecutive' }))]
  for (const s of slides) for (const r of s.rows) all.push(r.zh, letters(r.py), r.id)
  return all.join('\n').toLowerCase()
}

/** Normalise a search query the same way (toneless pinyin works too) */
export function zhQueryParts(q: string): string[] {
  return q.toLowerCase().split(/\s+/).filter(Boolean).map(w => (isHanziLine(w) ? w : w.normalize('NFD').replace(/[̀-ͯ]/g, '')))
}
