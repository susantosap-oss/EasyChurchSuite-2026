'use client'

import { useState } from 'react'
import { defaultProp, propLines, PROP_KINDS, PROP_KIND_ICON, PROP_KIND_LABEL, type PropDef, type PropKind } from '@/lib/props'
import { ContextMenu, menuPosFrom, type MenuPos } from '../shared/ContextMenu'
import { PropEditModal } from './PropEditModal'
import type { PropsApi } from './useProps'

interface Props {
  api: PropsApi
  activeIds: string[]
  onToggle: (id: string) => void
  logoOn: boolean
  hasLogo: boolean
  onLogo: () => void
  onClearProps: () => void
  /** No output shows props (Settings → Output) */
  hiddenEverywhere: boolean
  /** Outputs where lyrics run in subtitle mode at the bottom while a bottom prop (lower third) is on */
  subtitleClash: string[]
  /** Key colour of a chroma output that shows props (null = none) — for the editor's preview / warnings */
  chromaKey: string | null
}

/** Props tab: library of props, each with its own ON/OFF; ⭐ Logo and Clear Props on top */
export function PropsPanel({ api, activeIds, onToggle, logoOn, hasLogo, onLogo, onClearProps, hiddenEverywhere, subtitleClash, chromaKey }: Props) {
  const [editing, setEditing] = useState<PropDef | Omit<PropDef, 'id'> | null>(null)
  const [menu, setMenu] = useState<{ prop: PropDef; idx: number; pos: MenuPos } | null>(null)
  const [error, setError] = useState('')
  const run = (f: () => Promise<unknown>) => { setError(''); f().catch(err => setError(err instanceof Error ? err.message : String(err))) }

  const add = (kind: PropKind) => setEditing(defaultProp(kind))
  const anyOn = activeIds.length > 0

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="flex items-center gap-1.5 px-3 py-2 flex-shrink-0" style={{ borderBottom: '1px solid #2a3347' }}>
        <button onClick={onLogo} disabled={!hasLogo}
          title={hasLogo ? 'Logo on/off (tombol L)' : 'Belum ada props yang ditandai Logo'}
          className="text-xs px-2.5 py-1 rounded font-semibold"
          style={{
            background: logoOn ? '#a16207' : '#1e2535', color: !hasLogo ? '#475569' : logoOn ? '#fef3c7' : '#fbbf24',
            border: `1px solid ${logoOn ? '#ca8a04' : '#2a3347'}`,
          }}>⭐ Logo</button>
        <button onClick={onClearProps} disabled={!anyOn} title="Matikan semua props (Shift+L)"
          className="text-xs px-2.5 py-1 rounded"
          style={{ background: '#1e1215', color: anyOn ? '#f87171' : '#475569', border: '1px solid #3b1515' }}>▣ Clear Props</button>
        <div className="flex-1" />
      </div>

      {hiddenEverywhere && (
        <div className="mx-3 mt-2 text-[10px] px-2 py-1.5 rounded" style={{ background: '#3b2f0b', color: '#fcd34d' }}>
          Props tidak tampil di output mana pun (Pengaturan ⚙ → Output → Props).
        </div>
      )}
      {subtitleClash.length > 0 && (
        <div className="mx-3 mt-2 text-[10px] px-2 py-1.5 rounded" style={{ background: '#3b2f0b', color: '#fcd34d' }}>
          {subtitleClash.join(' & ')}: lirik model subtitle juga di bawah — props di bawah bisa menumpuk dengan lirik.
          Pindahkan props ke atas, atau matikan props di Display itu (Pengaturan ⚙ → Output → Props).
        </div>
      )}
      {(error || api.error) && <div className="mx-3 mt-2 text-[10px]" style={{ color: '#fca5a5' }}>{error || api.error}</div>}

      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-1">
        {api.props.length === 0 && (
          <p className="text-[11px] text-center py-4 px-3" style={{ color: '#64748b' }}>
            Belum ada props. Tambah logo, teks (mis. &quot;LIVE&quot;) atau lower third nama + jabatan.
          </p>
        )}
        {api.props.map((p, idx) => {
          const on = activeIds.includes(p.id)
          return (
            <div key={p.id} onContextMenu={e => setMenu({ prop: p, idx, pos: menuPosFrom(e) })}
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg"
              style={{ background: on ? '#052e16' : '#161b27', border: `1px solid ${on ? '#16a34a' : '#2a3347'}` }}>
              <span className="w-5 text-center text-xs flex-shrink-0" style={{ color: '#94a3b8' }} title={PROP_KIND_LABEL[p.kind]}>{PROP_KIND_ICON[p.kind]}</span>
              <div className="flex-1 min-w-0">
                <div className="text-xs truncate" style={{ color: '#f1f5f9' }}>{p.isLogo && '⭐ '}{p.name}</div>
                <div className="text-[9px] truncate" style={{ color: '#64748b' }}>
                  {p.kind === 'image' ? PROP_KIND_LABEL.image : p.kind === 'lowerThird' ? `${p.text ?? ''} · ${p.subtitle ?? ''}` : p.kind === 'lowerThird2' ? propLines(p).map(l => l.text.trim()).filter(Boolean).join(' · ') : p.text}
                </div>
              </div>
              <button onClick={() => setEditing(p)} className="text-[11px] px-1" style={{ color: '#64748b' }} title="Edit">✎</button>
              <button onClick={() => onToggle(p.id)} title={on ? 'Matikan' : 'Tampilkan'}
                className="text-[10px] font-bold px-2 py-1 rounded flex-shrink-0 w-11"
                style={{ background: on ? '#16a34a' : '#1e2535', color: on ? '#fff' : '#94a3b8', border: '1px solid #2a3347' }}>
                {on ? 'ON' : 'OFF'}
              </button>
            </div>
          )
        })}
      </div>

      <div className="grid grid-cols-2 gap-1 px-2 py-2 flex-shrink-0" style={{ borderTop: '1px solid #2a3347' }}>
        {PROP_KINDS.map(k => (
          <button key={k} onClick={() => add(k)} className="flex-1 text-[10px] px-1.5 py-1 rounded"
            style={{ background: '#1e2535', color: '#cbd5e1', border: '1px solid #2a3347' }}>+ {PROP_KIND_LABEL[k]}</button>
        ))}
      </div>

      {menu && (
        <ContextMenu pos={menu.pos} title={menu.prop.name} onClose={() => setMenu(null)} items={[
          { label: '✎  Edit', onSelect: () => setEditing(menu.prop) },
          { label: '⧉  Duplikat', onSelect: () => { const { id: _id, ...rest } = menu.prop; run(() => api.create({ ...rest, name: `${rest.name} (salin)` })) } },
          ...(menu.idx > 0 ? [{ label: '▲  Naik', onSelect: () => run(() => api.move(menu.prop.id, -1)) }] : []),
          ...(menu.idx < api.props.length - 1 ? [{ label: '▼  Turun', onSelect: () => run(() => api.move(menu.prop.id, 1)) }] : []),
          { label: '✕  Hapus', danger: true, onSelect: () => run(() => api.remove(menu.prop.id)) },
        ]} />
      )}

      {editing && (
        <PropEditModal
          initial={editing}
          chromaKey={chromaKey}
          onSave={async p => { if ('id' in p) await api.update(p); else await api.create(p) }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}
