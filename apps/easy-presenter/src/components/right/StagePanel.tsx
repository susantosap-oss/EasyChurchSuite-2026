'use client'

import { useEffect, useState } from 'react'
import {
  readTimer, formatTimer, STAGE_MESSAGE_PRESETS,
  type StageMessage, type StageTimer, type TimerAction, type TimerMode,
} from '@/lib/stage'

interface Props {
  timer: StageTimer | null
  message: StageMessage | null
  onTimer: (a: TimerAction) => void
  onMessage: (text: string, flash: boolean) => void
  onClearMessage: () => void
  /** Where the Stage is shown right now (Display 3 / Display 2 / browsers) — empty = nowhere */
  shownOn: string[]
}

const MODES: { id: TimerMode; label: string }[] = [
  { id: 'duration', label: 'Durasi' },
  { id: 'until', label: 'Sampai jam' },
  { id: 'stopwatch', label: 'Stopwatch' },
]

const TIMER_COLOR = { normal: '#4ade80', warn: '#facc15', over: '#ef4444' } as const

const btn = (bg = '#1e2535', fg = '#e2e8f0') => ({ background: bg, color: fg, border: '1px solid #2a3347' })
const inputStyle = { background: '#0f1117', color: '#f1f5f9', border: '1px solid #2a3347' }

