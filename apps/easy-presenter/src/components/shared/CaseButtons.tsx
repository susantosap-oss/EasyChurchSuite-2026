'use client'

import type { RefObject } from 'react'

type CaseMode = 'upper' | 'lower'

/**
 * Uppercase / lowercase the selected text of a textarea (nothing selected = the whole text).
 * Lines for which `keepLine` is true (song labels like "[Chorus]") stay as they are.
 * Goes through execCommand('insertText') so Ctrl+Z can undo it, with a plain value change as fallback.
 */
function applyCase(ta: HTMLTextAreaElement, mode: CaseMode, setValue: (v: string) => void, keepLine?: (line: string) => boolean) {
  const value = ta.value
  let start = ta.selectionStart, end = ta.selectionEnd
  if (start === end) { start = 0; end = value.length }
  if (start === end) return

  const conv = (l: string) => (keepLine?.(l) ? l : mode === 'upper' ? l.toUpperCase() : l.toLowerCase())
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
    </span>
  )
}
