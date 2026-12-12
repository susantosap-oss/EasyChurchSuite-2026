'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useFontList, fontStackFor, fontDisplayName, type FontEntry } from './FontPickerModal'

interface Props {
  value: string                       // current CSS font stack
  onChange: (cssFontStack: string) => void
}

/** Inline font selector: click → dropdown of fonts (each drawn in its own typeface), pick → applied at once.
 *  The list is portaled to <body> so small/overflow-hidden panels don't clip it. */
export function FontDropdown({ value, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const current = fontDisplayName(value)

  return (
    <>
      <button ref={btnRef} onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-left"
        style={{ background: '#0f1117', border: `1px solid ${open ? '#3b82f6' : '#2a3347'}`, color: '#f1f5f9' }}>
        <span className="flex-1 truncate text-sm" style={{ fontFamily: value }}>{current}</span>
        <span className="text-[10px] flex-shrink-0" style={{ color: '#64748b' }}>{open ? '▲' : '▼'}</span>
      </button>
      {open && btnRef.current && (
        <FontList anchor={btnRef.current} currentName={current}
          onPick={e => { onChange(fontStackFor(e)); setOpen(false) }}
          onClose={() => setOpen(false)} />
      )}
    </>
  )
}

function FontList({ anchor, currentName, onPick, onClose }: {
  anchor: HTMLElement; currentName: string; onPick: (e: FontEntry) => void; onClose: () => void
}) {
  const { fonts, loading } = useFontList()
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(-1)
  const boxRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxH: number }>()

  // Open below the button, or above when there's more room there
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.getBoundingClientRect()
      const below = window.innerHeight - r.bottom - 8
      const above = r.top - 8
      const width = Math.max(r.width, 260)
      const left = Math.min(r.left, window.innerWidth - width - 8)
      setPos(below >= 260 || below >= above
        ? { left, top: r.bottom + 4, width, maxH: Math.min(380, below) }
        : { left, bottom: window.innerHeight - r.top + 4, width, maxH: Math.min(380, above) })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor])

  // Click outside (but not the toggle button itself) closes
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (!boxRef.current?.contains(t) && !anchor.contains(t)) onClose()
    }
    window.addEventListener('pointerdown', down)
    return () => window.removeEventListener('pointerdown', down)
  }, [anchor, onClose])

  const filtered = fonts.filter(f => !q || f.name.toLowerCase().includes(q.toLowerCase()))

  // Start the highlight on the current font and scroll it into view
  useEffect(() => {
    if (hi === -1 && !q) {
      const i = filtered.findIndex(f => f.name === currentName)
      if (i >= 0) setHi(i)
    }
  }, [filtered, currentName, hi, q])
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${hi}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [hi])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(filtered.length - 1, h + 1)) }
    else if (e.key === 'ArrowUp')   { e.preventDefault(); setHi(h => Math.max(0, h - 1)) }
    else if (e.key === 'Enter' && filtered[hi]) { e.preventDefault(); onPick(filtered[hi]!) }
    e.stopPropagation()   // keep presenter shortcuts (arrows, T…) out of the search box
  }

  if (!pos) return null
  return createPortal(
    <div ref={boxRef} className="fixed z-[60] flex flex-col rounded-lg overflow-hidden shadow-2xl"
      style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxH,
        background: '#161b27', border: '1px solid #3b82f6' }}>
      <div className="p-1.5 flex-shrink-0 flex items-center gap-1.5" style={{ borderBottom: '1px solid #2a3347' }}>
        <input autoFocus value={q} onKeyDown={onKey}
          onChange={e => { setQ(e.target.value); setHi(0) }}
          placeholder="Cari font…"
          className="flex-1 min-w-0 px-2 py-1 rounded text-xs focus:outline-none"
          style={{ background: '#0f1117', border: '1px solid #2a3347', color: '#f1f5f9' }} />
        {loading && <span className="text-[9px] flex-shrink-0" style={{ color: '#475569' }}>memuat…</span>}
      </div>
      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto py-1">
        {filtered.map((f, i) => {
          const active = f.name === currentName
          return (
            <button key={f.name} data-i={i}
              onClick={() => onPick(f)} onMouseEnter={() => setHi(i)}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left"
              style={{ background: i === hi ? '#1e2535' : active ? '#1e3a5f' : 'transparent' }}>
              <span className="flex-1 truncate text-sm"
                style={{ fontFamily: fontStackFor(f), color: active ? '#93c5fd' : '#e2e8f0' }}>{f.name}</span>
              <span className="text-[9px] flex-shrink-0" style={{ color: '#475569' }}>{f.category}</span>
              {active && <span className="text-[10px] flex-shrink-0" style={{ color: '#3b82f6' }}>✓</span>}
            </button>
          )
        })}
        {filtered.length === 0 && (
          <div className="text-center py-4 text-xs" style={{ color: '#475569' }}>Tidak ada font yang cocok</div>
        )}
      </div>
    </div>,
    document.body,
  )
}