/** Stage tab: message to the pulpit screen and the timer */
export function StagePanel({ timer, message, onTimer, onMessage, onClearMessage, shownOn }: Props) {
  const [text, setText] = useState('')
  const [flash, setFlash] = useState(true)
  const [now, setNow] = useState(() => Date.now())
  const ticking = !!timer && (timer.running || timer.mode === 'until')
  useEffect(() => {
    if (!ticking) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [ticking])

  const t = timer
  const reading = t ? readTimer(t, ticking ? now : Date.now()) : null
  const mode = t?.mode ?? 'duration'
  const send = (s: string) => { const v = s.trim(); if (v) onMessage(v, flash) }

  return (
    <div className="flex-1 overflow-y-auto p-2.5 space-y-3 text-xs">
      <div className="text-[10px] px-2 py-1.5 rounded" style={{ background: shownOn.length ? '#052e16' : '#1e2535', color: shownOn.length ? '#86efac' : '#94a3b8' }}>
        {shownOn.length
          ? `Stage tampil di: ${shownOn.join(' · ')}`
          : 'Stage belum tampil di mana pun — nyalakan Display 3 (Stage) atau Display 2 mode Stage di ⚙ Pengaturan → Output, atau buka link Stage dari 📱 Remote di TV / tablet.'}
      </div>

      {/* ── Pesan ke panggung ── */}
      <section className="space-y-1.5">
        <div className="text-[10px] font-semibold tracking-wider" style={{ color: '#94a3b8' }}>PESAN KE PANGGUNG <span style={{ color: '#64748b', fontWeight: 400 }}>(hanya di Stage)</span></div>
        {message && (
          <div className="flex items-center gap-2 px-2 py-1.5 rounded" style={{ background: '#3b2a0b', border: '1px solid #a16207' }}>
            <span className="flex-1 min-w-0 truncate font-semibold" style={{ color: '#fde047' }}>{message.flash ? '⚡ ' : ''}{message.text}</span>
            <button onClick={onClearMessage} className="px-2 py-0.5 rounded font-semibold" style={btn('#7f1d1d', '#fecaca')}>Hapus</button>
          </div>
        )}
        <div className="flex gap-1">
          <input value={text} onChange={e => setText(e.target.value)} placeholder="Tulis pesan…" maxLength={120}
            onKeyDown={e => { if (e.key === 'Enter') { send(text); setText('') } }}
            className="flex-1 min-w-0 px-2 py-1 rounded focus:outline-none" style={inputStyle} />
          <button onClick={() => { send(text); setText('') }} disabled={!text.trim()} className="px-2.5 py-1 rounded font-semibold"
            style={{ ...btn('#1d4ed8', '#fff'), opacity: text.trim() ? 1 : 0.5 }}>Kirim</button>
        </div>
        <div className="grid grid-cols-2 gap-1">
          {STAGE_MESSAGE_PRESETS.map(p => (
            <button key={p} onClick={() => send(p)} className="px-2 py-1 rounded text-[11px]"
              style={message?.text === p ? btn('#a16207', '#fef3c7') : btn()}>{p}</button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-[11px]" style={{ color: '#94a3b8' }}>
          <input type="checkbox" checked={flash} onChange={e => setFlash(e.target.checked)} /> Berkedip
        </label>
      </section>

      {/* ── Timer ── */}
      <section className="space-y-1.5">
        <div className="flex items-center">
          <span className="text-[10px] font-semibold tracking-wider flex-1" style={{ color: '#94a3b8' }}>TIMER</span>
          {t && <button onClick={() => onTimer({ action: 'off' })} className="text-[10px] px-1.5 rounded" style={{ color: '#fca5a5' }} title="Sembunyikan timer">✕ Matikan</button>}
        </div>

        <div className="text-center py-1.5 rounded font-mono font-bold text-2xl"
          style={{ background: '#0f1117', border: '1px solid #2a3347', color: reading ? TIMER_COLOR[reading.state] : '#475569', opacity: t && mode !== 'until' && !t.running ? 0.6 : 1 }}>
          {reading ? formatTimer(reading.ms) : '--:--'}
        </div>

        <div className="grid grid-cols-3 gap-1">
          {MODES.map(m => (
            <button key={m.id} onClick={() => onTimer({ action: 'set', mode: m.id })} className="px-1 py-1 rounded text-[11px]"
              style={t && mode === m.id ? btn('#2563eb', '#fff') : btn()}>{m.label}</button>
          ))}
        </div>

        <input value={t?.label ?? ''} onChange={e => onTimer({ action: 'set', label: e.target.value })}
          placeholder={mode === 'until' ? 'Label, mis. Ibadah mulai' : mode === 'duration' ? 'Label, mis. Khotbah' : 'Label (opsional)'}
          className="w-full px-2 py-1 rounded focus:outline-none" style={inputStyle} />

        {mode === 'until' && (
          <div className="flex items-center gap-2">
            <span style={{ color: '#94a3b8' }}>Jam</span>
            <input type="time" value={t?.until ?? '09:00'} onChange={e => e.target.value && onTimer({ action: 'set', mode: 'until', until: e.target.value })}
              className="px-2 py-1 rounded focus:outline-none" style={inputStyle} />
            <span className="text-[10px]" style={{ color: '#64748b' }}>berjalan otomatis</span>
          </div>
        )}
        {mode === 'duration' && (
          <div className="flex items-center gap-1">
            {[5, 10, 30].map(n => (
              <button key={n} onClick={() => onTimer({ action: 'set', mode: 'duration', minutes: n })} className="px-2 py-1 rounded"
                style={t?.durationMs === n * 60_000 ? btn('#1e3a5f', '#93c5fd') : btn()}>{n} mnt</button>
            ))}
            <input type="number" min={1} max={600} placeholder="mnt" title="Menit"
              defaultValue={t ? Math.round(t.durationMs / 60_000) : 30}
              key={t?.durationMs}
              onBlur={e => { const v = Number(e.target.value); if (v > 0) onTimer({ action: 'set', mode: 'duration', minutes: v }) }}
              onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
              className="w-14 px-1.5 py-1 rounded text-right focus:outline-none" style={inputStyle} />
          </div>
        )}

        {mode !== 'until' && (
          <div className="grid grid-cols-2 gap-1">
            <button onClick={() => onTimer({ action: t?.running ? 'pause' : 'start' })} className="py-1.5 rounded font-semibold"
              style={t?.running ? btn('#a16207', '#fef3c7') : btn('#15803d', '#fff')}>{t?.running ? '⏸ Jeda' : '▶ Mulai'}</button>
            <button onClick={() => onTimer({ action: 'reset' })} disabled={!t} className="py-1.5 rounded" style={{ ...btn(), opacity: t ? 1 : 0.5 }}>↺ Reset</button>
          </div>
        )}

        <label className="flex items-center gap-1.5 text-[11px]" style={{ color: '#94a3b8' }}>
          <input type="checkbox" checked={!!t?.showOnOutput} disabled={!t}
            onChange={e => onTimer({ action: 'set', showOnOutput: e.target.checked })} />
          Tampilkan juga di layar jemaat (Display 1 / 2)
        </label>
        <p className="text-[10px]" style={{ color: '#64748b' }}>
          Countdown kuning saat sisa &lt; 2 menit, merah dan minus saat waktu lewat.
        </p>
      </section>
    </div>
  )
}
