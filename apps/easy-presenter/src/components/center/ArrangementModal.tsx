'use client'

import { useMemo, useState, type DragEvent } from 'react'
import type { Slide, SongArrangement } from '../types'
import { slideLabelColor } from './SlideGrid'
import { songGroups, arrangedSlides, defaultOrder, vcvcbcOrder, newArrangementId } from '@/lib/arrangement'

interface Props {
  title: string
  slides: Slide[]
  arrangements: SongArrangement[]
  defaultId?: string
  /** Arrangement to open first (the one the service item uses) */
  initialId?: string
  /** false = song not in the database: saved only in this service (scene) */
  savesToSong: boolean
  /** use = also switch the service item to the arrangement being edited */
  onSave: (list: SongArrangement[], defaultId: string | undefined, use: string | undefined) => Promise<void>
  onClose: () => void
  /** Opened from the service (not the library): offers "Simpan & Pakai" */
  canUse?: boolean
}

type DragData = { from: 'pool'; label: string } | { from: 'row'; index: number }

const PRESETS: { name: string; order: (s: Slide[]) => string[] }[] = [
  { name: 'Default',     order: defaultOrder },
  { name: 'V-C-V-C-B-C', order: vcvcbcOrder },
]

function Chip({ label, missing, small }: { label: string; missing?: boolean; small?: boolean }) {
  const bg = missing ? '#334155' : slideLabelColor(label)
  return (
    <span className={`${small ? 'text-[10px]' : 'text-[11px]'} font-bold px-2 py-0.5 rounded whitespace-nowrap`}
      title={missing ? 'Bagian ini tidak ada lagi di lirik — dilewati' : undefined}
      style={{ background: bg, color: readable(bg), textDecoration: missing ? 'line-through' : undefined }}>
      {label}
    </span>
  )
}

function readable(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  const l = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)
  return l > 150 ? '#052e16' : '#ffffff'
}

