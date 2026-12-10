'use client'

import { useRef, useState, type ReactNode } from 'react'
import { ANCHORS, PROP_KIND_LABEL, type PropAnchor, type PropDef } from '@/lib/props'
import { SlideCanvas } from '../shared/SlideCanvas'
import { PropsLayer } from '../shared/PropsLayer'
import { FontDropdown } from '../shared/FontDropdown'
import { DEFAULT_SONG_BG, DEFAULT_TEXT_STYLE } from '../types'
import { uploadPropImage } from './useProps'

const PREVIEW_W = 520

const ANCHOR_TITLE: Record<PropAnchor, string> = {
  tl: 'Kiri atas', tc: 'Tengah atas', tr: 'Kanan atas',
  ml: 'Kiri tengah', mc: 'Tengah', mr: 'Kanan tengah',
  bl: 'Kiri bawah', bc: 'Tengah bawah', br: 'Kanan bawah',
}

interface Props {
  initial: PropDef | Omit<PropDef, 'id'>
  onSave: (p: PropDef | Omit<PropDef, 'id'>) => Promise<void>
  onClose: () => void
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] w-24 flex-shrink-0" style={{ color: '#94a3b8' }}>{label}</span>
      <div className="flex-1 min-w-0 flex items-center gap-2">{children}</div>
    </div>
  )
}

const input = 'text-xs px-2 py-1 rounded w-full'
const inputStyle = { background: '#0f1117', color: '#f1f5f9', border: '1px solid #2a3347' }

function Num({ value, onChange, min, max, step = 1, suffix }: { value: number; onChange: (n: number) => void; min: number; max: number; step?: number; suffix?: string }) {
  return (
    <>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} className="flex-1" />
      <span className="text-[11px] w-14 text-right font-mono" style={{ color: '#cbd5e1' }}>{value}{suffix}</span>
    </>
  )
}

