'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SlideCanvas } from '../shared/SlideCanvas'
import { SOLID_PRESETS, GRADIENT_PRESETS, ANIMATED_PRESETS } from '../right/FormatPanel'
import { ContextMenu, menuPosFrom, type MenuPos, type MenuItem } from '../shared/ContextMenu'
import type { BgEntry, SlideBackground } from '../types'

// Drag payload MIME types
const MIME_LIBRARY  = 'application/x-easychurch-bg'       // JSON BgEntry from library
const MIME_PLAYLIST = 'application/x-easychurch-bg-index' // index inside playlist (reorder)

const uid = () => `bg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`

const PRESET_LIBRARY: BgEntry[] = [
  ...ANIMATED_PRESETS.map(a => ({
    id: `preset_anim_${a.id}`, name: a.name, group: 'animated' as const,
    background: { type: 'animated' as const, animated: a.id },
  })),
  ...GRADIENT_PRESETS.map(g => ({
    id: `preset_grad_${g.name}`, name: g.name, group: 'gradient' as const,
    background: { type: 'gradient' as const, gradient: g.value },
  })),
  ...SOLID_PRESETS.map(c => ({
    id: `preset_solid_${c}`, name: c, group: 'solid' as const,
    background: { type: 'solid' as const, color: c },
  })),
]

interface ServerBgFile { name: string; file: string; kind: 'image' | 'video'; url: string }

function serverFileToEntry(f: ServerBgFile): BgEntry {
  return {
    id: `upload_${f.file}`, name: f.name, group: 'media',
    background: f.kind === 'video'
      ? { type: 'video', videoUrl: f.url, imageOverlayOpacity: 0.3 }
      : { type: 'image', imageUrl: f.url, imageOverlayOpacity: 0.4 },
  }
}

function isVideoFile(f: File): boolean {
  // .mkv / .avi / … are converted to MP4 by the server (needs FFmpeg)
  return f.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv|avi|wmv|mpe?g|flv|3gp|ts|mts|m2ts)$/i.test(f.name)
}

/** Background images never need more than the output resolution */
const BG_MAX_W = 1920
const BG_MAX_H = 1080

/**
 * Scale a large photo down to fit 1920×1080 before upload — a 24 MP phone photo costs ~100 MB of
 * GPU memory on the output. Done in the browser so the EXIF rotation of phone photos is applied.
 * GIFs (animation) and images that already fit are returned unchanged.
 */
async function downscaleImage(f: File): Promise<File> {
  if (!f.type.startsWith('image/') || f.type === 'image/gif' || typeof createImageBitmap !== 'function') return f
  let bmp: ImageBitmap | null = null
  try {
    bmp = await createImageBitmap(f, { imageOrientation: 'from-image' })
    const scale = Math.min(BG_MAX_W / bmp.width, BG_MAX_H / bmp.height)
    if (scale >= 1) return f
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return f
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bmp, 0, 0, w, h)
    // PNG keeps transparency; everything else becomes a high-quality JPEG
    const type = f.type === 'image/png' ? 'image/png' : 'image/jpeg'
    const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, type, 0.9))
    if (!blob || blob.size >= f.size) return f
    const name = f.name.replace(/\.[^.]+$/, '') + (type === 'image/png' ? '.png' : '.jpg')
    return new File([blob], name, { type })
  } catch {
    return f
  } finally {
    bmp?.close()
  }
}

function isBgFile(f: File): boolean {
  return f.type.startsWith('image/') || isVideoFile(f)
}

/**
 * Store a background file on the server so it survives reloads.
 * Falls back to a session-only blob URL when the server is unavailable.
 */
export async function uploadBackgroundFile(original: File): Promise<{
  url: string; kind: 'image' | 'video'; name: string; file?: string; persisted: boolean
}> {
  const kind = isVideoFile(original) ? 'video' : 'image'
  const f = kind === 'image' ? await downscaleImage(original) : original
  try {
    const body = new FormData()
    body.append('file', f)
    const res  = await fetch('/api/backgrounds/', { method: 'POST', body })
    const data = await res.json() as Partial<ServerBgFile> & { error?: string }
    if (!res.ok || data.error || !data.url) throw new Error(data.error ?? 'upload failed')
    return { url: data.url, kind: data.kind ?? kind, name: data.name ?? f.name, file: data.file, persisted: true }
  } catch {
    return { url: URL.createObjectURL(f), kind, name: f.name, persisted: false }
  }
}

