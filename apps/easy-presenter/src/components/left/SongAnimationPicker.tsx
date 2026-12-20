'use client'

import { useState } from 'react'
import { SlideCanvas } from '../shared/SlideCanvas'
import { DEFAULT_SONG_BG, DEFAULT_TEXT_STYLE, DEFAULT_TEXT_ANIMATION, animGroupKey } from '../types'
import type { TextAnimation } from '../types'
import { presetAnimation, TEXT_ANIM_PRESETS } from '../center/TextAnimationPanel'
import { isDefaultSongAnimation, sameAnimation, type SongAnimation } from '@/lib/songAnimation'
import { groupColor } from './AddSongModal'

type Speed = 'fast' | 'medium' | 'slow'
const SPEEDS: { id: Speed; label: string; f: number }[] = [
  { id: 'fast',   label: 'Cepat',  f: 0.6 },
  { id: 'medium', label: 'Sedang', f: 1 },
  { id: 'slow',   label: 'Lambat', f: 1.6 },
]

/** Simple entrances first, then the same presets as the Center Panel */
const OPTIONS: { name: string; anim: Partial<TextAnimation> }[] = [
  { name: 'Tidak ada', anim: { enter: 'none', loop: 'none' } },
  { name: 'Fade',      anim: { enter: 'fade',     loop: 'none', unit: 'slide', duration: 600, stagger: 0 } },
  { name: 'Slide ↑',   anim: { enter: 'slide-up', loop: 'none', unit: 'line',  duration: 600, stagger: 120 } },
  { name: 'Zoom',      anim: { enter: 'zoom-in',  loop: 'none', unit: 'slide', duration: 500, stagger: 0 } },
  { name: 'Blur',      anim: { enter: 'blur',     loop: 'none', unit: 'word',  duration: 700, stagger: 80 } },
  { name: 'Shatter',   anim: { enter: 'shatter',  loop: 'none', unit: 'char',  duration: 700, stagger: 12 } },
  { name: 'Glitch',    anim: { enter: 'glitch',   loop: 'none', unit: 'slide', duration: 700, stagger: 0 } },
  { name: 'Dissolve',  anim: { enter: 'dissolve', loop: 'none', unit: 'char',  duration: 800, stagger: 12 } },
  ...TEXT_ANIM_PRESETS,
]
const SIMPLE = 8

const NONE = DEFAULT_TEXT_ANIMATION

function scaled(p: Partial<TextAnimation>, f: number): Partial<TextAnimation> {
  if (p.enter === 'none' || f === 1) return p
  return {
    ...p,
    ...(p.duration != null ? { duration: Math.max(50, Math.round((p.duration * f) / 10) * 10) } : {}),
    ...(p.stagger != null ? { stagger: Math.round(p.stagger * f) } : {}),
  }
}

/** Which option + speed this animation is (null = hand-tuned in the Center Panel) */
function matchOf(a: TextAnimation): { name: string; speed: Speed } | null {
  if (a.enter === 'none' && a.loop === 'none') return { name: 'Tidak ada', speed: 'medium' }
  for (const o of OPTIONS.slice(1)) {
    for (const s of SPEEDS) {
      if (sameAnimation(presetAnimation(scaled(o.anim, s.f), a), a)) return { name: o.name, speed: s.id }
    }
  }
  return null
}

interface Props {
  value: SongAnimation
  onChange: (a: SongAnimation) => void
  /** Settings ⚙ → Animasi defaults (Verse / Chorus / Bridge), used while the song is on Default */
  defaultGroups: Record<string, TextAnimation>
  slides: Array<{ label: string; lyrics: string }>
  /** Slide clicked in the thumbnails */
  selected: number
}

/**
 * Edit Lagu → text animation of the song. Light on slow PCs: the thumbnails stay still,
 * only this one preview plays — once per choice, or on ▶.
 */
