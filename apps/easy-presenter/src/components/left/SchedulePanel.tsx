'use client'

import { useEffect, useState, type DragEvent } from 'react'
import type { ServiceItem } from '../types'
import { ContextMenu, menuPosFrom, type MenuPos, type MenuItem } from '../shared/ContextMenu'

const TYPE_CONFIG = {
  song:         { icon: '♪', color: '#3b82f6', label: 'Lagu' },
  scripture:    { icon: '✝', color: '#22c55e', label: 'Alkitab' },
  announcement: { icon: '📢', color: '#f59e0b', label: 'Pengumuman' },
  media:        { icon: '🖼', color: '#a855f7', label: 'Media' },
}

/** Drag payload: the id of a service item being reordered (never accepted from other panels) */
const MIME_ITEM = 'application/x-easychurch-service-item'

interface Props {
  service: ServiceItem[]
  activeItemId: string
  liveItemId: string | null
  onSelect: (id: string) => void
  onDelete: (id: string) => void
  /** Move item `id` to index `to` */
  onMove: (id: string, to: number) => void
  onEditSong: (id: string) => void
  /** Songs: pick an arrangement (undefined = Default) / open the arrangement editor */
  onSetArrangement: (id: string, arrangementId: string | undefined) => void
  onEditArrangements: (id: string) => void
}

