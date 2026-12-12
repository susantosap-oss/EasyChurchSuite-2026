'use client'

import { useEffect, useState } from 'react'
import { formatTimer, readTimer, type StageTimer } from '@/lib/stage'

const COLOR = { normal: '#ffffff', warn: '#facc15', over: '#ef4444' } as const

/**
 * Stage timer on the congregation's screen (only when the operator ticks "Tampilkan juga di layar
 * jemaat"): a small box in the top-right corner. Redraws once a second, only while it is shown.
 */
export function OutputTimer({ timer, width }: { timer: StageTimer; width: number }) {
  const [now, setNow] = useState(() => Date.now())
  const ticking = timer.running || timer.mode === 'until'
  useEffect(() => {
    if (!ticking) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [ticking])
  const r = readTimer(timer, ticking ? now : Date.now())
  const s = width / 1920
  return (
    <div className="absolute pointer-events-none" style={{
      top: 32 * s, right: 40 * s, zIndex: 20, padding: `${8 * s}px ${20 * s}px`, borderRadius: 12 * s,
      background: 'rgba(0,0,0,0.6)', textAlign: 'right', lineHeight: 1.05,
    }}>
      {timer.label && <div style={{ fontSize: 22 * s, fontWeight: 600, color: '#cbd5e1' }}>{timer.label}</div>}
      <div style={{ fontSize: 64 * s, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: COLOR[r.state] }}>{formatTimer(r.ms)}</div>
    </div>
  )
}
