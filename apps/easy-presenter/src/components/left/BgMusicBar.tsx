'use client'

import { useBgMusic, toggleBgMusic, seekBgMusic, setBgMusicVolume, setBgMusicLoop, stopBgMusic } from '@/lib/bgMusic'

const FADE_MS = 3000

const fmt = (s: number) => {
  if (!Number.isFinite(s) || s < 0) s = 0
  const m = Math.floor(s / 60), r = Math.floor(s % 60)
  return `${m}:${String(r).padStart(2, '0')}`
}

const btn = (active = false) => ({
  background: active ? '#1d4ed8' : '#1e2535', color: '#e2e8f0', border: '1px solid #2a3347',
})

/** Background music player under the Pustaka — shown while a song is loaded, whatever tab is open */
export function BgMusicBar() {
  const m = useBgMusic()
  if (!m.file) return null

  return (
    <div className="flex-shrink-0 px-2 py-1.5 space-y-1" style={{ borderTop: '1px solid #2a3347', background: '#121826' }}>
      <div className="flex items-center gap-1.5">
        <span className="text-xs" style={{ color: m.playing ? '#4ade80' : '#64748b' }}>♪</span>
        <span className="flex-1 min-w-0 truncate text-[11px] font-medium" style={{ color: '#e2e8f0' }} title={m.name}>{m.name}</span>
        <span className="text-[10px] font-mono flex-shrink-0" style={{ color: '#94a3b8' }}>{fmt(m.currentTime)} / {fmt(m.duration)}</span>
      </div>
      <input type="range" min={0} max={m.duration || 0} step={0.5} value={Math.min(m.currentTime, m.duration || 0)}
        onChange={e => seekBgMusic(Number(e.target.value))} disabled={!m.duration} className="w-full h-1" />
      <div className="flex items-center gap-1">
        <button onClick={toggleBgMusic} disabled={m.fading} title={m.playing ? 'Jeda' : 'Putar'}
          className="text-[11px] w-7 py-0.5 rounded" style={btn()}>{m.playing ? '⏸' : '▶'}</button>
        <button onClick={() => stopBgMusic(FADE_MS)} disabled={!m.playing || m.fading} title="Kecilkan perlahan lalu berhenti (3 detik)"
          className="text-[10px] px-1.5 py-0.5 rounded" style={{ ...btn(m.fading), opacity: !m.playing ? 0.5 : 1 }}>{m.fading ? 'Fade…' : 'Fade'}</button>
        <button onClick={() => stopBgMusic()} title="Berhenti sekarang"
          className="text-[11px] w-7 py-0.5 rounded" style={btn()}>■</button>
        <button onClick={() => setBgMusicLoop(!m.loop)} title={m.loop ? 'Ulang: aktif' : 'Ulang: mati'}
          className="text-[11px] w-7 py-0.5 rounded" style={btn(m.loop)}>🔁</button>
        <span className="text-[10px] ml-1" style={{ color: '#64748b' }}>🔊</span>
        <input type="range" min={0} max={1} step={0.05} value={m.volume}
          onChange={e => setBgMusicVolume(Number(e.target.value))} title={`Volume ${Math.round(m.volume * 100)}%`}
          className="flex-1 min-w-0 h-1" />
      </div>
    </div>
  )
}
