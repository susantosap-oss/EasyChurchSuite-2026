'use client'

import { useState, type CSSProperties, type ReactNode } from 'react'
import type { TextAnimation } from '../types'
import { useLowSpec } from '@/lib/perfMode'

const ENTER_EASING: Record<string, string> = {
  bounce: 'cubic-bezier(0.34, 1.2, 0.64, 1)',
  pop:    'cubic-bezier(0.34, 1.56, 0.64, 1)',
  type:   'steps(1, end)',
}
const LOOP_EASING: Record<string, string> = {
  neon: 'linear',
}
/** These play their units in scattered order, not left to right */
const SCATTERED = new Set(['shatter', 'dissolve'])

/** 0..1, fixed per index (no Math.random: every screen must show the same thing) */
const hash = (n: number) => { const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x) }

/** A step that visits every index 0..n-1 once in a jumbled order */
function scatterStep(n: number): number {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
  for (const p of [7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47]) if (p < n && gcd(p, n) === 1) return p
  return 1
}

function unitCount(text: string, unit: TextAnimation['unit']): number {
  if (unit === 'slide') return 1
  const lines = text.split('\n')
  if (unit === 'line') return lines.length
  const words = lines.flatMap(l => l.split(/\s+/).filter(Boolean))
  return unit === 'word' ? words.length : words.reduce((n, w) => n + Array.from(w).length, 0)
}

interface Props {
  text: string
  anim: TextAnimation
  /** Base paragraph style from SlideCanvas */
  style: CSSProperties
  /** Wait this long before the entrance (the previous slide's exit) — read once at mount */
  delayMs?: number
}

/**
 * Renders slide text split into animation units (slide / line / word / char).
 * Each unit gets the entrance animation followed by the loop effect, offset by
 * `stagger` per unit. Remount (via key) to replay the entrance.
 */
export function AnimatedText({ text, anim: animIn, style, delayMs = 0 }: Props) {
  const [startDelay] = useState(delayMs)
  // Low-spec PCs: keep the entrance, drop the continuous loop (glow / neon / pulse …)
  const lowSpec = useLowSpec()
  const anim = lowSpec ? { ...animIn, loop: 'none' as const } : animIn
  const enterMs = anim.enter === 'none' ? 0 : anim.duration
  const scattered = SCATTERED.has(anim.enter) && anim.unit !== 'slide'
  const total = scattered ? unitCount(text, anim.unit) : 0
  const step  = scattered ? scatterStep(total) : 1

  const unitStyle = (i: number): CSSProperties => {
    const order = scattered && total > 1 ? (i * step) % total : i
    const delay = startDelay + order * anim.stagger
    const parts: string[] = []
    if (anim.enter !== 'none') {
      parts.push(`ec-in-${anim.enter} ${anim.duration}ms ${ENTER_EASING[anim.enter] ?? 'ease-out'} ${delay}ms both`)
    }
    if (anim.loop !== 'none') {
      parts.push(`ec-loop-${anim.loop} ${anim.loopSpeed}s ${LOOP_EASING[anim.loop] ?? 'ease-in-out'} ${delay + enterMs}ms infinite`)
    }
    // No willChange per-span: avoids creating N GPU compositing layers (1 per animated char/word).
    // Loop animations run inside a single parent layer instead (see base below).
    if (!parts.length) return {}
    if (anim.enter === 'shatter') {
      return {
        animation: parts.join(', '),
        ['--ec-sx' as string]: `${((hash(i) - 0.5) * 4).toFixed(2)}em`,
        ['--ec-sy' as string]: `${((hash(i + 101) - 0.5) * 3).toFixed(2)}em`,
        ['--ec-sr' as string]: `${Math.round((hash(i + 202) - 0.5) * 240)}deg`,
      }
    }
    return { animation: parts.join(', ') }
  }

  // Promote the whole text block to one GPU layer when loop animations run indefinitely.
  // For entrance-only, skip willChange so the layer is released after the animation finishes.
  const base: CSSProperties = {
    ...style,
    ['--ec-glow' as string]: anim.glowColor,
    ...(anim.loop !== 'none' ? { willChange: 'transform, opacity' } : {}),
  }

  if (anim.unit === 'slide') {
    return <p style={{ ...base, ...unitStyle(0) }}>{text}</p>
  }

  let idx = 0
  const lines = text.split('\n')

  return (
    <p style={{ ...base, whiteSpace: 'normal' }}>
      {lines.map((line, li) => {
        if (anim.unit === 'line') {
          return (
            <span key={li} style={{ display: 'block', ...unitStyle(idx++) }}>
              {line || ' '}
            </span>
          )
        }

        const tokens = line.split(/(\s+)/).filter(t => t !== '')
        const content: ReactNode[] = tokens.map((tok, ti) => {
          if (/^\s+$/.test(tok)) return ' '
          if (anim.unit === 'word') {
            return <span key={ti} style={{ display: 'inline-block', ...unitStyle(idx++) }}>{tok}</span>
          }
          // char — keep each word unbreakable so wrapping still happens at spaces
          return (
            <span key={ti} style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>
              {Array.from(tok).map((ch, ci) => (
                <span key={ci} style={{ display: 'inline-block', ...unitStyle(idx++) }}>{ch}</span>
              ))}
            </span>
          )
        })

        return <span key={li} style={{ display: 'block' }}>{content.length ? content : ' '}</span>
      })}
    </p>
  )
}

export function hasTextAnimation(anim: TextAnimation | undefined): anim is TextAnimation {
  return !!anim && (anim.enter !== 'none' || anim.loop !== 'none')
}
