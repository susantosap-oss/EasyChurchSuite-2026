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

  const unitStyle = (i: number): CSSProperties => {
    const delay = startDelay + i * anim.stagger
    const parts: string[] = []
    if (anim.enter !== 'none') {
      parts.push(`ec-in-${anim.enter} ${anim.duration}ms ${ENTER_EASING[anim.enter] ?? 'ease-out'} ${delay}ms both`)
    }
    if (anim.loop !== 'none') {
      parts.push(`ec-loop-${anim.loop} ${anim.loopSpeed}s ${LOOP_EASING[anim.loop] ?? 'ease-in-out'} ${delay + enterMs}ms infinite`)
    }
    // No willChange per-span: avoids creating N GPU compositing layers (1 per animated char/word).
    // Loop animations run inside a single parent layer instead (see base below).
    return parts.length ? { animation: parts.join(', ') } : {}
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