/** Create / edit one prop, with a live preview over a sample slide */
export function PropEditModal({ initial, onSave, onClose }: Props) {
  const [p, setP] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<PropDef>) => setP(prev => ({ ...prev, ...patch }))
  const isNew = !('id' in initial)

  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy(true); setError('')
    try { set({ imageUrl: await uploadPropImage(file) }) }
    catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }

  const save = async () => {
    if (!p.name.trim()) { setError('Nama wajib diisi'); return }
    if (p.kind === 'image' && !p.imageUrl) { setError('Unggah gambar dulu'); return }
    setBusy(true); setError('')
    try { await onSave(p); onClose() }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); setBusy(false) }
  }

  const textual = p.kind !== 'image'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.75)' }}
      onClick={e => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="flex flex-col rounded-2xl overflow-hidden"
        style={{ width: 'min(980px, 96vw)', maxHeight: '92%', background: '#161b27', border: '1px solid #2a3347' }}>
        <div className="flex items-center justify-between px-5 py-3 flex-shrink-0" style={{ borderBottom: '1px solid #2a3347', background: '#1a2235' }}>
          <h2 className="text-sm font-bold" style={{ color: '#f1f5f9' }}>{isNew ? 'Props baru' : 'Edit Props'} — {PROP_KIND_LABEL[p.kind]}</h2>
          <button onClick={onClose} disabled={busy} className="text-lg px-2" style={{ color: '#64748b' }}>✕</button>
        </div>

        <div className="flex flex-1 min-h-0 overflow-y-auto">
          {/* ── Fields ── */}
          <div className="flex flex-col gap-2.5 p-4 w-[400px] flex-shrink-0">
            <Row label="Nama"><input value={p.name} onChange={e => set({ name: e.target.value })} className={input} style={inputStyle} /></Row>
            <Row label="Logo">
              <input type="checkbox" checked={p.isLogo} onChange={e => set({ isLogo: e.target.checked })} />
              <span className="text-[10px]" style={{ color: '#64748b' }}>ikut tombol ⭐ Logo (tombol L)</span>
            </Row>

            {p.kind === 'image' && (
              <Row label="Gambar">
                <input ref={fileRef} type="file" accept="image/png,image/webp,image/gif,image/jpeg,image/svg+xml" className="hidden"
                  onChange={e => { void upload(e.target.files?.[0]); e.target.value = '' }} />
                <button onClick={() => fileRef.current?.click()} disabled={busy} className="text-xs px-2.5 py-1 rounded"
                  style={{ background: '#1d4ed8', color: '#fff' }}>{p.imageUrl ? 'Ganti gambar…' : 'Unggah gambar…'}</button>
                <span className="text-[10px]" style={{ color: '#64748b' }}>PNG transparan paling bagus</span>
              </Row>
            )}

            {p.kind === 'text' && (
              <Row label="Teks"><input value={p.text ?? ''} onChange={e => set({ text: e.target.value })} className={input} style={inputStyle} /></Row>
            )}
            {p.kind === 'lowerThird' && (<>
              <Row label="Nama"><input value={p.text ?? ''} onChange={e => set({ text: e.target.value })} placeholder="mis. Pdt. Andreas" className={input} style={inputStyle} /></Row>
              <Row label="Jabatan"><input value={p.subtitle ?? ''} onChange={e => set({ subtitle: e.target.value })} placeholder="mis. Gembala Sidang" className={input} style={inputStyle} /></Row>
            </>)}

            {textual && (<>
              <Row label="Font"><div className="flex-1"><FontDropdown value={p.fontFamily ?? DEFAULT_TEXT_STYLE.fontFamily} onChange={v => set({ fontFamily: v })} /></div></Row>
              <Row label="Warna">
                <input type="color" value={p.color ?? '#ffffff'} onChange={e => set({ color: e.target.value })} />
                <label className="flex items-center gap-1 text-[11px]" style={{ color: '#94a3b8' }}>
                  <input type="checkbox" checked={!!p.bold} onChange={e => set({ bold: e.target.checked })} /> Tebal
                </label>
              </Row>
              <Row label={p.kind === 'lowerThird' ? 'Warna bar' : 'Kotak latar'}>
                <input type="checkbox" checked={!!p.boxColor} onChange={e => set({ boxColor: e.target.checked ? (p.boxColor || '#1e3a8a') : '' })} />
                {p.boxColor ? <input type="color" value={p.boxColor} onChange={e => set({ boxColor: e.target.value })} />
                  : <span className="text-[10px]" style={{ color: '#64748b' }}>tanpa kotak (teks dengan bayangan)</span>}
              </Row>
            </>)}

            <Row label="Posisi">
              <div className="grid grid-cols-3 gap-1" style={{ width: 84 }}>
                {ANCHORS.map(a => (
                  <button key={a} onClick={() => set({ anchor: a })} title={ANCHOR_TITLE[a]}
                    className="h-6 rounded" style={{ background: p.anchor === a ? '#2563eb' : '#1e2535', border: '1px solid #2a3347' }} />
                ))}
              </div>
              <span className="text-[10px]" style={{ color: '#64748b' }}>{ANCHOR_TITLE[p.anchor]}</span>
            </Row>
            <Row label="Geser X"><Num value={p.offsetX} onChange={v => set({ offsetX: v })} min={-400} max={800} suffix="px" /></Row>
            <Row label="Geser Y"><Num value={p.offsetY} onChange={v => set({ offsetY: v })} min={-300} max={500} suffix="px" /></Row>
            <Row label={p.kind === 'image' ? 'Lebar' : 'Ukuran huruf'}>
              {p.kind === 'image'
                ? <Num value={p.size} onChange={v => set({ size: v })} min={2} max={60} suffix="%" />
                : <Num value={p.size} onChange={v => set({ size: v })} min={16} max={160} suffix="px" />}
            </Row>
            <Row label="Opacity"><Num value={Math.round(p.opacity * 100)} onChange={v => set({ opacity: v / 100 })} min={10} max={100} suffix="%" /></Row>
            <Row label="Fade masuk"><Num value={p.fadeInMs} onChange={v => set({ fadeInMs: v })} min={0} max={3000} step={100} suffix="ms" /></Row>
            <Row label="Fade keluar"><Num value={p.fadeOutMs} onChange={v => set({ fadeOutMs: v })} min={0} max={3000} step={100} suffix="ms" /></Row>
          </div>

          {/* ── Preview ── */}
          <div className="flex-1 min-w-0 p-4" style={{ borderLeft: '1px solid #2a3347' }}>
            <div className="text-[10px] font-semibold mb-2" style={{ color: '#64748b' }}>PRATINJAU (ukuran 1920×1080 diperkecil)</div>
            <div className="relative overflow-hidden rounded-lg" style={{ width: PREVIEW_W, height: (PREVIEW_W * 9) / 16, border: '1px solid #2a3347' }}>
              <SlideCanvas text={'Contoh lirik\nbaris kedua'} background={DEFAULT_SONG_BG} textStyle={DEFAULT_TEXT_STYLE} containerWidth={PREVIEW_W} />
              <PropsLayer props={[{ ...p, id: '__preview__' }]} width={PREVIEW_W} />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 px-5 py-3 flex-shrink-0" style={{ borderTop: '1px solid #2a3347' }}>
          {error && <span className="text-[11px]" style={{ color: '#fca5a5' }}>{error}</span>}
          <div className="flex-1" />
          <button onClick={onClose} disabled={busy} className="text-xs px-3 py-1.5 rounded" style={inputStyle}>Batal</button>
          <button onClick={save} disabled={busy} className="text-xs px-3 py-1.5 rounded font-semibold" style={{ background: '#2563eb', color: '#fff' }}>
            {busy ? 'Menyimpan…' : 'Simpan'}
          </button>
        </div>
      </div>
    </div>
  )
}