export function SongAnimationPicker({ value, onChange, defaultGroups, slides, selected }: Props) {
  const [target, setTarget] = useState<string | null>(null)
  const [speed, setSpeed]   = useState<Speed>('medium')
  const [replay, setReplay] = useState(0)

  const isDefault = isDefaultSongAnimation(value)
  const eff = isDefault ? { all: null, groups: defaultGroups } : { all: value.all, groups: value.groups ?? {} }

  const groups      = Array.from(new Set(slides.map(s => animGroupKey(s.label))))
  const groupTarget = target && groups.includes(target) ? target : null
  const animFor     = (g: string | null) => (g ? eff.groups[g] ?? eff.all ?? NONE : eff.all ?? NONE)
  const anim        = animFor(groupTarget)
  const inherits    = !!groupTarget && !eff.groups[groupTarget]
  const match       = matchOf(anim)
  const activeSpeed = match?.speed ?? speed

  const commit = (next: SongAnimation) => { onChange(next); setReplay(r => r + 1) }
  // "Semua bagian" = the whole song: parts with their own animation follow it again
  const setAnim = (a: TextAnimation) => {
    if (!groupTarget) { commit({ all: a, groups: {} }); return }
    commit({ all: eff.all, groups: { ...eff.groups, [groupTarget]: a } })
  }
  const choose = (o: typeof OPTIONS[number], sp: Speed = activeSpeed) =>
    setAnim(presetAnimation(scaled(o.anim, SPEEDS.find(s => s.id === sp)!.f), anim))
  const pickSpeed = (sp: Speed) => {
    setSpeed(sp)
    const o = match && OPTIONS.find(x => x.name === match.name)
    if (o && o.name !== 'Tidak ada') choose(o, sp)
  }
  const followAll = () => {
    if (!groupTarget) return
    const groupsNext = { ...eff.groups }
    delete groupsNext[groupTarget]
    commit({ all: eff.all, groups: groupsNext })
  }

  // Preview: the clicked slide, or the first slide of the group being edited
  const sel = slides[selected] ? selected : 0
  const idx = groupTarget && animGroupKey(slides[sel]?.label ?? '') !== groupTarget
    ? Math.max(0, slides.findIndex(s => animGroupKey(s.label) === groupTarget))
    : sel
  const slide = slides[idx]
  const slideAnim = slide ? animFor(animGroupKey(slide.label)) : anim
  const chip = (active: boolean) => ({
    background: active ? '#1d4ed8' : '#1e2535',
    color: '#ffffff',
    border: `1px solid ${active ? '#2563eb' : '#2a3347'}`,
  })

  return (
    <div className="flex gap-2.5 mb-2 flex-shrink-0 rounded-lg p-2"
      style={{ background: '#0f1117', border: '1px solid #2a3347' }}>
      <div className="flex-1 min-w-0 space-y-1.5">
        {/* For: whole song or one group · Default */}
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-[10px] font-semibold uppercase tracking-wider mr-1" style={{ color: '#ffffff' }}>Animasi Teks</span>
          <button onClick={() => setTarget(null)} className="text-[10px] px-2 py-0.5 rounded" style={chip(!groupTarget)}>
            Semua bagian
          </button>
          {groups.map(g => {
            const color = groupColor(g), active = groupTarget === g, own = !!eff.groups[g]
            return (
              <button key={g} onClick={() => setTarget(g)}
                title={own ? `${g} punya animasi sendiri` : `${g} ikut Semua bagian`}
                className="text-[10px] px-2 py-0.5 rounded font-semibold"
                style={{ background: active ? color : `${color}22`, color: '#ffffff', border: `1px solid ${active ? '#ffffff' : `${color}88`}` }}
              >{own ? '✨ ' : ''}{g}</button>
            )
          })}
          <div className="flex-1" />
          <button onClick={() => commit({ all: null, groups: null })} disabled={isDefault}
            title="Hapus animasi khusus lagu ini — ikut Settings ⚙ → Animasi (Verse / Chorus / Bridge)"
            className="text-[10px] px-2 py-0.5 rounded"
            style={{ background: isDefault ? '#14532d' : '#1e2535', color: isDefault ? '#86efac' : '#fbbf24', border: `1px solid ${isDefault ? '#166534' : '#2a3347'}` }}
          >{isDefault ? '✓ Default (ikut Settings)' : '↺ Default (ikut Settings)'}</button>
        </div>

        {/* Effect */}
        <div className="flex items-center gap-1 flex-wrap">
          {OPTIONS.map((o, i) => (
            <button key={o.name} onClick={() => choose(o)}
              className="text-[10px] px-2 py-0.5 rounded"
              style={match?.name === o.name ? chip(true)
                : i < SIMPLE ? chip(false) : { background: '#2e1065', color: '#ffffff', border: '1px solid #6d28d9' }}
            >{o.name}</button>
          ))}
        </div>

        {/* Speed + where the animation comes from */}
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-[10px] mr-0.5" style={{ color: '#94a3b8' }}>Kecepatan</span>
          {SPEEDS.map(s => (
            <button key={s.id} onClick={() => pickSpeed(s.id)} disabled={anim.enter === 'none' && anim.loop === 'none'}
              className="text-[10px] px-2 py-0.5 rounded" style={chip(activeSpeed === s.id && anim.enter !== 'none')}
            >{s.label}</button>
          ))}
          <span className="text-[10px] ml-1" style={{ color: '#64748b' }}>
            {!match ? 'animasi diatur khusus di Center Panel — pilih efek untuk menggantinya'
              : groupTarget && inherits ? `${groupTarget} ikut Semua bagian`
              : isDefault ? 'lagu ini ikut Settings ⚙ → Animasi' : ''}
          </span>
          {groupTarget && !inherits && !isDefault && (
            <button onClick={followAll} className="text-[10px] px-2 py-0.5 rounded"
              style={{ background: '#1e2535', border: '1px solid #2a3347', color: '#fbbf24' }}
            >↺ Ikut Semua bagian</button>
          )}
        </div>
      </div>

      {/* One preview, played once — click to replay */}
      <div className="flex flex-col items-center gap-0.5 flex-shrink-0" style={{ width: 200 }}>
        <button onClick={() => setReplay(r => r + 1)} title="Putar ulang"
          className="relative w-full rounded-md overflow-hidden" style={{ aspectRatio: '16 / 9', border: '1px solid #2a3347' }}>
          {slide ? (
            <div key={`${replay}|${idx}|${groupTarget}`} className="absolute inset-0">
              <SlideCanvas text={slide.lyrics} background={DEFAULT_SONG_BG}
                textStyle={{ ...DEFAULT_TEXT_STYLE, animation: slideAnim }} containerWidth={200} animate />
            </div>
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-[10px]" style={{ color: '#64748b' }}>preview</span>
          )}
        </button>
        <span className="text-[9px]" style={{ color: '#94a3b8' }}>
          {slide ? `▶ klik untuk ulang · slide ${idx + 1}` : 'ketik lirik dulu'}
        </span>
      </div>
    </div>
  )
}
