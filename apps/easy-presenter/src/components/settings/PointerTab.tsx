'use client'

import { useEffect, useState } from 'react'
import {
  DEFAULT_POINTER, POINTER_ACTION_LABEL, assignToken, mouseToken, pointerActionFor, pointerToken, tokenLabel,
  type PointerAction, type PointerSettings,
} from '@/lib/pointer'

const C = { border: '#2a3347', card: '#161b27', muted: '#94a3b8', dim: '#64748b' }
const ACTIONS: PointerAction[] = ['next', 'prev', 'blank']
const RECORD_SECONDS = 10

/** Settings → Pointer: which pointer / clicker buttons move the slides, with "Rekam tombol" for any brand */
export function PointerTab({ value, onChange }: { value: PointerSettings; onChange: (p: PointerSettings) => void }) {
  const [recording, setRecording] = useState<PointerAction | null>(null)
  const [left, setLeft]           = useState(RECORD_SECONDS)
  const [last, setLast]           = useState<string | null>(null)   // last button seen (test line)

  // Recording: the next key / mouse Back-Forward button is taken for the action. Capture phase + stop,
  // so the press doesn't also move the slides behind the Settings window.
  useEffect(() => {
    if (!recording) return
    const take = (token: string | null, e: Event) => {
      if (!token) return
      e.preventDefault(); e.stopImmediatePropagation()
      onChange(assignToken(value, recording, token))
      setLast(token)
      setRecording(null)
    }
    const onKey = (e: KeyboardEvent) => { if (!e.repeat) take(pointerToken(e), e) }
    const onMouse = (e: MouseEvent) => {
      const t = mouseToken(e)
      if (!t) return
      if (e.type === 'mouseup') take(t, e)
      else { e.preventDefault(); e.stopImmediatePropagation() }
    }
    const tick = setInterval(() => setLeft(s => Math.max(0, s - 1)), 1000)
    const stop = setTimeout(() => setRecording(null), RECORD_SECONDS * 1000)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onMouse, true)
    window.addEventListener('mouseup', onMouse, true)
    window.addEventListener('auxclick', onMouse, true)
    return () => {
      clearInterval(tick); clearTimeout(stop)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onMouse, true)
      window.removeEventListener('mouseup', onMouse, true)
      window.removeEventListener('auxclick', onMouse, true)
    }
  }, [recording, value, onChange])

  // Test line: shows what the pointer sends (when not recording). Buttons that drive the slides are held
  // back here, so testing in Settings never moves a live song behind this window.
  useEffect(() => {
    if (recording) return
    const hold = (t: string, e: Event) => {
      if (pointerActionFor(t, { ...value, enabled: true })) { e.preventDefault(); e.stopImmediatePropagation() }
    }
    const onKey = (e: KeyboardEvent) => { const t = pointerToken(e); if (t) { setLast(t); hold(t, e) } }
    const onMouse = (e: MouseEvent) => {
      const t = mouseToken(e)
      if (!t) return
      if (e.type === 'mouseup') setLast(t)
      hold(t, e)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onMouse, true)
    window.addEventListener('mouseup', onMouse, true)
    window.addEventListener('auxclick', onMouse, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onMouse, true)
      window.removeEventListener('mouseup', onMouse, true)
      window.removeEventListener('auxclick', onMouse, true)
    }
  }, [recording, value])

  const lastAction = last ? pointerActionFor(last, { ...value, enabled: true }) : null
  const remove = (a: PointerAction, t: string) => onChange({ ...value, [a]: value[a].filter(x => x !== t) })

  return (
    <div className="rounded-xl p-3 space-y-3" style={{ background: C.card, border: `1px solid ${C.border}` }}>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: '#ffffff' }}>Pointer / Clicker Presentasi</p>
        <p className="text-[10px] mt-0.5" style={{ color: C.dim }}>
          Untuk pembicara: pointer menggerakkan slide <b>PPT / PDF yang sedang Live</b> — tetap jalan walau operator
          sedang membuka lagu / item lain. Bila belum ada yang Live, pointer menggerakkan preview PPT / PDF yang sedang dibuka.
          Lagu & Alkitab tidak ikut tergerak. Pointer terbaca sebagai keyboard / mouse. Tombol standar (Page Up / Page Down, panah ↑ ↓, tombol media,
          mouse Back / Forward) sudah dikenali. Pointer lain: klik <b>Rekam</b> lalu tekan tombolnya di pointer.
          Tombol panah / huruf hanya terbaca saat jendela EasyChurch Suite aktif.
        </p>
      </div>

      <button onClick={() => onChange({ ...value, enabled: !value.enabled })}
        className="flex items-center gap-2 text-[12px]" style={{ color: '#e2e8f0' }}>
        <span className="w-8 h-4 rounded-full relative flex-shrink-0" style={{ background: value.enabled ? '#2563eb' : '#334155' }}>
          <span className="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all" style={{ left: value.enabled ? 18 : 2 }} />
        </span>
        Aktifkan pointer
      </button>

      <button onClick={() => onChange({ ...value, global: !value.global })} disabled={!value.enabled}
        className="flex items-start gap-2 text-[12px] text-left" style={{ color: value.enabled ? '#e2e8f0' : C.dim }}>
        <span className="w-8 h-4 rounded-full relative flex-shrink-0 mt-0.5"
          style={{ background: value.global && value.enabled ? '#2563eb' : '#334155' }}>
          <span className="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all" style={{ left: value.global ? 18 : 2 }} />
        </span>
        <span>
          Tetap jalan walau jendela ECS tidak aktif
          <span className="block text-[10px]" style={{ color: C.dim }}>
            Hanya selama PPT / PDF sedang Live (atau Slide Show PowerPoint berjalan), dan hanya tombol Page Up / Page Down,
            tombol media dan F1–F12 — panah, titik dan huruf tidak pernah diambil dari program lain.
          </span>
        </span>
      </button>

      {ACTIONS.map(a => (
        <div key={a} className="flex items-start gap-3 py-2" style={{ borderTop: `1px solid ${C.border}` }}>
          <span className="w-40 flex-shrink-0 text-[12px] font-semibold pt-1" style={{ color: '#f1f5f9' }}>{POINTER_ACTION_LABEL[a]}</span>
          <div className="flex-1 flex flex-wrap gap-1.5">
            {value[a].length === 0 && <span className="text-[11px] pt-1" style={{ color: C.dim }}>— belum ada —</span>}
            {value[a].map(t => (
              <span key={t} className="flex items-center gap-1 text-[11px] pl-2 pr-1 py-0.5 rounded"
                style={{ background: '#1e2535', color: '#e2e8f0', border: `1px solid ${C.border}` }}>
                {tokenLabel(t)}
                <button onClick={() => remove(a, t)} title="Hapus" className="px-1" style={{ color: C.muted }}>✕</button>
              </span>
            ))}
          </div>
          <button onClick={() => { setLeft(RECORD_SECONDS); setRecording(r => r === a ? null : a) }}
            className="flex-shrink-0 px-3 py-1 rounded text-[11px] font-semibold"
            style={{ background: recording === a ? '#b91c1c' : '#1d4ed8', color: '#ffffff' }}>
            {recording === a ? `Tekan tombol pointer… ${left}s` : '⏺ Rekam'}
          </button>
        </div>
      ))}

      <div className="flex items-center gap-3 pt-2" style={{ borderTop: `1px solid ${C.border}` }}>
        <span className="text-[11px] flex-1" style={{ color: C.muted }}>
          Tes: tekan tombol di pointer →{' '}
          {last
            ? <b style={{ color: lastAction ? '#86efac' : '#fca5a5' }}>
                {tokenLabel(last)} = {lastAction ? POINTER_ACTION_LABEL[lastAction] : 'belum dipakai (klik Rekam)'}
              </b>
            : <span style={{ color: C.dim }}>menunggu…</span>}
        </span>
        <button onClick={() => onChange({ ...DEFAULT_POINTER, enabled: value.enabled })}
          className="px-3 py-1 rounded text-[11px]" style={{ background: '#1e2535', color: '#e2e8f0', border: `1px solid ${C.border}` }}>
          Reset default
        </button>
      </div>
      <p className="text-[10px]" style={{ color: C.dim }}>
        ← → dan A / D di keyboard tetap jalan seperti biasa untuk item yang sedang dibuka. Blank = sembunyikan halaman
        (background tetap); tombol Next berikutnya menampilkannya lagi. Klik Simpan Settings setelah mengubah.
      </p>
    </div>
  )
}
