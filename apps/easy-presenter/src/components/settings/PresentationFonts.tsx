'use client'

import { useEffect, useRef, useState } from 'react'

interface FontsInfo {
  dir: string
  bundled: string[]
  church: { file: string; name: string }[]
  missing: { name: string; count: number; last: string }[]
}

const C = { border: '#2a3347', card: '#161b27', muted: '#94a3b8', dim: '#64748b' }

/**
 * Settings → Teks: fonts used when a PPTX becomes a PDF. Free fonts ship with the app; the church can
 * add its own (.ttf / .otf). Both are lent to PowerPoint only during a conversion — nothing is installed.
 * Fonts presentations asked for but this PC lacked are listed, so the team knows what to add.
 */
export function PresentationFonts() {
  const [info, setInfo]   = useState<FontsInfo | null>(null)
  const [busy, setBusy]   = useState(false)
  const [msg, setMsg]     = useState<{ ok: boolean; text: string } | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = () => fetch('/api/fonts/').then(r => r.json() as Promise<FontsInfo & { error?: string }>)
    .then(d => { if (d.error) throw new Error(d.error); setInfo(d) })
    .catch(e => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Gagal memuat daftar font' }))
  useEffect(() => { void load() }, [])

  const upload = async (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (!files.length) return
    setBusy(true); setMsg(null)
    const added: string[] = [], failed: string[] = []
    for (const f of files) {
      try {
        const res = await fetch(`/api/fonts/?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f })
        const d = await res.json() as { error?: string }
        if (!res.ok || d.error) throw new Error(d.error ?? `HTTP ${res.status}`)
        added.push(f.name)
      } catch (e) { failed.push(e instanceof Error ? e.message : f.name) }
    }
    setBusy(false)
    setMsg(failed.length
      ? { ok: false, text: `${added.length} ditambahkan · gagal: ${failed.join(', ')}` }
      : { ok: true, text: `✓ ${added.length} font ditambahkan. Upload ulang PPTX yang tadi fontnya hilang.` })
    void load()
  }

  const remove = async (file: string) => {
    if (confirm !== file) { setConfirm(file); return }
    setConfirm(null)
    await fetch(`/api/fonts/?file=${encodeURIComponent(file)}`, { method: 'DELETE' }).catch(() => {})
    void load()
  }

  return (
    <div className="rounded-xl p-3 space-y-2.5" style={{ background: C.card, border: `1px solid ${C.border}` }}>
      <div>
        <div className="text-[11px] font-bold uppercase tracking-widest" style={{ color: '#ffffff' }}>Font Presentasi (PPTX → PDF)</div>
        <p className="text-[10px] mt-0.5" style={{ color: C.muted }}>
          Font yang tidak ada di PC ini dipinjamkan ke PowerPoint hanya selama konversi (tidak di-install ke Windows).
          Font yang tetap tidak ada diganti dengan font yang bentuknya mirip, agar susunan slide tidak berantakan.
        </p>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={() => fileRef.current?.click()} disabled={busy}
          className="px-3 py-1.5 rounded-lg text-[11px] font-semibold"
          style={{ background: '#1d4ed8', color: '#fff', opacity: busy ? 0.6 : 1 }}>
          {busy ? 'Menambahkan…' : '+ Tambah file font (.ttf / .otf)'}
        </button>
        <button onClick={() => void fetch('/api/fonts/?open=1', { method: 'POST' })}
          className="px-3 py-1.5 rounded-lg text-[11px]" style={{ background: '#1e2535', color: '#cbd5e1', border: `1px solid ${C.border}` }}>
          📂 Buka folder font gereja
        </button>
        <input ref={fileRef} type="file" multiple accept=".ttf,.otf" className="hidden"
          onChange={e => { void upload(e.target.files); e.target.value = '' }} />
      </div>
      {info && <code className="block text-[9px] break-all" style={{ color: C.dim }}>{info.dir}</code>}
      {msg && <p className="text-[10px]" style={{ color: msg.ok ? '#86efac' : '#fca5a5' }}>{msg.text}</p>}

      {info && info.missing.length > 0 && (
        <div className="rounded-lg p-2 space-y-1" style={{ background: '#1c1405', border: '1px solid #78350f' }}>
          <div className="text-[10px] font-semibold" style={{ color: '#fbbf24' }}>
            Font yang pernah dipakai pembicara tapi tidak ada di PC ini
          </div>
          <div className="flex flex-wrap gap-1">
            {info.missing.map(m => (
              <span key={m.name} className="text-[10px] px-1.5 py-0.5 rounded" style={{ background: '#2a1800', color: '#fde68a' }}
                title={`Terakhir: ${new Date(m.last).toLocaleDateString('id-ID')}`}>
                {m.name} <span style={{ color: '#a16207' }}>×{m.count}</span>
              </span>
            ))}
          </div>
          <p className="text-[9px]" style={{ color: C.muted }}>
            Cari file font ini (mis. minta ke pembicara / unduh yang gratis), lalu klik + Tambah file font.
          </p>
        </div>
      )}

      {info && (
        <div>
          <div className="text-[10px] font-semibold mb-1" style={{ color: '#e2e8f0' }}>Font gereja ({info.church.length})</div>
          {info.church.length === 0 ? (
            <p className="text-[10px]" style={{ color: C.dim }}>Belum ada — tambahkan font yang sering dipakai pembicara.</p>
          ) : (
            <div className="flex flex-wrap gap-1">
              {info.church.map(f => (
                <span key={f.file} className="text-[10px] pl-1.5 rounded flex items-center gap-1" style={{ background: '#0f1117', border: `1px solid ${C.border}`, color: '#cbd5e1' }}
                  title={f.file}>
                  {f.name}
                  <button onClick={() => void remove(f.file)} className="px-1 rounded-r"
                    style={{ background: confirm === f.file ? '#b91c1c' : 'transparent', color: confirm === f.file ? '#fff' : '#f87171' }}>
                    {confirm === f.file ? 'Hapus?' : '✕'}
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {info && info.bundled.length > 0 && (
        <div>
          <div className="text-[10px] font-semibold mb-1" style={{ color: '#e2e8f0' }}>Font gratis bawaan ({info.bundled.length} keluarga)</div>
          <p className="text-[10px] leading-relaxed" style={{ color: C.dim }}>{info.bundled.join(' · ')}</p>
        </div>
      )}
    </div>
  )
}