// ── Library state — lives in UnifiedLayout so it survives item switches ──

export interface BgLibrary {
  library: BgEntry[]   // uploads (persisted on server) + presets
  addUploads: (files: File[]) => Promise<BgEntry[]>
  /** Delete uploaded backgrounds (by entry id) from disk and the list. Presets can't be deleted. */
  removeUploads: (ids: string[]) => Promise<void>
}

/** Only uploaded files (on disk or session-only) can be deleted; built-in presets stay */
export const isDeletableBg = (e: BgEntry) => e.group === 'media'

export function useBgLibrary(): BgLibrary {
  const [uploads, setUploads] = useState<BgEntry[]>([])

  useEffect(() => {
    fetch('/api/backgrounds/')
      .then(r => r.json() as Promise<{ files?: ServerBgFile[] }>)
      .then(d => setUploads((d.files ?? []).map(serverFileToEntry)))
      .catch(() => { /* server unavailable — presets only */ })
  }, [])

  const library = useMemo(() => [...uploads, ...PRESET_LIBRARY], [uploads])

  const addUploads = useCallback(async (files: File[]) => {
    const results = await Promise.all(files.filter(isBgFile).map(uploadBackgroundFile))
    const entries: BgEntry[] = results.map(r => r.persisted && r.file
      ? serverFileToEntry({ name: r.name, file: r.file, kind: r.kind, url: r.url })
      : {
          id: uid(), name: r.name, group: 'media',
          background: r.kind === 'video'
            ? { type: 'video', videoUrl: r.url, imageOverlayOpacity: 0.3 }
            : { type: 'image', imageUrl: r.url, imageOverlayOpacity: 0.4 },
        })
    if (entries.length) setUploads(prev => [...entries, ...prev])
    return entries
  }, [])

  const removeUploads = useCallback(async (ids: string[]) => {
    const want = new Set(ids)
    const PREFIX = 'upload_'
    const files = ids.filter(id => id.startsWith(PREFIX)).map(id => id.slice(PREFIX.length))
    let failed = new Set<string>()
    if (files.length) {
      try {
        const res  = await fetch('/api/backgrounds/', {
          method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files }),
        })
        const data = await res.json() as { deleted?: string[] }
        const ok = new Set(data.deleted ?? [])
        failed = new Set(files.filter(f => !ok.has(f)).map(f => PREFIX + f))
      } catch {
        failed = new Set(files.map(f => PREFIX + f))
      }
    }
    setUploads(prev => prev.filter(e => {
      if (!want.has(e.id) || failed.has(e.id)) return true
      const url = e.background.imageUrl ?? e.background.videoUrl
      if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
      return false
    }))
    if (failed.size) throw new Error(`${failed.size} file gagal dihapus (sedang dipakai?)`)
  }, [])

  return { library, addUploads, removeUploads }
}

// ── Pure playlist helpers ──

/** Each playlist slot gets its own id so the same background can appear twice */
export function playlistInsert(list: BgEntry[], entry: BgEntry, at = list.length): BgEntry[] {
  const n = [...list]
  n.splice(at, 0, { ...entry, id: uid() })
  return n
}

function playlistMove(list: BgEntry[], from: number, to: number): BgEntry[] {
  if (from === to || from < 0 || from >= list.length) return list
  const n = [...list]
  const [moved] = n.splice(from, 1)
  n.splice(to > from ? to - 1 : to, 0, moved!)
  return n
}

/** Next/previous entry id for Shift+←/→ */
export function playlistStep(list: BgEntry[], currentId: string | undefined, dir: 1 | -1): string | undefined {
  if (!list.length) return currentId
  const idx  = list.findIndex(e => e.id === currentId)
  const next = idx < 0 ? (dir === 1 ? 0 : list.length - 1) : idx + dir
  return next >= 0 && next < list.length ? list[next]!.id : currentId
}

