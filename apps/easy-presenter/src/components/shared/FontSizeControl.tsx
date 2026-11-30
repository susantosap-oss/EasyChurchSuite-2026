'use client'

import { useEffect, useState } from 'react'

const MIN = 12
const MAX = 300
const STEP = 4
const clamp = (n: number) => Math.max(MIN, Math.min(MAX, Math.round(n)))

/** Font size (px @ 1920-wide design): − / number / + plus a slider.
 *  The number box only commits on Enter / blur, so typing "96" doesn't jump through 12 first. */
export function FontSizeControl({ value, onChange }: { value: number; onChange: (px: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => { setDraft(String(value)) }, [value])

  const commit = () => {
    const n = Number(draft)
    if (Number.isFinite(n) && n > 0) { const c = clamp(n); if (c !== value) onChange(c); setDraft(String(c)) }
    else setDraft(String(value))
  }
  const btn = 'w-7 h-7 flex-shrink-0 rounded-lg text-sm font-bold flex items-center justify-center'
  const btnStyle = { background: '#1e2535', border: '1px solid #2a3347', color: '#e2e8f0' }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        <button className={btn} style={btnStyle} title="Perkecil"
          disabled={value <= MIN} onClick={() => onChange(clamp(value - STEP))}>−</button>
        <input type="number" min={MIN} max={MAX} value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); commit(); (e.target as HTMLInputElement).blur() }
            else if (e.key === 'Escape') { setDraft(String(value)); (e.target as HTMLInputElement).blur() }
            e.stopPropagation()   // keep presenter shortcuts (arrows, T…) out of the box
          }}
          className="flex-1 min-w-0 h-7 px-1 rounded-lg font-mono text-center text-xs focus:outline-none"
          style={{ background: '#0f1117', border: '1px solid #2a3347', color: '#f1f5f9' }} />
        <span className="text-[9px] flex-shrink-0" style={{ color: '#64748b' }}>px</span>
        <button className={btn} style={btnStyle} title="Perbesar"
          disabled={value >= MAX} onClick={() => onChange(clamp(value + STEP))}>+</button>
      </div>
      <input type="range" min={MIN} max={MAX} step={2} value={value}
        onChange={e => onChange(Number(e.target.value))}
        onKeyDown={e => e.stopPropagation()}
        className="w-full" />
    </div>
  )
}
