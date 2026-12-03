'use client'

import { useEffect, useRef, useState } from 'react'
import { DupToggle, DupBulkBar, type DupMode } from '../shared/DupChoice'

/** A song in the file whose title is already in the library (from the check step) */
interface DupSong { key: string; title: string; oldArtist: string; newArtist: string; oldSlides: number; newSlides: number }

interface Props {
  onClose: () => void
  onImported: () => void
  /** Open the typo review for the songs just imported */
  onReviewSpelling: (ids: number[]) => void
}

const FORMAT_EXAMPLE = `{
  "songs": [
    {
      "title": "Amazing Grace",
      "artist": "John Newton",
      "slides": [
        { "label": "Verse 1", "lyrics": "Amazing grace how sweet the sound\\nThat saved a wretch like me" },
        { "label": "Chorus",  "lyrics": "My chains are gone, I've been set free" }
      ]
    }
  ]
}`

export function ImportSongsModal({ onClose, onImported, onReviewSpelling }: Props) {
  const fileRef  = useRef<HTMLInputElement>(null)
  const [files, setFiles]     = useState<File[]>([])
  const [status, setStatus]   = useState<'idle' | 'checking' | 'review' | 'importing' | 'done' | 'error'>('idle')
  const [result, setResult]   = useState<{ imported?: number; replaced?: number; skipped?: number; total?: number } | null>(null)
  // Titles in the file that are already in the library, and Lewati / Timpa per title
  const [dups, setDups]       = useState<DupSong[]>([])
  const [choice, setChoice]   = useState<Record<string, DupMode>>({})
  const replaceKeys = dups.filter(d => choice[d.key] === 'replace').map(d => d.key)
  const reviewRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (status === 'review') reviewRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [status])
  const [error, setError]     = useState('')
  const [showFormat, setShowFormat] = useState(false)
  // Typo check of the imported songs: null = not run / running
  const [spell, setSpell] = useState<{ ids: number[]; songs: number; words: number } | null>(null)
  const [spellChecking, setSpellChecking] = useState(false)
  // "Hapus semua lagu": idle → confirm → deleting → done (backup path shown)
  const [clear, setClear] = useState<'idle' | 'confirm' | 'deleting'>('idle')
  const [cleared, setCleared] = useState<{ deleted: number; backup: string } | null>(null)

  const handleClearAll = async () => {
    setClear('deleting')
    setError('')
    try {
      const res  = await fetch('/api/songs/', { method: 'DELETE' })
      const json = await res.json() as { deleted?: number; backup?: string; error?: string }
      if (!res.ok || json.error) throw new Error(json.error ?? 'Gagal menghapus')
      setCleared({ deleted: json.deleted ?? 0, backup: json.backup ?? '' })
      onImported()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan')
    } finally {
      setClear('idle')
    }
  }

  const pickFiles = (list: FileList | null) => {
    const picked = Array.from(list ?? []).filter(f => /\.(db|json|mb)$/i.test(f.name))
    if (picked.length) { setFiles(picked); setError(''); setStatus('idle'); setResult(null); setDups([]); setChoice({}) }
  }

  const names     = files.map(f => f.name.toLowerCase())
  const ewSongs   = names.includes('songs.db')
  const ewWords   = names.includes('songwords.db')
  const ewMemo    = names.some(n => n.endsWith('.mb'))
  // EasyWorship 6/7: Songs.db + SongWords.db · EasyWorship 2007/2009: Songs.DB + Songs.MB
  const ewMissing = ewMemo
    ? (ewSongs ? null : 'Songs.DB')
    : ewWords && !ewSongs ? 'Songs.db'
    : ewSongs && !ewWords ? 'SongWords.db (EasyWorship 6/7) atau Songs.MB (EasyWorship 2009/lama)'
    : null

  // Step 1: read the files without saving — titles already in the library are listed for a choice
  const handleImport = async () => {
    if (!files.length) { setError('Pilih file terlebih dahulu'); return }
    setStatus('checking')
    setError('')
    try {
      const form = new FormData()
      files.forEach(f => form.append('file', f))
      form.append('check', '1')
      const res  = await fetch('/api/songs/import-db/', { method: 'POST', body: form })
      const json = await res.json() as { duplicates?: DupSong[]; error?: string }
      if (!res.ok || json.error) throw new Error(json.error ?? 'Gagal membaca file')
      const list = json.duplicates ?? []
      if (!list.length) { await runImport([]); return }
      setDups(list)
      setChoice(Object.fromEntries(list.map(d => [d.key, 'skip' as DupMode])))
      setStatus('review')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan')
      setStatus('error')
    }
  }

  // Step 2: save, overwriting only the titles set to Timpa
  const runImport = async (replace: string[]) => {
    setStatus('importing')
    setError('')
    try {
      const form = new FormData()
      files.forEach(f => form.append('file', f))
      form.append('replace', JSON.stringify(replace))
      const res  = await fetch('/api/songs/import-db/', { method: 'POST', body: form })
      const json = await res.json() as {
        success?: boolean; imported?: number; replaced?: number; skipped?: number; total?: number; ids?: number[]; error?: string
      }
      if (!res.ok || json.error) throw new Error(json.error ?? 'Gagal import')
      setResult({ imported: json.imported, replaced: json.replaced, skipped: json.skipped, total: json.total })
      setStatus('done')
      onImported()
      // Check the new songs for typos right away
      if (json.ids?.length) {
        setSpellChecking(true)
        fetch(`/api/spell/songs/?ids=${json.ids.join(',')}`)
          .then(r => r.json() as Promise<{ songs?: { id: number; issues: unknown[] }[] }>)
          .then(d => {
            const list = d.songs ?? []
            setSpell({ ids: list.map(s => s.id), songs: list.length, words: list.reduce((n, s) => n + s.issues.length, 0) })
          })
          .catch(() => {})
          .finally(() => setSpellChecking(false))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan')
      setStatus('error')
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.75)' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        className="flex flex-col rounded-2xl overflow-hidden"
        style={{ width: 500, maxHeight: '90%', background: '#161b27', border: '1px solid #2a3347' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 flex-shrink-0"
          style={{ borderBottom: '1px solid #2a3347', background: '#1a2235' }}>
          <div>
            <h2 className="text-sm font-bold" style={{ color: '#f1f5f9' }}>Import Database Lagu</h2>
            <p className="text-[10px] mt-0.5" style={{ color: '#475569' }}>
              Import lagu dari EasyWorship 6/7, OpenLP, ProPresenter (.db) atau JSON
            </p>
          </div>
          <button onClick={onClose} className="text-lg leading-none" style={{ color: '#475569' }}>×</button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Format toggle */}
          <div>
            <button
              onClick={() => setShowFormat(v => !v)}
              className="flex items-center gap-2 text-xs font-medium"
              style={{ color: '#3b82f6' }}
            >
              {showFormat ? '▼' : '►'} Lihat format JSON yang dibutuhkan
            </button>
            {showFormat && (
              <div className="mt-2 rounded-xl overflow-hidden" style={{ border: '1px solid #1e3a5f' }}>
                <div className="px-3 py-1.5 text-[10px] font-bold" style={{ background: '#0d1520', color: '#3b82f6' }}>
                  format.json — struktur songs
                </div>
                <pre
                  className="p-3 text-[10px] overflow-x-auto leading-relaxed"
                  style={{ background: '#0a0f1a', color: '#94a3b8', fontFamily: 'monospace' }}
                >
                  {FORMAT_EXAMPLE}
                </pre>
              </div>
            )}
          </div>

          {/* EasyWorship guide */}
          <div className="px-3 py-2.5 rounded-xl space-y-1" style={{ background: '#0d1520', border: '1px solid #1e3a5f' }}>
            <p className="text-[11px] font-semibold" style={{ color: '#ffffff' }}>EasyWorship 6 / 7</p>
            <p className="text-[10px]" style={{ color: '#94a3b8' }}>
              Pilih <b style={{ color: '#fbbf24' }}>Songs.db</b> dan <b style={{ color: '#fbbf24' }}>SongWords.db</b> sekaligus
              (Ctrl+klik). Biasanya ada di:
            </p>
            <code className="block text-[9px] px-2 py-1 rounded break-all" style={{ background: '#0a0f1a', color: '#93c5fd' }}>
              {'C:\\Users\\Public\\Documents\\Softouch\\EasyWorship\\Default\\…\\Databases\\Data'}
            </code>
            <p className="text-[10px]" style={{ color: '#94a3b8' }}>
              Label Verse / Chorus / Bridge ikut terbawa sebagai grup slide. Tutup EasyWorship dulu sebelum menyalin file.
            </p>
          </div>

          {/* EasyWorship 2007 / 2009 guide */}
          <div className="px-3 py-2.5 rounded-xl space-y-1" style={{ background: '#0d1520', border: '1px solid #1e3a5f' }}>
            <p className="text-[11px] font-semibold" style={{ color: '#ffffff' }}>EasyWorship 2009 / 2007 (versi lama)</p>
            <p className="text-[10px]" style={{ color: '#94a3b8' }}>
              Pilih <b style={{ color: '#fbbf24' }}>Songs.DB</b> dan <b style={{ color: '#fbbf24' }}>Songs.MB</b> sekaligus
              (Ctrl+klik) dari folder <b>Data</b> EasyWorship, biasanya:
            </p>
            <code className="block text-[9px] px-2 py-1 rounded break-all" style={{ background: '#0a0f1a', color: '#93c5fd' }}>
              {'C:\\Users\\Public\\Documents\\Softouch\\EasyWorship\\Default\\Databases\\Data'}
            </code>
            <p className="text-[10px]" style={{ color: '#94a3b8' }}>
              EasyWorship 2007: <span style={{ color: '#93c5fd' }}>C:\Program Files\Softouch\Easyworship\Data</span>
            </p>
          </div>

          {/* Source info */}
          <div className="text-[10px] space-y-1" style={{ color: '#475569' }}>
            <p>
              <span style={{ color: '#f1f5f9' }}>.db (SQLite)</span>
              {' '}— terdeteksi otomatis: EasyWorship 6/7, OpenLP, ProPresenter 6
            </p>
            <p>
              <span style={{ color: '#f1f5f9' }}>.DB + .MB</span>
              {' '}— EasyWorship 2009 / 2007 (format Paradox)
            </p>
            <p>
              <span style={{ color: '#f1f5f9' }}>.json</span>
              {' '}— format standar EasyChurch Suite (lihat contoh di atas)
            </p>
            <p style={{ color: '#64748b' }}>Bila ada judul yang sudah ada di Pustaka, Anda bisa memilih per lagu: Lewati atau Timpa</p>
          </div>

          {/* File picker */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider mb-2" style={{ color: '#475569' }}>
              File Database Lagu
            </label>
            <div
              className="flex items-center gap-3 px-4 py-3 rounded-xl cursor-pointer"
              style={{ border: '2px dashed #2a3347', background: '#0f1117' }}
              onClick={() => fileRef.current?.click()}
              onDragOver={e => e.preventDefault()}
              onDrop={e => { e.preventDefault(); pickFiles(e.dataTransfer.files) }}
            >
              <div className="text-2xl">{files.length ? '🎵' : '📂'}</div>
              <div className="flex-1 min-w-0">
                {files.length ? (
                  <>
                    {files.map(f => (
                      <p key={f.name} className="text-sm font-medium truncate" style={{ color: '#f1f5f9' }}>
                        {f.name} <span className="text-[10px] font-normal" style={{ color: '#94a3b8' }}>
                          · {(f.size / 1024).toFixed(0)} KB
                        </span>
                      </p>
                    ))}
                    <p className="text-[10px]" style={{ color: '#94a3b8' }}>klik / drop untuk ganti</p>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-medium" style={{ color: '#94a3b8' }}>Klik atau drop file di sini</p>
                    <p className="text-[10px]" style={{ color: '#64748b' }}>Format: .db · .mb · .json — boleh beberapa file</p>
                  </>
                )}
              </div>
            </div>
            <input ref={fileRef} type="file" accept=".db,.json,.mb" multiple className="hidden"
              onChange={e => { pickFiles(e.target.files); if (fileRef.current) fileRef.current.value = '' }} />
            {ewMissing && (
              <p className="text-[10px] mt-1.5" style={{ color: '#fbbf24' }}>
                ⚠ File EasyWorship belum lengkap — tambahkan juga <b>{ewMissing}</b> (pilih kedua file sekaligus)
              </p>
            )}
          </div>

          {/* Clear the song database — e.g. to import a clean copy again */}
          <div className="px-3 py-2.5 rounded-xl space-y-2" style={{ background: '#1a1012', border: '1px solid #3b1515' }}>
            <div className="flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-semibold" style={{ color: '#fca5a5' }}>Kosongkan Database Lagu</p>
                <p className="text-[10px]" style={{ color: '#94a3b8' }}>
                  Hapus semua lagu, lalu import ulang dari EasyWorship. Database di-backup otomatis dulu.
                </p>
              </div>
              {clear === 'idle' && (
                <button onClick={() => { setClear('confirm'); setCleared(null) }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold flex-shrink-0"
                  style={{ background: '#3b1515', color: '#fca5a5', border: '1px solid #7f1d1d' }}
                >🗑 Hapus semua lagu…</button>
              )}
            </div>
            {clear !== 'idle' && (
              <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg" style={{ background: '#3b1515' }}>
                <p className="flex-1 text-[11px]" style={{ color: '#fecaca' }}>
                  Yakin hapus <b>SEMUA</b> lagu? Pengaturan per lagu (background / animasi tersimpan) ikut hilang.
                  Alkitab, Scene &amp; background tidak terhapus.
                </p>
                <button onClick={handleClearAll} disabled={clear === 'deleting'}
                  className="px-3 py-1 rounded text-[11px] font-semibold flex-shrink-0"
                  style={{ background: '#dc2626', color: 'white', opacity: clear === 'deleting' ? 0.6 : 1 }}
                >{clear === 'deleting' ? 'Menghapus…' : 'Ya, hapus semua'}</button>
                <button onClick={() => setClear('idle')} disabled={clear === 'deleting'}
                  className="px-3 py-1 rounded text-[11px] flex-shrink-0"
                  style={{ background: '#1e2535', color: '#94a3b8' }}
                >Batal</button>
              </div>
            )}
            {cleared && (
              <p className="text-[10px] break-all" style={{ color: '#86efac' }}>
                ✓ {cleared.deleted} lagu dihapus. Backup: <span style={{ color: '#93c5fd' }}>{cleared.backup}</span>
                <br />Sekarang pilih file EasyWorship di atas lalu klik Import.
              </p>
            )}
          </div>

          {/* Error */}
          {error && (
            <div className="px-3 py-2.5 rounded-xl text-xs" style={{ background: '#3b1515', color: '#fca5a5' }}>
              ❌ {error}
            </div>
          )}

          {/* Same titles: Lewati / Timpa per song before anything is saved */}
          {status === 'review' && dups.length > 0 && (
            <div className="space-y-2" ref={reviewRef}>
              <DupBulkBar count={dups.length} replaceCount={replaceKeys.length}
                onAll={v => setChoice(Object.fromEntries(dups.map(d => [d.key, v])))} />
              <div className="rounded-xl overflow-y-auto" style={{ maxHeight: 260, border: '1px solid #2a3347', background: '#0f1117' }}>
                {dups.map(d => (
                  <div key={d.key} className="flex items-center gap-2 px-3 py-1.5" style={{ borderBottom: '1px solid #1e2535' }}>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium truncate" style={{ color: '#f1f5f9' }}>{d.title}</p>
                      <p className="text-[10px] truncate" style={{ color: '#64748b' }}>
                        Lama: {d.oldSlides} slide{d.oldArtist ? ` · ${d.oldArtist}` : ''} → Baru: {d.newSlides} slide{d.newArtist ? ` · ${d.newArtist}` : ''}
                      </p>
                    </div>
                    <DupToggle value={choice[d.key] ?? 'skip'} onChange={v => setChoice(c => ({ ...c, [d.key]: v }))} />
                  </div>
                ))}
              </div>
              <p className="text-[10px]" style={{ color: '#64748b' }}>
                Lagu yang judulnya belum ada tetap diimport semua. Timpa hanya mengganti lirik — background / animasi yang tersimpan tetap.
              </p>
            </div>
          )}

          {/* Success */}
          {status === 'done' && result && (
            <div className="px-4 py-3 rounded-xl space-y-1" style={{ background: '#14532d', border: '1px solid #166534' }}>
              <p className="text-sm font-bold" style={{ color: '#86efac' }}>✓ Import Berhasil!</p>
              <p className="text-xs" style={{ color: '#86efac' }}>
                <strong>{result.imported}</strong> lagu baru
                {(result.replaced ?? 0) > 0 && <> · <strong>{result.replaced}</strong> ditimpa</>}
                {(result.skipped ?? 0) > 0 && <> · <strong>{result.skipped}</strong> dilewati (judul sama)</>}
                {' '}dari total {result.total} lagu
              </p>
              <p className="text-[10px]" style={{ color: '#4ade80' }}>
                Daftar lagu telah diperbarui secara otomatis
              </p>
            </div>
          )}

          {/* Typo check of the imported songs */}
          {status === 'done' && (spellChecking || spell) && (
            spellChecking ? (
              <div className="px-4 py-2.5 rounded-xl text-xs" style={{ background: '#0f1117', border: '1px solid #2a3347', color: '#94a3b8' }}>
                Memeriksa ejaan lagu yang diimport…
              </div>
            ) : spell && spell.songs > 0 ? (
              <div className="px-4 py-2.5 rounded-xl flex items-center gap-3" style={{ background: '#2a1800', border: '1px solid #78350f' }}>
                <p className="flex-1 text-xs" style={{ color: '#fed7aa' }}>
                  ⚠ <strong>{spell.words}</strong> kemungkinan typo di <strong>{spell.songs}</strong> lagu
                </p>
                <button onClick={() => onReviewSpelling(spell.ids)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold flex-shrink-0"
                  style={{ background: '#14532d', color: '#86efac', border: '1px solid #166534' }}
                >Periksa &amp; perbaiki</button>
              </div>
            ) : (
              <div className="px-4 py-2.5 rounded-xl text-xs" style={{ background: '#0f1117', border: '1px solid #2a3347', color: '#86efac' }}>
                ✓ Tidak ditemukan typo pada lagu yang diimport
              </div>
            )
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-5 py-3.5 flex-shrink-0"
          style={{ borderTop: '1px solid #2a3347' }}>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm"
            style={{ background: '#1e2535', color: '#94a3b8', border: '1px solid #2a3347' }}
          >
            Tutup
          </button>
          {status === 'review' && (
            <button
              onClick={() => runImport(replaceKeys)}
              className="px-5 py-2 rounded-lg text-sm font-semibold"
              style={{ background: '#1d4ed8', color: 'white' }}
            >
              ⬆ Lanjutkan Import{replaceKeys.length ? ` (timpa ${replaceKeys.length})` : ''}
            </button>
          )}
          {status !== 'done' && status !== 'review' && (
            <button
              onClick={handleImport}
              disabled={!files.length || status === 'importing' || status === 'checking'}
              className="px-5 py-2 rounded-lg text-sm font-semibold"
              style={{
                background: !files.length ? '#1e2535' : '#1d4ed8',
                color:      !files.length ? '#475569' : 'white',
                cursor:     !files.length ? 'not-allowed' : 'pointer',
                opacity:    status === 'importing' || status === 'checking' ? 0.7 : 1,
              }}
            >
              {status === 'checking' ? 'Memeriksa judul…' : status === 'importing' ? 'Mengimport...' : '⬆ Import Sekarang'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