// ── Thumbnail ──

const THUMB_TS = {
  fontFamily: 'Tahoma, sans-serif', fontSize: 72, fontWeight: 'normal' as const,
  textAlign: 'center' as const, verticalPosition: 'center' as const, positionOffset: 0,
  color: '#fff', shadow: false, outline: false, outlineColor: '#000', lineHeight: 1.4,
}

export function BgThumb({ bg }: { bg: SlideBackground }) {
  return (
    // isolation: the canvas's inner z-indexed layers stay inside the thumb and can't cover overlay buttons (✕)
    <div style={{ position: 'relative', width: '100%', paddingTop: '56.25%', isolation: 'isolate' }}>
      <div className="absolute inset-0">
        <SlideCanvas text="" background={bg} textStyle={THUMB_TS} containerWidth={120} thumbnail />
      </div>
    </div>
  )
}

export function PanelHeader({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-3 h-7 flex-shrink-0 overflow-hidden whitespace-nowrap"
      style={{ background: '#161b27', borderBottom: '1px solid #2a3347', borderTop: '1px solid #2a3347' }}>
      {typeof title === 'string'
        ? <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: '#ffffff' }}>{title}</span>
        : title}
      {children}
    </div>
  )
}

// ── Background Playlist (6-column grid, drop target) — per service item ──

export interface PlaylistPatch { bgPlaylist?: BgEntry[]; activeBgId?: string | undefined }

interface PlaylistProps {
  playlist: BgEntry[]
  activeBgId: string | undefined
  isLive: boolean
  onUpdate: (patch: PlaylistPatch) => void
  /** Double click on a tile: put this background on air (without text when the item is not live yet) */
  onGoLive?: (id: string) => void
  /** Replaces the usage hint in the header */
  hint?: string
  onUploadFiles: (files: File[]) => Promise<BgEntry[]>
  /** Replaces the "Background Playlist" title (e.g. with tabs) */
  title?: React.ReactNode
  /** Fill the parent instead of taking the 25 share of the center column */
  embedded?: boolean
  /** Store the active playlist background as the default for new items of this kind (Settings) */
  onSaveDefault?: (bg: SlideBackground) => Promise<void>
  /** What the default applies to, e.g. "Alkitab" */
  defaultLabel?: string
}

