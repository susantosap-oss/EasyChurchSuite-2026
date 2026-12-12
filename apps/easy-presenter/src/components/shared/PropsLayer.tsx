'use client'

import { useEffect, useRef, useState } from 'react'
import { anchorStyle, propLines, type PropDef } from '@/lib/props'
import { useLowSpec } from '@/lib/perfMode'

interface Shown { p: PropDef; on: boolean }

/**
 * Props over the live frame (logo, text, lower third). Fades with opacity only; a lower third also
 * rises a little (transform) unless Mode Spek Rendah is on. A prop switched off stays drawn for its
 * fade-out, then leaves. Nothing at all is rendered while no prop is on.
 */
export function PropsLayer({ props, width, bottomReserve = 0 }: {
  props: PropDef[]; width: number
  /** px kept free at the bottom (running text strip) — bottom-anchored props move up by this much */
  bottomReserve?: number
}) {
  const lowSpec = useLowSpec()
  const [shown, setShown] = useState<Shown[]>([])
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  // Output state arrives as fresh objects on every slide change — react to real changes only
  const key = JSON.stringify(props)

  const shownRef = useRef(shown)
  shownRef.current = shown

  useEffect(() => {
    const ids = new Set(props.map(p => p.id))
    // Back on before its fade-out ended: keep it
    for (const id of ids) {
      const t = timers.current.get(id)
      if (t) { clearTimeout(t); timers.current.delete(id) }
    }
    // Leaving props: drop after their fade-out
    for (const x of shownRef.current) {
      if (ids.has(x.p.id) || timers.current.has(x.p.id)) continue
      timers.current.set(x.p.id, setTimeout(() => {
        timers.current.delete(x.p.id)
        setShown(cur => cur.filter(y => y.p.id !== x.p.id || y.on))
      }, Math.max(0, x.p.fadeOutMs)))
    }
    setShown(prev => {
      const next: Shown[] = props.map(p => ({ p, on: prev.find(x => x.p.id === p.id)?.on ?? false }))
      for (const x of prev) if (!ids.has(x.p.id)) next.push({ p: x.p, on: false })
      return next
    })
    // Entering props: switch on after the first paint so the fade-in runs
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setShown(prev => prev.map(x => (ids.has(x.p.id) && !x.on ? { ...x, on: true } : x))))
    })
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => () => { timers.current.forEach(clearTimeout) }, [])

  if (!shown.length) return null
  const scale = width / 1920

  return (
    <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 15 }}>
      {shown.map(({ p, on }) => <PropView key={p.id} p={p} on={on} scale={scale} width={width} lowSpec={lowSpec} bottomReserve={bottomReserve} />)}
    </div>
  )
}

function PropView({ p, on, scale, width, lowSpec, bottomReserve }: { p: PropDef; on: boolean; scale: number; width: number; lowSpec: boolean; bottomReserve: number }) {
  const pos = anchorStyle(p, scale)
  // Never under the running text strip
  if (p.anchor[0] === 'b' && bottomReserve > 0) pos.bottom = (pos.bottom as number) + bottomReserve
  const rise = (p.kind === 'lowerThird' || p.kind === 'lowerThird2') && !lowSpec ? ` translateY(${on ? 0 : Math.round(24 * scale)}px)` : ''
  const ms = on ? p.fadeInMs : p.fadeOutMs
  const fontSize = p.size * scale
  const shadow = lowSpec ? 'none' : `0 ${2 * scale}px ${6 * scale}px rgba(0,0,0,0.6)`
  const font = { fontFamily: p.fontFamily, fontWeight: p.bold ? 700 : 400, color: p.color ?? '#ffffff' }

  return (
    <div style={{
      position: 'absolute', ...pos,
      transform: `${pos.transform as string}${rise}`,
      opacity: on ? p.opacity : 0,
      transition: `opacity ${ms}ms ease, transform ${ms}ms ease`,
      willChange: 'opacity',
      whiteSpace: 'pre',
      lineHeight: 1.15,
    }}>
      {p.kind === 'image' && p.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.imageUrl} alt="" draggable={false}
          style={{ width: (width * p.size) / 100, height: 'auto', display: 'block', objectFit: 'contain' }} />
      )}
      {p.kind === 'text' && (
        <div style={{
          ...font, fontSize, textShadow: p.boxColor ? 'none' : shadow,
          background: p.boxColor || undefined,
          padding: p.boxColor ? `${0.2 * fontSize}px ${0.5 * fontSize}px` : 0,
          borderRadius: p.boxColor ? 0.15 * fontSize : 0,
        }}>{p.text}</div>
      )}
      {p.kind === 'lowerThird' && (
        <div style={{
          background: p.boxColor || undefined,
          borderLeft: `${Math.max(2, 8 * scale)}px solid ${p.color ?? '#ffffff'}`,
          padding: `${0.3 * fontSize}px ${0.6 * fontSize}px`,
          textShadow: p.boxColor ? 'none' : shadow,
        }}>
          <div style={{ ...font, fontSize }}>{p.text}</div>
          {p.subtitle && <div style={{ ...font, fontWeight: 400, fontSize: fontSize * 0.6, opacity: 0.9, marginTop: 0.1 * fontSize }}>{p.subtitle}</div>}
        </div>
      )}
      {p.kind === 'lowerThird2' && <LowerThird2 p={p} scale={scale} shadow={shadow} />}
    </div>
  )
}

/** Lower third (2): up to 5 lines, each in its own font / size, one text colour, one bar colour */
function LowerThird2({ p, scale, shadow }: { p: PropDef; scale: number; shadow: string }) {
  const lines = propLines(p).filter(l => l.text.trim())
  if (!lines.length) return null
  const pad = lines[0]!.size * scale
  const align = p.align ?? 'left'
  // Accent stripe on the side the text is aligned to (centred: underneath)
  const accent = `${Math.max(2, 8 * scale)}px solid ${p.color ?? '#ffffff'}`
  const side = align === 'right' ? { borderRight: accent } : align === 'center' ? { borderBottom: accent } : { borderLeft: accent }
  return (
    <div style={{
      background: p.boxColor || undefined,
      ...side,
      padding: `${0.3 * pad}px ${0.6 * pad}px`,
      textShadow: p.boxColor ? 'none' : shadow,
      color: p.color ?? '#ffffff',
      textAlign: align,
    }}>
      {lines.map((l, i) => (
        <div key={i} style={{ fontFamily: l.fontFamily, fontWeight: l.bold ? 700 : 400, fontSize: l.size * scale, lineHeight: 1.15, marginTop: i ? (l.gapAbove ?? 4) * scale : 0 }}>{l.text}</div>
      ))}
    </div>
  )
}