export function ArrangementModal({ title, slides, arrangements, defaultId, initialId, savesToSong, onSave, onClose, canUse }: Props) {
  const [list, setList]       = useState<SongArrangement[]>(() => arrangements.map(a => ({ ...a, order: [...a.order] })))
  const [def, setDef]         = useState<string | undefined>(defaultId)
  const [selId, setSelId]     = useState<string | undefined>(initialId ?? arrangements[0]?.id)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [saving, setSaving]   = useState(false)
  const [error, setError]     = useState('')
  const [dropAt, setDropAt]   = useState<number | null>(null)

  const groups = useMemo(() => songGroups(slides), [slides])
  const labels = useMemo(() => new Set(groups.map(g => g.label)), [groups])
  const sel    = list.find(a => a.id === selId)
  const count  = sel ? arrangedSlides(slides, sel.order)?.slides.length ?? 0 : slides.length

  const patchSel = (order: string[]) => setList(prev => prev.map(a => (a.id === selId ? { ...a, order } : a)))

  const addNew = (name: string, order: string[]) => {
    const taken = new Set(list.map(a => a.name))
    let n = name, i = 2
    while (taken.has(n)) n = `${name} ${i++}`
    const a: SongArrangement = { id: newArrangementId(), name: n, order }
    setList(prev => [...prev, a])
    setSelId(a.id)
  }

  const duplicate = (a: SongArrangement) => addNew(`${a.name} (salin)`, [...a.order])
  const remove = (a: SongArrangement) => {
    setList(prev => prev.filter(x => x.id !== a.id))
    if (def === a.id) setDef(undefined)
    if (selId === a.id) setSelId(list.find(x => x.id !== a.id)?.id)
  }

  const applyPreset = (p: typeof PRESETS[number]) => {
    if (sel) patchSel(p.order(slides))
    else addNew(p.name, p.order(slides))
  }

  // ── Drag & drop: from the group pool into the row, or within the row ──
  const dragStart = (e: DragEvent, data: DragData) => {
    e.dataTransfer.setData('application/x-arr', JSON.stringify(data))
    e.dataTransfer.effectAllowed = 'copyMove'
  }
  const dropInto = (e: DragEvent, at: number) => {
    e.preventDefault()
    setDropAt(null)
    if (!sel) return
    let data: DragData
    try { data = JSON.parse(e.dataTransfer.getData('application/x-arr')) as DragData } catch { return }
    const order = [...sel.order]
    if (data.from === 'pool') order.splice(at, 0, data.label)
    else {
      const [moved] = order.splice(data.index, 1)
      order.splice(data.index < at ? at - 1 : at, 0, moved!)
    }
    patchSel(order)
  }

  const save = async (use: boolean) => {
    const clean = list
      .map(a => ({ ...a, name: a.name.trim() || 'Tanpa nama', order: a.order }))
      .filter(a => a.order.some(l => labels.has(l)))
    setSaving(true); setError('')
    try {
      const useId = use && sel && clean.some(a => a.id === sel.id) ? sel.id : undefined
      await onSave(clean, clean.some(a => a.id === def) ? def : undefined, use ? useId : undefined)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setSaving(false)
    }
  }

  const btn = 'text-[11px] px-2 py-1 rounded'
  const btnStyle = { background: '#1e2535', color: '#cbd5e1', border: '1px solid #2a3347' }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.75)' }}
      onClick={e => { if (e.target === e.currentTarget && !saving) onClose() }}>
      <div className="flex flex-col rounded-2xl overflow-hidden"
        style={{ width: 'min(860px, 94vw)', maxHeight: '90%', background: '#161b27', border: '1px solid #2a3347' }}>
        <div className="flex items-center justify-between px-5 py-3.5 flex-shrink-0"
          style={{ borderBottom: '1px solid #2a3347', background: '#1a2235' }}>
          <div className="min-w-0">
            <h2 className="text-sm font-bold truncate" style={{ color: '#f1f5f9' }}>Arrangement — {title}</h2>
            <p className="text-[10px] mt-0.5" style={{ color: '#94a3b8' }}>
              Urutan bagian lagu saat ibadah. Lirik lagu tidak berubah.
              {!savesToSong && ' Lagu ini tidak ada di Pustaka — arrangement hanya tersimpan di Urutan Ibadah / scene ini.'}
            </p>
          </div>
          <button onClick={onClose} disabled={saving} className="text-lg px-2" style={{ color: '#64748b' }}>✕</button>
        </div>

        <div className="flex flex-1 min-h-0">
          {/* ── Arrangements ── */}
          <div className="flex flex-col w-56 flex-shrink-0 p-3 gap-1.5 overflow-y-auto" style={{ borderRight: '1px solid #2a3347' }}>
            <div className="text-[10px] font-semibold mb-0.5" style={{ color: '#64748b' }}>ARRANGEMENT</div>
            {list.length === 0 && (
              <p className="text-[11px]" style={{ color: '#64748b' }}>Belum ada — lagu tampil sesuai urutan lirik (Default).</p>
            )}
            {list.map(a => {
              const on = a.id === selId
              return (
                <div key={a.id} onClick={() => setSelId(a.id)}
                  className="flex items-center gap-1 px-2 py-1.5 rounded cursor-pointer"
                  style={{ background: on ? '#1e3a5f' : '#0f1117', border: `1px solid ${on ? '#2563eb' : '#2a3347'}` }}>
                  {renaming === a.id ? (
                    <input autoFocus defaultValue={a.name}
                      onBlur={e => { const v = e.target.value; setList(p => p.map(x => (x.id === a.id ? { ...x, name: v } : x))); setRenaming(null) }}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur() }}
                      className="flex-1 min-w-0 text-xs px-1 rounded" style={{ background: '#0f1117', color: '#f1f5f9', border: '1px solid #2563eb' }} />
                  ) : (
                    <span className="flex-1 min-w-0 text-xs truncate" style={{ color: '#f1f5f9' }}
                      onDoubleClick={() => setRenaming(a.id)} title="Klik 2× untuk ganti nama">{a.name}</span>
                  )}
                  <button title={def === a.id ? 'Default lagu ini (klik untuk lepas)' : 'Jadikan default saat lagu ditambahkan'}
                    onClick={e => { e.stopPropagation(); setDef(def === a.id ? undefined : a.id) }}
                    className="text-xs" style={{ color: def === a.id ? '#fbbf24' : '#475569' }}>★</button>
                  <button title="Ganti nama" onClick={e => { e.stopPropagation(); setRenaming(a.id) }}
                    className="text-[11px]" style={{ color: '#64748b' }}>✎</button>
                  <button title="Duplikat" onClick={e => { e.stopPropagation(); duplicate(a) }}
                    className="text-[11px]" style={{ color: '#64748b' }}>⧉</button>
                  <button title="Hapus" onClick={e => { e.stopPropagation(); remove(a) }}
                    className="text-[11px]" style={{ color: '#f87171' }}>✕</button>
                </div>
              )
            })}
            <button onClick={() => addNew('Arrangement', [])} className={`${btn} mt-1`} style={btnStyle}>+ Arrangement baru</button>
            <div className="text-[10px] font-semibold mt-3" style={{ color: '#64748b' }}>PRESET CEPAT</div>
            {PRESETS.map(p => (
              <button key={p.name} onClick={() => applyPreset(p)} className={btn} style={btnStyle}
                title={sel ? `Isi urutan "${sel.name}" dengan ${p.name}` : `Buat arrangement ${p.name}`}>{p.name}</button>
            ))}
          </div>

          {/* ── Editor ── */}
          <div className="flex-1 min-w-0 p-4 flex flex-col gap-4 overflow-y-auto">
            <div>
              <div className="text-[10px] font-semibold mb-1.5" style={{ color: '#64748b' }}>
                BAGIAN LAGU — klik atau seret ke urutan di bawah
              </div>
              <div className="flex flex-wrap gap-1.5">
                {groups.map(g => (
                  <button key={g.label} draggable={!!sel}
                    onDragStart={e => dragStart(e, { from: 'pool', label: g.label })}
                    onClick={() => sel ? patchSel([...sel.order, g.label]) : addNew('Arrangement', [g.label])}
                    title={`${g.slides.length} slide`}>
                    <Chip label={g.label} />
                    {g.slides.length > 1 && <span className="text-[9px] ml-0.5" style={{ color: '#64748b' }}>{g.slides.length}</span>}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-[10px] font-semibold" style={{ color: '#64748b' }}>
                  URUTAN {sel ? `"${sel.name}"` : ''}
                </span>
                <span className="text-[10px]" style={{ color: '#475569' }}>· {count} slide · seret untuk pindah, ✕ untuk hapus</span>
                {sel && sel.order.length > 0 && (
                  <button onClick={() => patchSel([])} className="text-[10px] ml-auto" style={{ color: '#f87171' }}>Kosongkan</button>
                )}
              </div>
              {sel ? (
                <div className="flex flex-wrap gap-1.5 min-h-[52px] p-2 rounded-lg"
                  style={{ background: '#0f1117', border: `1px dashed ${dropAt === sel.order.length ? '#3b82f6' : '#2a3347'}` }}
                  onDragOver={e => { e.preventDefault(); if (e.target === e.currentTarget) setDropAt(sel.order.length) }}
                  onDragLeave={() => setDropAt(null)}
                  onDrop={e => dropInto(e, sel.order.length)}>
                  {sel.order.length === 0 && (
                    <span className="text-[11px] self-center" style={{ color: '#475569' }}>Klik bagian lagu di atas untuk menyusun urutan</span>
                  )}
                  {sel.order.map((label, i) => (
                    <div key={i} draggable
                      onDragStart={e => dragStart(e, { from: 'row', index: i })}
                      onDragOver={e => { e.preventDefault(); e.stopPropagation(); setDropAt(i) }}
                      onDrop={e => { e.stopPropagation(); dropInto(e, i) }}
                      className="flex items-center gap-0.5 pl-0.5 rounded cursor-grab"
                      style={{ borderLeft: `2px solid ${dropAt === i ? '#3b82f6' : 'transparent'}` }}>
                      <span className="text-[9px] font-mono mr-0.5" style={{ color: '#475569' }}>{i + 1}</span>
                      <Chip label={label} missing={!labels.has(label)} />
                      <button onClick={() => patchSel(sel.order.filter((_, j) => j !== i))}
                        className="text-[10px] px-0.5" style={{ color: '#64748b' }} title="Hapus dari urutan">✕</button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px]" style={{ color: '#64748b' }}>Buat arrangement baru atau pilih preset di kiri.</p>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 px-5 py-3 flex-shrink-0" style={{ borderTop: '1px solid #2a3347' }}>
          {error && <span className="text-[11px]" style={{ color: '#fca5a5' }}>{error}</span>}
          <span className="text-[10px]" style={{ color: '#475569' }}>★ = dipakai otomatis saat lagu ditambahkan ke Urutan Ibadah</span>
          <div className="flex-1" />
          <button onClick={onClose} disabled={saving} className="text-xs px-3 py-1.5 rounded" style={btnStyle}>Batal</button>
          <button onClick={() => save(false)} disabled={saving} className="text-xs px-3 py-1.5 rounded"
            style={{ background: canUse ? '#1e2535' : '#2563eb', color: '#fff', border: '1px solid #2a3347' }}>
            {saving ? 'Menyimpan…' : 'Simpan'}
          </button>
          {canUse && (
            <button onClick={() => save(true)} disabled={saving || !sel} className="text-xs px-3 py-1.5 rounded font-semibold"
              title="Simpan, lalu pakai arrangement yang sedang diedit untuk lagu ini di Urutan Ibadah"
              style={{ background: '#2563eb', color: '#fff', opacity: sel ? 1 : 0.5 }}>Simpan & Pakai</button>
          )}
        </div>
      </div>
    </div>
  )
}
