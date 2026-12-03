'use client'

import { useRef, useState } from 'react'
import { readMandarinFile } from '@/lib/mandarinImport'
import type { ZhSongDraft } from '@/lib/mandarin'
import { DupToggle, DupBulkBar, type DupMode } from '../shared/DupChoice'

interface Props {
  onClose: () => void
  onImported: () => void
  /** Titles already in the Mandarin library (case-insensitive) — those get replaced */
  existingTitles: Set<string>
}

/**
 * Import Mandarin songs from the team's PPTX / DOCX / TXT files (offline). Everything is shown in a
 * preview first — 汉字 / pinyin / Indonesia per line, generated pinyin marked — before it is saved.
 */
export function ImportMandarinModal({ onClose, onImported, existingTitles }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [songs, setSongs]   = useState<ZhSongDraft[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [reading, setReading] = useState(false)
  const [open, setOpen]     = useState<number | null>(0)
  const [saving, setSaving] = useState(false)
  const [done, setDone]     = useState<{ added: number; replaced: number; skipped: number } | null>(null)
  // Title already in the Mandarin library → Lewati / Timpa (per title, default Lewati)
  const [choice, setChoice] = useState<Record<string, DupMode>>({})
  const keyOf = (t: string) => t.trim().toLowerCase()
  const dupKeys = [...new Set(songs.map(s => keyOf(s.title)).filter(k => existingTitles.has(k)))]
  const modeOf = (t: string): DupMode => choice[keyOf(t)] ?? 'skip'
  const replaceCount = dupKeys.filter(k => (choice[k] ?? 'skip') === 'replace').length
  const toSave = songs.filter(s => !existingTitles.has(keyOf(s.title)) || modeOf(s.title) === 'replace')

  const pick = async (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (!files.length) return
    setReading(true); setDone(null)
    const got: ZhSongDraft[] = [], errs: string[] = []
    for (const f of files) {
      try {
        const s = await readMandarinFile(f)
        if (!s.length || s.every(x => !x.slides.length)) errs.push(`${f.name}: tidak ada lirik yang terbaca`)
        got.push(...s.filter(x => x.slides.length))
      } catch (e) { errs.push(e instanceof Error ? e.message : `${f.name}: gagal dibaca`) }
    }
    setSongs(prev => [...prev, ...got])
    setErrors(errs)
    setOpen(got.length ? songs.length : null)
    setReading(false)
  }

  const update = (i: number, patch: Partial<ZhSongDraft>) =>
    setSongs(prev => prev.map((s, j) => (j === i ? { ...s, ...patch } : s)))

  const save = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/songs-zh/', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songs: songs.map(s => ({
          title: s.title, source: s.source,
          onDuplicate: existingTitles.has(keyOf(s.title)) ? modeOf(s.title) : 'replace',
          slides: s.slides.map(sl => ({ label: sl.label, rows: sl.rows })),
        })) }),
      })
      const json = await res.json() as { added?: number; replaced?: number; skipped?: number; error?: string }
      if (!res.ok || json.error) throw new Error(json.error ?? 'Gagal menyimpan')
      setDone({ added: json.added ?? 0, replaced: json.replaced ?? 0, skipped: json.skipped ?? 0 })
      setSongs([])
      setChoice({})
      onImported()
    } catch (e) {
      setErrors([e instanceof Error ? e.message : 'Gagal menyimpan'])
    } finally { setSaving(false) }
  }

  const autoCount = songs.reduce((n, s) => n + s.slides.reduce((m, sl) => m + (sl.autoPinyin?.length ?? 0), 0), 0)
  const noIndo = songs.reduce((n, s) => n + s.slides.reduce((m, sl) => m + sl.rows.filter(r => r.zh && !r.id).length, 0), 0)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.75)' }}
      onClick={e => { if (e.target === e.currentTarget && !saving) onClose() }}>
      <div className="flex flex-col rounded-2xl overflow-hidden"
        style={{ width: 'min(760px, 94vw)', maxHeight: '90%', background: '#161b27', border: '1px solid #2a3347' }}>
        <div className="flex items-center justify-between px-5 py-3.5 flex-shrink-0"
          style={{ borderBottom: '1px solid #2a3347', background: '#1a2235' }}>
          <div>
            <h2 className="text-sm font-bold" style={{ color: '#f1f5f9' }}>Import Lagu Mandarin</h2>
            <p className="text-[10px] mt-0.5" style={{ color: '#94a3b8' }}>
              PowerPoint (.pptx), Word (.docx) atau teks (.txt) · format: 汉字 – Pinyin – Indonesia · tanpa internet
            </p>
          </div>
          <button onClick={onClose} disabled={saving} className="text-lg leading-none" style={{ color: '#94a3b8' }}>×</button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          <button onClick={() => fileRef.current?.click()} disabled={reading}
            className="w-full py-3 rounded-xl text-xs font-semibold"
            style={{ background: '#0f1117', border: '2px dashed #2a3347', color: '#93c5fd' }}>
            {reading ? 'Membaca file…' : songs.length ? '+ Tambah file lain' : 'Pilih file PPT / Word / TXT (boleh banyak sekaligus)'}
          </button>
          <input ref={fileRef} type="file" multiple accept=".pptx,.docx,.txt,.ppt,.doc" className="hidden"
            onChange={e => { pick(e.target.files); e.target.value = '' }} />

          <p className="text-[10px] leading-relaxed" style={{ color: '#64748b' }}>
            PPT: 1 file = 1 lagu, nama file = judul, 1 slide = 1 slide lagu. Word/TXT: banyak lagu per file,
            tiap lagu diawali <b style={{ color: '#94a3b8' }}>Judul: …</b> (atau Heading 1), baris kosong = slide baru.
            Pinyin yang diketik tim dipakai apa adanya; yang kosong dibuat otomatis.
          </p>

          {errors.map((e, i) => (
            <div key={i} className="text-[11px] px-3 py-2 rounded-lg" style={{ background: '#2a1215', color: '#fca5a5' }}>{e}</div>
          ))}
          {done && (
            <div className="text-[11px] px-3 py-2 rounded-lg" style={{ background: '#0f2a1a', color: '#86efac' }}>
              ✓ Tersimpan: {done.added} lagu baru{done.replaced ? `, ${done.replaced} lagu ditimpa` : ''}
              {done.skipped ? `, ${done.skipped} dilewati (judul sama)` : ''}
            </div>
          )}

          {dupKeys.length > 0 && (
            <DupBulkBar count={dupKeys.length} replaceCount={replaceCount}
              onAll={v => setChoice(Object.fromEntries(dupKeys.map(k => [k, v])))} />
          )}

          {songs.length > 0 && (
            <div className="text-[11px] px-3 py-2 rounded-lg" style={{ background: '#0f1117', color: '#cbd5e1', border: '1px solid #2a3347' }}>
              {songs.length} lagu · {songs.reduce((n, s) => n + s.slides.length, 0)} slide
              {autoCount > 0 && <> · <span style={{ color: '#fbbf24' }}>{autoCount} baris pinyin dibuat otomatis</span> (cek, tanda ⚙)</>}
              {noIndo > 0 && <> · <span style={{ color: '#94a3b8' }}>{noIndo} baris tanpa terjemahan</span></>}
            </div>
          )}

          {songs.map((song, si) => {
            const k = keyOf(song.title)
            const exists = existingTitles.has(k)
            const twiceHere = songs.findIndex(s => keyOf(s.title) === k) !== si
            return (
              <div key={si} className="rounded-xl overflow-hidden" style={{ border: '1px solid #2a3347' }}>
                <div className="flex items-center gap-2 px-3 py-2" style={{ background: '#1a2235' }}>
                  <button onClick={() => setOpen(open === si ? null : si)} className="text-[10px] w-4" style={{ color: '#94a3b8' }}>
                    {open === si ? '▼' : '►'}
                  </button>
                  <input value={song.title} onChange={e => update(si, { title: e.target.value })}
                    onKeyDown={e => e.stopPropagation()}
                    className="flex-1 min-w-0 bg-transparent text-xs font-semibold focus:outline-none"
                    style={{ color: '#f1f5f9', fontFamily: '"Microsoft YaHei", sans-serif' }} />
                  {exists && <>
                    <span className="text-[9px] px-1.5 py-0.5 rounded flex-shrink-0" style={{ background: '#3b2f0b', color: '#fcd34d' }}>sudah ada</span>
                    <DupToggle value={modeOf(song.title)} onChange={v => setChoice(c => ({ ...c, [k]: v }))} />
                  </>}
                  {twiceHere && <span className="text-[9px] px-1.5 py-0.5 rounded flex-shrink-0" style={{ background: '#3b1515', color: '#fca5a5' }}
                    title="Judul ini muncul lebih dari sekali di daftar import — yang terakhir menimpa yang sebelumnya">dobel di daftar</span>}
                  <span className="text-[9px] flex-shrink-0" style={{ color: '#64748b' }}>{song.slides.length} slide · {song.source}</span>
                  <button onClick={() => setSongs(prev => prev.filter((_, j) => j !== si))}
                    className="text-[10px] px-1.5 rounded" style={{ color: '#fca5a5' }} title="Jangan import lagu ini">✕</button>
                </div>
                {open === si && (
                  <div className="p-2 space-y-2" style={{ background: '#0f1117' }}>
                    {song.slides.map((sl, k) => (
                      <div key={k} className="rounded-lg px-3 py-2" style={{ background: '#161b27', border: '1px solid #1e2535' }}>
                        <div className="flex items-center mb-1">
                          <span className="text-[9px] font-bold uppercase tracking-widest flex-1" style={{ color: '#64748b' }}>{sl.label}</span>
                          <button onClick={() => update(si, { slides: song.slides.filter((_, j) => j !== k) })}
                            className="text-[9px]" style={{ color: '#64748b' }} title="Buang slide ini">buang</button>
                        </div>
                        {sl.rows.map((r, ri) => (
                          <div key={ri} className="mb-1.5 last:mb-0 leading-tight">
                            <div className="text-sm" style={{ color: '#f1f5f9', fontFamily: '"Microsoft YaHei", sans-serif' }}>{r.zh || <i style={{ color: '#475569' }}>(tanpa 汉字)</i>}</div>
                            <div className="text-[10px]" style={{ color: sl.autoPinyin?.includes(ri) ? '#fbbf24' : '#94a3b8' }}>
                              {sl.autoPinyin?.includes(ri) && '⚙ '}{r.py}
                            </div>
                            <div className="text-[11px] italic" style={{ color: r.id ? '#fde68a' : '#475569' }}>{r.id || '(tanpa terjemahan)'}</div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 flex-shrink-0" style={{ borderTop: '1px solid #2a3347' }}>
          <button onClick={onClose} disabled={saving} className="text-xs px-3 py-1.5 rounded-lg"
            style={{ background: '#1e2535', color: '#94a3b8' }}>{done && !songs.length ? 'Tutup' : 'Batal'}</button>
          <button onClick={save} disabled={!songs.length || saving || songs.some(s => !s.title.trim())}
            className="text-xs px-4 py-1.5 rounded-lg font-semibold"
            style={{ background: songs.length ? '#1d4ed8' : '#1e2535', color: songs.length ? '#fff' : '#475569' }}>
            {saving ? 'Menyimpan…' : `Simpan ${toSave.length} lagu${songs.length > toSave.length ? ` (lewati ${songs.length - toSave.length})` : ''}`}
          </button>
        </div>
      </div>
    </div>
  )
}