export function SchedulePanel({ service, activeItemId, liveItemId, onSelect, onDelete, onMove, onEditSong, onSetArrangement, onEditArrangements }: Props) {
  const [menu, setMenu] = useState<{ item: ServiceItem; pos: MenuPos } | null>(null)
  const menuItems = (item: ServiceItem, idx: number): MenuItem[] => [
    ...(item.type === 'song' && !item.songZhId ? [{ label: '📝  Edit Lagu', onSelect: () => onEditSong(item.id) }] : []),
    ...(item.type === 'song' ? [
      ...[{ id: undefined as string | undefined, name: 'Default' }, ...(item.arrangements ?? [])].map(a => {
        const on = (item.arrangementId && item.arrangements?.some(x => x.id === item.arrangementId) ? item.arrangementId : undefined) === a.id
        return { label: `${on ? '✓' : '♫'}  Urutan: ${a.name}`, onSelect: () => onSetArrangement(item.id, a.id) }
      }),
      { label: '✎  Atur arrangement…', onSelect: () => onEditArrangements(item.id) },
    ] : []),
    ...(idx > 0 ? [
      { label: '⤒  Pindah ke paling atas', onSelect: () => onMove(item.id, 0) },
      { label: '▲  Naik satu', onSelect: () => onMove(item.id, idx - 1) },
    ] : []),
    ...(idx < service.length - 1 ? [
      { label: '▼  Turun satu', onSelect: () => onMove(item.id, idx + 1) },
      { label: '⤓  Pindah ke paling bawah', onSelect: () => onMove(item.id, service.length - 1) },
    ] : []),
    { label: '✕  Hapus dari Urutan', onSelect: () => handleDelete(item.id), danger: true },
  ]

  // Deleting the item that is on air takes it off air — ask with a second click first
  const [confirmId, setConfirmId] = useState<string | null>(null)
  useEffect(() => {
    if (!confirmId) return
    const t = setTimeout(() => setConfirmId(null), 3000)
    return () => clearTimeout(t)
  }, [confirmId])

  const handleDelete = (id: string) => {
    if (id === liveItemId && confirmId !== id) { setConfirmId(id); return }
    setConfirmId(null)
    onDelete(id)
  }

  // ── Drag & drop reorder: `dropAt` is the gap the item would land in (0 = above the first row) ──
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)

  const gapFor = (e: DragEvent<HTMLDivElement>, idx: number) => {
    const r = e.currentTarget.getBoundingClientRect()
    return e.clientY < r.top + r.height / 2 ? idx : idx + 1
  }
  const endDrag = () => { setDragId(null); setDropAt(null) }
  const dropOn = (e: DragEvent<HTMLDivElement>, gap: number) => {
    const id = e.dataTransfer.getData(MIME_ITEM)
    endDrag()
    if (!id) return
    e.preventDefault()
    const from = service.findIndex(i => i.id === id)
    if (from < 0) return
    onMove(id, gap > from ? gap - 1 : gap)
  }

  const arrowBtn = (label: string, title: string, disabled: boolean, onClick: () => void) => (
    <button
      onClick={e => { e.stopPropagation(); if (!disabled) onClick() }}
      disabled={disabled}
      title={title}
      className="w-5 h-[11px] flex items-center justify-center rounded-sm text-[8px] leading-none disabled:opacity-20"
      style={{ background: '#1e2535', color: '#cbd5e1' }}
    >
      {label}
    </button>
  )

  return (
    <div
      className="flex-1 overflow-y-auto py-1.5 px-1.5 space-y-0.5"
      onDragOver={e => {
        // Below the last row → drop at the end
        if (!dragId || e.target !== e.currentTarget) return
        e.preventDefault()
        setDropAt(service.length)
      }}
      onDrop={e => { if (e.target === e.currentTarget) dropOn(e, service.length) }}
    >
      {service.map((item, idx) => {
        const cfg = TYPE_CONFIG[item.type] ?? TYPE_CONFIG.announcement
        const isActive = item.id === activeItemId
        const isLive   = item.id === liveItemId
        const lineTop    = dragId && dropAt === idx
        const lineBottom = dragId && dropAt === idx + 1 && idx === service.length - 1

        return (
          <div
            key={item.id}
            draggable
            onDragStart={e => {
              e.dataTransfer.setData(MIME_ITEM, item.id)
              e.dataTransfer.effectAllowed = 'move'
              setDragId(item.id)
            }}
            onDragEnd={endDrag}
            onDragOver={e => {
              if (!dragId) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              const gap = gapFor(e, idx)
              if (gap !== dropAt) setDropAt(gap)
            }}
            onDrop={e => dropOn(e, gapFor(e, idx))}
            className="rounded-lg transition-all group relative"
            style={{
              background: isActive ? '#1e2535' : 'transparent',
              border:     `1px solid ${isActive ? '#2a3347' : 'transparent'}`,
              boxShadow:  lineTop ? 'inset 0 2px 0 #3b82f6' : lineBottom ? 'inset 0 -2px 0 #3b82f6' : undefined,
              opacity:    dragId === item.id ? 0.4 : 1,
            }}
            onMouseEnter={e => {
              if (!isActive) e.currentTarget.style.background = '#161b27'
            }}
            onMouseLeave={e => {
              if (!isActive) e.currentTarget.style.background = 'transparent'
            }}
          >
            {/* Main clickable row */}
            <div
              className="flex items-center gap-2 cursor-pointer"
              style={{ padding: '7px 8px 7px 6px' }}
              onClick={() => onSelect(item.id)}
              onContextMenu={e => setMenu({ item, pos: menuPosFrom(e) })}
            >
              {/* Drag grip + order number */}
              <span
                className="text-[10px] flex-shrink-0 w-6 flex items-center gap-0.5 justify-end cursor-grab"
                style={{ color: '#374151' }}
                title="Seret untuk mengubah urutan"
              >
                <span className="opacity-0 group-hover:opacity-100" style={{ color: '#64748b' }}>⋮⋮</span>
                <span className="font-mono">{idx + 1}</span>
              </span>

              {/* Type indicator */}
              <div
                className="w-6 h-6 rounded-md flex items-center justify-center flex-shrink-0 text-[11px]"
                style={{ background: `${cfg.color}22`, color: cfg.color }}
              >
                {cfg.icon}
              </div>

              {/* Title + subtitle */}
              <div className="flex-1 min-w-0">
                <div
                  className="text-xs font-medium truncate leading-tight"
                  style={{ color: isActive ? '#f1f5f9' : '#94a3b8' }}
                >
                  {item.title}
                </div>
                {item.subtitle && (
                  <div className="text-[10px] truncate" style={{ color: '#475569' }}>
                    {item.subtitle}
                  </div>
                )}
              </div>

              {/* Live badge */}
              {isLive && (
                <span
                  className="text-[9px] font-bold px-1.5 py-0.5 rounded flex-shrink-0"
                  style={{ background: '#dc2626', color: 'white' }}
                >
                  LIVE
                </span>
              )}

              {/* ▲▼ — for touchpads / slow PCs where dragging is awkward */}
              {service.length > 1 && (
                <div className="flex flex-col gap-px flex-shrink-0 opacity-40 group-hover:opacity-100 transition-opacity">
                  {arrowBtn('▲', 'Naikkan', idx === 0, () => onMove(item.id, idx - 1))}
                  {arrowBtn('▼', 'Turunkan', idx === service.length - 1, () => onMove(item.id, idx + 1))}
                </div>
              )}

              {/* Delete — always visible (dim until hover); the live item needs a confirming second click */}
              <button
                onClick={e => { e.stopPropagation(); handleDelete(item.id) }}
                title={isLive ? 'Hapus dari urutan ibadah (sedang LIVE — klik 2×)' : 'Hapus dari urutan ibadah'}
                className={`flex-shrink-0 h-5 rounded flex items-center justify-center transition-opacity ${
                  confirmId === item.id ? 'px-1.5 opacity-100' : 'w-5 opacity-40 group-hover:opacity-100'}`}
                style={{ background: '#3b1515', color: '#f87171', fontSize: confirmId === item.id ? 10 : 11 }}
              >
                {confirmId === item.id ? 'Hapus?' : '×'}
              </button>
            </div>
          </div>
        )
      })}
      {menu && (
        <ContextMenu
          pos={menu.pos}
          title={menu.item.title}
          items={menuItems(menu.item, service.findIndex(i => i.id === menu.item.id))}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
}