export function BackgroundPlaylistPanel({
  playlist, activeBgId, isLive, onUpdate, onGoLive, hint, onUploadFiles, title, embedded = false, onSaveDefault, defaultLabel,
}: PlaylistProps) {
  const [dropAt, setDropAt] = useState<number | null>(null)
  const [saved, setSaved]   = useState<'ok' | 'err' | null>(null)
  const activeEntry = playlist.find(e => e.id === activeBgId)

  const saveDefault = async () => {
    if (!activeEntry || !onSaveDefault) return
    try { await onSaveDefault(activeEntry.background); setSaved('ok') } catch { setSaved('err') }
    setTimeout(() => setSaved(null), 2000)
  }

  const handleDrop = async (e: React.DragEvent, at: number) => {
    e.preventDefault()
    e.stopPropagation()
    setDropAt(null)

    const fromIdx = e.dataTransfer.getData(MIME_PLAYLIST)
    if (fromIdx !== '') { onUpdate({ bgPlaylist: playlistMove(playlist, Number(fromIdx), at) }); return }

    const json = e.dataTransfer.getData(MIME_LIBRARY)
    if (json) { onUpdate({ bgPlaylist: playlistInsert(playlist, JSON.parse(json) as BgEntry, at) }); return }

    // Files dropped straight from the OS → upload to library, then add to playlist
    if (e.dataTransfer.files.length) {
      const entries = await onUploadFiles(Array.from(e.dataTransfer.files))
      let next = playlist
      entries.forEach((entry, i) => { next = playlistInsert(next, entry, at + i) })
      onUpdate({ bgPlaylist: next })
    }
  }

  const allowDrop = (e: React.DragEvent, at: number) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = e.dataTransfer.types.includes(MIME_PLAYLIST) ? 'move' : 'copy'
    if (dropAt !== at) setDropAt(at)
  }

  const remove = (id: string) => onUpdate({
    bgPlaylist: playlist.filter(e => e.id !== id),
    ...(id === activeBgId ? { activeBgId: undefined } : {}),
  })

  return (
    <div className="flex flex-col min-h-0 overflow-hidden" style={{ flex: embedded ? '1 1 0' : '25 1 0', minHeight: embedded ? 0 : 140 }}>
      <PanelHeader title={title ?? 'Background Playlist'}>
        <span className="text-[9px] truncate min-w-0" style={{ color: '#94a3b8' }}>
          {hint ?? `Klik = ganti background${onGoLive ? ' · 2× = Live background (tanpa teks)' : ''} · Shift+←/→ atau Shift+A/D`}
        </span>
        <div className="flex-1" />
        {activeBgId && (
          <span className="text-[9px] px-1.5 py-0.5 rounded font-bold"
            style={{ background: isLive ? '#7f1d1d' : '#1e3a5f', color: isLive ? '#fca5a5' : '#93c5fd' }}>
            {isLive ? '● BG LIVE' : 'BG siap'}
          </span>
        )}
        <button
          onClick={() => onUpdate({ activeBgId: undefined })}
          disabled={!activeBgId}
          title="Kembali ke background bawaan item"
          className="text-[9px] px-2 py-0.5 rounded"
          style={{
            background: '#1e2535', border: '1px solid #2a3347',
            color: activeBgId ? '#94a3b8' : '#2d3748',
          }}
        >↺ Default</button>
        {onSaveDefault && (
          <button
            onClick={saveDefault}
            disabled={!activeEntry}
            title={activeEntry
              ? `Jadikan "${activeEntry.name}" background default ${defaultLabel ?? ''} (Settings → Background) untuk item baru`
              : 'Pilih background di playlist dulu'}
            className="text-[9px] px-2 py-0.5 rounded"
            style={{
              background: saved === 'ok' ? '#15803d' : saved === 'err' ? '#7f1d1d' : '#1e2535',
              border: '1px solid #2a3347',
              color: activeEntry ? '#e2e8f0' : '#2d3748',
            }}
          >{saved === 'ok' ? '✓ Tersimpan' : saved === 'err' ? 'Gagal' : `★ Simpan Default${defaultLabel ? ` ${defaultLabel}` : ''}`}</button>
        )}
      </PanelHeader>

      <div
        className="flex-1 overflow-y-auto p-2.5 min-h-0"
        onDragOver={e => allowDrop(e, playlist.length)}
        onDragLeave={e => { if (e.currentTarget === e.target) setDropAt(null) }}
        onDrop={e => handleDrop(e, playlist.length)}
      >
        {playlist.length === 0 ? (
          <div className="h-full flex items-center justify-center rounded-xl text-center px-4"
            style={{ border: `2px dashed ${dropAt != null ? '#3b82f6' : '#2a3347'}`, minHeight: 80 }}>
            <p className="text-[10px]" style={{ color: '#94a3b8' }}>
              Drag background dari Library di bawah (atau file gambar/video) ke sini
            </p>
          </div>
        ) : (
          <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>
            {playlist.map((entry, idx) => {
              const active = entry.id === activeBgId
              return (
                <div
                  key={entry.id}
                  draggable
                  onDragStart={e => {
                    e.dataTransfer.setData(MIME_PLAYLIST, String(idx))
                    e.dataTransfer.effectAllowed = 'move'
                  }}
                  onDragOver={e => { e.stopPropagation(); allowDrop(e, idx) }}
                  onDrop={e => handleDrop(e, idx)}
                  onClick={() => onUpdate({ activeBgId: entry.id })}
                  onDoubleClick={onGoLive ? () => onGoLive(entry.id) : undefined}
                  title={onGoLive ? `${entry.name} — klik 2× untuk Live` : entry.name}
                  className="relative rounded-lg overflow-hidden cursor-pointer group"
                  style={{
                    border:    active ? `2px solid ${isLive ? '#dc2626' : '#3b82f6'}` : '2px solid #2a3347',
                    boxShadow: dropAt === idx ? '-4px 0 0 0 #3b82f6' : active && isLive ? '0 0 0 3px rgba(220,38,38,0.2)' : 'none',
                    background: '#161b27',
                  }}
                >
                  <BgThumb bg={entry.background} />
                  <div className="absolute bottom-1 left-1 text-[9px] font-mono px-1 rounded"
                    style={{ background: 'rgba(0,0,0,0.6)', color: '#94a3b8' }}>{idx + 1}</div>
                  {active && isLive && (
                    <div className="absolute top-1 left-1 text-[8px] font-bold px-1 rounded"
                      style={{ background: '#dc2626', color: '#fff' }}>LIVE</div>
                  )}
                  <button
                    draggable={false}
                    onPointerDown={e => e.stopPropagation()}
                    onMouseDown={e => e.stopPropagation()}
                    onClick={e => { e.stopPropagation(); remove(entry.id) }}
                    onDoubleClick={e => e.stopPropagation()}   // never let a fast double-click on ✕ go Live
                    title="Hapus dari playlist"
                    className="absolute top-1 right-1 z-10 w-5 h-5 flex items-center justify-center rounded text-[10px] leading-none opacity-0 group-hover:opacity-100"
                    style={{ background: 'rgba(0,0,0,0.75)', color: '#fca5a5' }}
                  >✕</button>
                  <div className="px-1.5 py-0.5 text-[9px] truncate"
                    style={{ color: active ? '#e2e8f0' : '#64748b', borderTop: '1px solid #2a3347' }}>
                    {entry.name}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Background Library (source list, drag from here) ──

type LibFilter = 'all' | 'image' | 'video' | 'animated' | 'gradient' | 'solid'
const FILTERS: { id: LibFilter; label: string }[] = [
  { id: 'all',      label: 'Semua' },
  { id: 'image',    label: 'Image' },
  { id: 'video',    label: 'Video' },
  { id: 'animated', label: 'Animasi' },
  { id: 'gradient', label: 'Gradient' },
  { id: 'solid',    label: 'Solid' },
]

/** Uploads are one 'media' group on disk; the filter splits them by picture / video */
function matchesFilter(e: BgEntry, f: LibFilter): boolean {
  if (f === 'all') return true
  if (f === 'image' || f === 'video') return e.group === 'media' && e.background.type === f
  return e.group === f
}

interface LibraryProps {
  lib: BgLibrary
  onAddToPlaylist: (entry: BgEntry) => void
}

export function BackgroundLibraryPanel({ lib, onAddToPlaylist }: LibraryProps) {
  const [filter, setFilter]       = useState<LibFilter>('all')
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const items = filter === 'all' ? lib.library : lib.library.filter(e => matchesFilter(e, filter))
  const del = useBgDeleteMenu(lib)
  const error = del.error

  return (
    <div className="flex flex-col min-h-0 overflow-hidden" style={{ flex: '15 1 0', minHeight: 110 }}>
      <PanelHeader title="Background Library">
        <div className="flex gap-0.5">
          {FILTERS.map(f => (
            <button key={f.id} onClick={() => setFilter(f.id)}
              className="text-[9px] px-1.5 py-0.5 rounded"
              style={{
                background: filter === f.id ? '#1e3a5f' : 'transparent',
                color:      '#ffffff',
              }}>{f.label}</button>
          ))}
        </div>
        <div className="flex-1" />
        {error
          ? <span className="text-[9px] truncate" style={{ color: '#fca5a5' }}>{error}</span>
          : <span className="text-[9px] truncate" style={{ color: '#94a3b8' }}>Drag ke playlist · 2× = tambah · klik kanan = hapus</span>}
        <button
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="text-[9px] px-2 py-0.5 rounded"
          style={{ background: '#1d4ed8', color: '#fff', opacity: uploading ? 0.6 : 1 }}
        >{uploading ? 'Memproses…' : '+ Upload'}</button>
        <input
          ref={fileRef} type="file" multiple accept="image/*,video/*" className="hidden"
          onChange={async e => {
            const files = Array.from(e.target.files ?? [])
            if (fileRef.current) fileRef.current.value = ''
            setUploading(true)
            const added = await lib.addUploads(files)
            setUploading(false)
            if (added.length) setFilter(added.every(a => a.background.type === 'video') ? 'video'
              : added.every(a => a.background.type === 'image') ? 'image' : 'all')
          }}
        />
      </PanelHeader>

      <div className="flex-1 overflow-x-auto overflow-y-hidden min-h-0 px-2.5 py-2">
        <div className="flex gap-2 h-full">
          {items.map(entry => (
            <div
              key={entry.id}
              draggable
              onDragStart={e => {
                e.dataTransfer.setData(MIME_LIBRARY, JSON.stringify(entry))
                e.dataTransfer.effectAllowed = 'copy'
              }}
              onDoubleClick={() => onAddToPlaylist(entry)}
              onContextMenu={e => del.open(entry, e)}
              title={`${entry.name} — drag ke playlist`}
              className="flex-shrink-0 h-full flex flex-col rounded-lg overflow-hidden cursor-grab"
              style={{ border: '1px solid #2a3347', background: '#161b27', aspectRatio: '16 / 11' }}
            >
              <div className="flex-1 min-h-0 relative">
                <div className="absolute inset-0">
                  <SlideCanvas text="" background={entry.background} textStyle={THUMB_TS} containerWidth={120} thumbnail />
                </div>
              </div>
              <div className="px-1.5 py-0.5 text-[9px] truncate flex-shrink-0" style={{ color: '#64748b' }}>
                {entry.name}
              </div>
            </div>
          ))}
          {items.length === 0 && (
            <div className="flex items-center text-[10px]" style={{ color: '#94a3b8' }}>
              Belum ada media — klik + Upload
            </div>
          )}
        </div>
      </div>

      {del.element}
    </div>
  )
}

/**
 * Right-click "Hapus | Pilih…" on a library background, shared by the Background Library and the
 * Format panel pickers. Call `open` from onContextMenu, render `element`, show `error` somewhere.
 */
export function useBgDeleteMenu(lib: BgLibrary) {
  const [menu, setMenu]     = useState<{ entry: BgEntry; pos: MenuPos } | null>(null)
  const [picker, setPicker] = useState<string[] | null>(null)   // open = preselected ids
  const [error, setError]   = useState<string | null>(null)

  const remove = async (ids: string[]) => {
    setError(null)
    try { await lib.removeUploads(ids) } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menghapus')
      setTimeout(() => setError(null), 4000)
    }
  }

  const menuItems: MenuItem[] = menu ? [
    ...(isDeletableBg(menu.entry) ? [{ label: '🗑  Hapus', danger: true, onSelect: () => void remove([menu.entry.id]) }] : []),
    { label: '☑  Pilih…', onSelect: () => setPicker(isDeletableBg(menu.entry) ? [menu.entry.id] : []) },
  ] : []

  const element = (
    <>
      {menu && (
        <ContextMenu
          pos={menu.pos}
          title={isDeletableBg(menu.entry) ? menu.entry.name : `${menu.entry.name} (bawaan, tidak bisa dihapus)`}
          items={menuItems}
          onClose={() => setMenu(null)}
        />
      )}
      {picker && (
        <BgDeletePicker
          entries={lib.library.filter(isDeletableBg)}
          initial={picker}
          onDelete={ids => remove(ids)}
          onClose={() => setPicker(null)}
        />
      )}
    </>
  )

  return {
    open: (entry: BgEntry, e: React.MouseEvent<HTMLElement>) => setMenu({ entry, pos: menuPosFrom(e) }),
    element,
    error,
  }
}

// ── "Pilih…" — pick several uploaded backgrounds and delete them together ──

function BgDeletePicker({ entries, initial, onDelete, onClose }: {
  entries: BgEntry[]
  initial: string[]
  onDelete: (ids: string[]) => Promise<void>
  onClose: () => void
}) {
  const [sel, setSel]   = useState<Set<string>>(() => new Set(initial))
  const [kind, setKind] = useState<'all' | 'image' | 'video'>('all')
  const [busy, setBusy] = useState(false)
  const shown = kind === 'all' ? entries : entries.filter(e => e.background.type === kind)
  const allShownSelected = shown.length > 0 && shown.every(e => sel.has(e.id))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const toggle = (id: string) => setSel(prev => {
    const n = new Set(prev)
    if (n.has(id)) n.delete(id); else n.add(id)
    return n
  })
  const toggleAll = () => setSel(prev => {
    const n = new Set(prev)
    shown.forEach(e => (allShownSelected ? n.delete(e.id) : n.add(e.id)))
    return n
  })
  const doDelete = async () => {
    // only what still exists in the list
    const ids = entries.filter(e => sel.has(e.id)).map(e => e.id)
    if (!ids.length) return
    setBusy(true)
    await onDelete(ids)
    setBusy(false)
    onClose()
  }
  const count = entries.filter(e => sel.has(e.id)).length

  // On <body>: the library sits in overflow-hidden panels
  return createPortal(
    <div className="fixed inset-0 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)', zIndex: 55 }}
      onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="flex flex-col rounded-xl overflow-hidden"
        style={{ width: 'min(900px, 92vw)', height: 'min(620px, 85vh)', background: '#111827', border: '1px solid #2a3347' }}>
        <div className="flex items-center gap-2 px-4 py-2.5" style={{ borderBottom: '1px solid #2a3347' }}>
          <span className="text-sm font-semibold" style={{ color: '#e2e8f0' }}>Hapus Background dari Library</span>
          <div className="flex gap-0.5 ml-2">
            {(['all', 'image', 'video'] as const).map(k => (
              <button key={k} onClick={() => setKind(k)} className="text-[10px] px-2 py-0.5 rounded"
                style={{ background: kind === k ? '#1e3a5f' : 'transparent', color: '#fff' }}>
                {k === 'all' ? 'Semua' : k === 'image' ? 'Image' : 'Video'}
              </button>
            ))}
          </div>
          <div className="flex-1" />
          <button onClick={toggleAll} disabled={!shown.length} className="text-[10px] px-2 py-1 rounded"
            style={{ background: '#1e2535', border: '1px solid #2a3347', color: '#e2e8f0' }}>
            {allShownSelected ? 'Batal pilih semua' : 'Pilih semua'}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 min-h-0">
          {entries.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs" style={{ color: '#94a3b8' }}>
              Belum ada background upload. Background bawaan (Animasi / Gradient / Solid) tidak bisa dihapus.
            </div>
          ) : (
            <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))' }}>
              {shown.map(entry => {
                const on = sel.has(entry.id)
                return (
                  <button key={entry.id} type="button" onClick={() => toggle(entry.id)} title={entry.name}
                    className="relative text-left rounded-lg overflow-hidden"
                    style={{ border: on ? '2px solid #dc2626' : '2px solid #2a3347', background: '#161b27' }}>
                    <BgThumb bg={entry.background} />
                    <span className="absolute top-1 left-1 z-10 w-4 h-4 flex items-center justify-center rounded text-[10px] font-bold"
                      style={{ background: on ? '#dc2626' : 'rgba(0,0,0,0.7)', border: '1px solid #94a3b8', color: '#fff' }}>
                      {on ? '✓' : ''}
                    </span>
                    <div className="px-1.5 py-0.5 text-[10px] truncate" style={{ color: on ? '#fecaca' : '#94a3b8', borderTop: '1px solid #2a3347' }}>
                      {entry.background.type === 'video' ? '🎬 ' : ''}{entry.name}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 px-4 py-2.5" style={{ borderTop: '1px solid #2a3347' }}>
          <span className="text-[10px]" style={{ color: '#94a3b8' }}>
            File dihapus permanen dari PC. Slide / playlist yang masih memakainya backgroundnya jadi kosong.
          </span>
          <div className="flex-1" />
          <button onClick={onClose} disabled={busy} className="text-xs px-3 py-1.5 rounded"
            style={{ background: '#1e2535', border: '1px solid #2a3347', color: '#e2e8f0' }}>Batal</button>
          <button onClick={doDelete} disabled={!count || busy} className="text-xs px-3 py-1.5 rounded font-semibold"
            style={{ background: count ? '#b91c1c' : '#3f1d1d', color: count ? '#fff' : '#94a3b8' }}>
            {busy ? 'Menghapus…' : `🗑 Hapus terpilih (${count})`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
