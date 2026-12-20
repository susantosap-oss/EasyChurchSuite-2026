'use client'

import type { RefObject } from 'react'

type CaseMode = 'upper' | 'lower' | 'normal'

/**
 * Words that always start with a capital after Normalize, wherever they are in a line.
 * Indonesian suffixes stay attached: "Tuhanku", "Yesuslah", "Allahmu"…
 */
export const NORMALIZE_WORDS = ['Tuhan', 'Allah', 'Yesus', 'Kristus', 'Bapa']
/** Multi-word names: every word gets its capital ("anak allah" → "Anak Allah") */
export const NORMALIZE_PHRASES = ['Anak Allah', 'Roh Kudus']

const SUFFIX = '(?:ku|mu|nya|lah|kah|pun)?'
const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const capFirst = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)
const WORD_RE   = new RegExp(`(?<!\\p{L})(${NORMALIZE_WORDS.map(escapeRe).join('|')})(?=${SUFFIX}(?!\\p{L}))`, 'giu')
const PHRASE_RE = NORMALIZE_PHRASES.map(ph =>
  new RegExp(`(?<!\\p{L})${ph.split(/\s+/).map(escapeRe).join('\\s+')}(?!\\p{L})`, 'giu'))

/**
 * Pronouns for God: "kehendak-Mu", "menyembahMu", "padaMulah", "Mu" alone, "pada-Nya", "kasih-Ku".
 * - With a hyphen (-Mu / -Nya / -Ku) it is always God → capital.
 * - "mu" stuck to a word becomes "Mu", except words that just end in "mu" (kamu, ilmu, bertemu…)
 *   and "Tuhanmu" / "Allahmu" / "Bapamu" (= *your* God). When the original line was typed in normal
 *   mixed case with a small "mu" ("Serahkan hidupmu"), the writer meant a person — it stays small.
 * - "Nya" / "Ku" stuck to a word keep a capital only if the original already had one ("kasihNya").
 */
const MU_NOT_SUFFIX = ['kamu', 'ilmu', 'temu', 'tamu', 'jamu', 'jemu', 'semu', 'ramu', 'mumu']
const PRONOUN_RE = /^(\P{L}*)(\p{L}*?)(-?)(mu|nya|ku)((?:-?(?:lah|kah|pun))?)(\P{L}*)$/u
const MU_KEEP_ROOTS = new Set(NORMALIZE_WORDS.map(w => w.toLowerCase()))

function pronounChunk(orig: string, mixedLine: boolean): string {
  const low = orig.toLowerCase()
  const m = PRONOUN_RE.exec(low)
  if (!m) return low
  const [, pre, root, dash, pro, tail, post] = m as unknown as string[]
  const cap = `${pre}${root}${dash}${capFirst(pro!)}${tail}${post}`
  if (dash) return root ? cap : low                                   // "-mu" alone is not a word
  if (!root) return pro === 'mu' ? cap : low                          // "Mu" alone; "ku" alone = I
  const origPro = orig.slice(pre!.length + root.length, pre!.length + root.length + pro!.length)
  if (pro !== 'mu') return origPro[0] === origPro[0]!.toUpperCase() && mixedLine ? cap : low
  if (root.length === 1) return low                                   // "emu", "amu"…
  if (MU_NOT_SUFFIX.some(w => (root + 'mu').endsWith(w))) return low
  if (MU_KEEP_ROOTS.has(root)) return low
  if (mixedLine && origPro === 'mu') return low                       // deliberate small "mu"
  return cap
}

/**
 * "Normal" case for one lyric line: everything lowercase, a capital on the first letter of the line
 * (= first letter of every line and so of every slide) and after . ! ?, plus the name dictionary.
 * `atLineStart` is false when the selection begins in the middle of a line.
 */
export function normalizeLine(line: string, atLineStart = true): string {
  const mixedLine = line !== line.toUpperCase() && line !== line.toLowerCase()
  let t = line.split(/(\s+)/).map(c => (/\s/.test(c) ? c : pronounChunk(c, mixedLine))).join('')
  if (atLineStart) t = t.replace(/^(\P{L}*)(\p{L})/u, (_, pre: string, c: string) => pre + c.toUpperCase())
  t = t.replace(/([.!?]\s+\P{L}*)(\p{L})/gu, (_, pre: string, c: string) => pre + c.toUpperCase())
  for (const re of PHRASE_RE) t = t.replace(re, m => m.split(/(\s+)/).map(capFirst).join(''))
  t = t.replace(WORD_RE, capFirst)
  return t
}

/**
 * Uppercase / lowercase / normalize the selected text of a textarea (nothing selected = the whole text).
 * Lines for which `keepLine` is true (song labels like "[Chorus]") stay as they are.
 * Goes through execCommand('insertText') so Ctrl+Z can undo it, with a plain value change as fallback.
 */
function applyCase(ta: HTMLTextAreaElement, mode: CaseMode, setValue: (v: string) => void, keepLine?: (line: string) => boolean) {
  const value = ta.value
  let start = ta.selectionStart, end = ta.selectionEnd
  if (start === end) { start = 0; end = value.length }
  if (start === end) return

  // Normalize capitalises line starts — but not when the selection begins mid-line
  const midLine = start > 0 && value[start - 1] !== '\n'
  const conv = (l: string, i: number) => (keepLine?.(l) ? l
    : mode === 'upper' ? l.toUpperCase()
    : mode === 'lower' ? l.toLowerCase()
    : normalizeLine(l, !(i === 0 && midLine)))
  const next = value.slice(start, end).split('\n').map(conv).join('\n')
  if (next === value.slice(start, end)) return

  ta.focus()
  ta.setSelectionRange(start, end)
  let done = false
  try { done = document.execCommand('insertText', false, next) } catch { done = false }
  if (!done || ta.value === value) setValue(value.slice(0, start) + next + value.slice(end))
  requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(start, start + next.length) })
}

interface Props {
  target: RefObject<HTMLTextAreaElement | null>
  setValue: (v: string) => void
  keepLine?: (line: string) => boolean
}

/** "AA" / "aa" buttons for a lyric / slide text box */
export function CaseButtons({ target, setValue, keepLine }: Props) {
  const btn = (mode: CaseMode, label: string, title: string) => (
    <button
      type="button"
      // mousedown would move focus off the textarea; keep the selection
      onMouseDown={e => e.preventDefault()}
      onClick={() => { const ta = target.current; if (ta) applyCase(ta, mode, setValue, keepLine) }}
      title={title}
      className="text-[9px] px-1.5 py-0.5 rounded font-semibold"
      style={{ background: '#1e2535', color: '#e2e8f0', border: '1px solid #2a3347' }}
    >{label}</button>
  )
  return (
    <span className="inline-flex gap-1">
      {btn('upper', 'AA Uppercase', 'Huruf besar semua — teks yang dipilih (Ctrl+A = semua). Ctrl+Z untuk batal.')}
      {btn('lower', 'aa Lowercase', 'Huruf kecil semua — teks yang dipilih (Ctrl+A = semua). Ctrl+Z untuk batal.')}
      {btn('normal', 'Aa Normalize', `Huruf besar di awal tiap baris / slide (dan setelah . ! ?), sisanya kecil. -Mu / Mu / -Nya / -Ku untuk Tuhan. ${[...NORMALIZE_WORDS, ...NORMALIZE_PHRASES].join(', ')} selalu huruf besar. Ctrl+Z untuk batal.`)}
    </span>
  )
}
