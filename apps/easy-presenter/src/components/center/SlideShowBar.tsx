'use client'

import { useEffect, useState } from 'react'
import type { ServiceItem } from '../types'
import type { ShowState } from '@/lib/slideshow'

interface Props {
  show: ShowState | null
  /** Title of the item the running show belongs to */
  showTitle: string
  /** Item open in the Center Panel */
  item: ServiceItem
  busy: boolean
  error: string
  /** Desktop app (Electron) — the show needs PowerPoint on this PC */
  canRun: boolean
  onStart: () => void
  onCmd: (cmd: string) => void
  onOpenShowItem: () => void
  onDismissError: () => void
}

const btn = (bg: string, fg = '#ffffff') => ({ background: bg, color: fg, border: '1px solid #2a3347' })

/**
 * Slide Show PowerPoint: plays the speaker's PPTX in PowerPoint (animations per click) full screen on
 * Display 1. ECS keeps the pointer, follows every click on Display 2 / Stage / phones with the PDF page.
 */
export function SlideShowBar({ show, showTitle, item, busy, error, canRun, onStart, onCmd, onOpenShowItem, onDismissError }: Props) {
  // Was the PPTX kept? (converted before this feature existed, or uploaded as a PDF → no)
  const [available, setAvailable] = useState<boolean | null>(null)
  const file = item.sourceFile
  useEffect(() => {
    if (!file) { setAvailable(null); return }
    let alive = true
    setAvailable(null)
    fetch(`/api/media/slideshow/?file=${encodeURIComponent(file)}`)
      .then(r => r.json() as Promise<{ available: boolean }>)
      .then(d => { if (alive) setAvailable(d.available) })
      .catch(() => { if (alive) setAvailable(false) })
    return () => { alive = false }
  }, [file])

  const errorLine = error && (
    <span className="text-[11px] truncate" style={{ color: '#fca5a5' }} title={error}>
      ⚠ {error} <button onClick={onDismissError} className="underline ml-1" style={{ color: '#94a3b8' }}>tutup</button>
    </span>
  )

  if (show) {
    const isOpen = item.id === show.itemId
    return (
      <div className="flex items-center gap-2 px-4 py-1.5 flex-shrink-0 flex-wrap"
        style={{ background: '#3b0d0d', borderBottom: '1px solid #7f1d1d' }}>
        <span className="text-[11px] font-bold px-2 py-0.5 rounded" style={{ background: '#dc2626', color: '#fff' }}>● SLIDE SHOW</span>
        <span className="text-[12px] font-semibold truncate max-w-[220px]" style={{ color: '#fecaca' }} title={showTitle}>{showTitle}</span>
        <span className="text-[12px] tabular-nums" style={{ color: '#ffffff' }}>
          Slide {show.slide} / {show.total}
          {show.clicks > 0 && <span style={{ color: '#fcd34d' }}> · animasi {show.click} / {show.clicks}</span>}
        </span>
        <div className="flex items-center gap-1 ml-auto">
          {!isOpen && (
            <button onClick={onOpenShowItem} className="px-2.5 py-1 rounded text-[11px]" style={btn('#1e2535')}>Buka item</button>
          )}
          <button onClick={() => onCmd('prev')} className="px-3 py-1 rounded text-[12px] font-semibold" style={btn('#1e2535')}>◀ Prev</button>
          <button onClick={() => onCmd('next')} className="px-3 py-1 rounded text-[12px] font-semibold" style={btn('#1d4ed8')}>Next ▶</button>
          <button onClick={() => onCmd('black')} className="px-3 py-1 rounded text-[12px] font-semibold"
            style={btn(show.black ? '#f59e0b' : '#1e2535', show.black ? '#000' : '#fff')}>
            {show.black ? 'Blank ON' : 'Blank'}
          </button>
          <button onClick={() => onCmd('stop')} className="px-3 py-1 rounded text-[12px] font-semibold" style={btn('#7f1d1d')}>■ Stop</button>
        </div>
        {errorLine && <div className="w-full">{errorLine}</div>}
      </div>
    )
  }

  return (
    <div className="flex items-center gap-2 px-4 py-1.5 flex-shrink-0"
      style={{ background: '#161b27', borderBottom: '1px solid #2a3347' }}>
      <button onClick={onStart} disabled={!canRun || busy || available !== true}
        className="px-3 py-1 rounded text-[12px] font-semibold flex-shrink-0"
        style={{ ...btn(available && canRun ? '#b45309' : '#1e2535'), opacity: !canRun || busy || available !== true ? 0.6 : 1 }}
        title="PowerPoint memutar presentasi asli (animasi per klik) layar penuh di Display 1">
        {busy ? 'Membuka PowerPoint…' : '▶ Slide Show PowerPoint'}
      </button>
      {errorLine || (
        <span className="text-[11px] truncate" style={{ color: '#64748b' }}>
          {!canRun ? 'Hanya di aplikasi desktop dengan PowerPoint.'
            : available === false ? 'File PPTX aslinya tidak tersimpan (diupload sebelum fitur ini ada) — upload ulang PPTX-nya.'
            : 'Untuk presentasi dengan animasi per poin. Pointer, Next / Prev dan Display 2 ikut.'}
        </span>
      )}
    </div>
  )
}
