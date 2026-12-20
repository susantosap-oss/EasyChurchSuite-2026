'use client'

import { useEffect, useState } from 'react'
import { SPEC_USAGE, SPEC_ROWS, SPEC_NOTES, SPEC_TIPS, MIN_RAM_GB, REC_RAM_GB, MIN_THREADS } from '@/lib/systemRequirements'

const C = { border: '#2a3347', card: '#161b27', muted: '#94a3b8', dim: '#64748b' }

type SysInfo = { cpu: string; threads: number; ramGB: number; os: string; build: string; arch: string; displays: number }

function Box({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl p-3 space-y-2.5" style={{ background: C.card, border: `1px solid ${C.border}` }}>
      <div>
        <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: '#ffffff' }}>{title}</p>
        {note && <p className="text-[10px] mt-0.5" style={{ color: C.dim }}>{note}</p>}
      </div>
      {children}
    </div>
  )
}

/** Settings → 💻 Spesifikasi PC: minimum / recommended, and this PC next to them */
export function SpecTab() {
  const [sys, setSys] = useState<SysInfo | null>(null)
  useEffect(() => { window.electronAPI?.systemInfo?.().then(setSys).catch(() => {}) }, [])

  // Windows 11 reports build 10.0.22000+
  const build = sys ? parseInt(sys.build.split('.')[2] ?? '0', 10) : 0
  const winName = sys ? (/windows/i.test(sys.os) ? sys.os.replace(/Windows 10/, build >= 22000 ? 'Windows 11' : 'Windows 10') : sys.os) : ''
  const checks = sys ? [
    { label: 'RAM', value: `${sys.ramGB} GB`,
      ok: sys.ramGB >= MIN_RAM_GB - 0.5, good: sys.ramGB >= REC_RAM_GB - 0.5,
      hint: sys.ramGB < MIN_RAM_GB - 0.5 ? `di bawah minimum ${MIN_RAM_GB} GB` : sys.ramGB < REC_RAM_GB - 0.5 ? `cukup untuk 1 output — ${REC_RAM_GB} GB disarankan bila semua fitur dipakai` : 'sesuai saran' },
    { label: 'Prosesor', value: `${sys.cpu} (${sys.threads} thread)`,
      ok: sys.threads >= MIN_THREADS, good: sys.threads >= 8,
      hint: sys.threads < MIN_THREADS ? `kurang dari ${MIN_THREADS} thread` : sys.threads < 8 ? 'memenuhi minimum' : 'sesuai saran' },
    { label: 'Windows', value: `${winName} (${sys.arch})`,
      ok: sys.arch === 'x64' && build >= 19045, good: build >= 22000,
      hint: sys.arch !== 'x64' ? 'butuh 64-bit' : build < 19045 ? 'perbarui ke Windows 10 22H2 atau Windows 11' : build >= 22000 ? 'sesuai saran' : 'memenuhi minimum' },
    { label: 'Layar terpasang', value: String(sys.displays),
      ok: true, good: sys.displays >= 2,
      hint: sys.displays < 2 ? 'hanya layar operator — colok proyektor untuk output' : 'operator + output' },
  ] : []

  return (
    <>
      <Box title="PC ini" note="Dibaca dari PC yang sedang menjalankan EasyChurch Suite.">
        {!sys ? (
          <p className="text-[11px]" style={{ color: C.dim }}>Info PC tersedia di aplikasi desktop.</p>
        ) : (
          <div className="space-y-1">
            {checks.map(c => (
              <div key={c.label} className="flex items-start gap-2 text-[12px]">
                <span className="w-4 flex-shrink-0">{!c.ok ? '❌' : c.good ? '✅' : '🟡'}</span>
                <span className="w-32 flex-shrink-0" style={{ color: C.muted }}>{c.label}</span>
                <span className="flex-1" style={{ color: '#e2e8f0' }}>
                  {c.value} <span className="text-[10px]" style={{ color: !c.ok ? '#fca5a5' : C.dim }}>— {c.hint}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </Box>

      <Box title="Spesifikasi PC" note="Untuk PC operator yang menjalankan ibadah.">
        <table className="w-full text-[11px] border-collapse">
          <thead>
            <tr style={{ color: '#ffffff' }}>
              <th className="text-left py-1.5 pr-2 w-28" />
              <th className="text-left py-1.5 pr-2">Minimum</th>
              <th className="text-left py-1.5">Disarankan</th>
            </tr>
          </thead>
          <tbody>
            <tr style={{ borderTop: `1px solid ${C.border}` }}>
              <td className="py-1.5 pr-2 align-top" style={{ color: C.muted }}>Pemakaian</td>
              <td className="py-1.5 pr-2 align-top" style={{ color: '#e2e8f0' }}>{SPEC_USAGE.min}</td>
              <td className="py-1.5 align-top" style={{ color: '#e2e8f0' }}>{SPEC_USAGE.rec}</td>
            </tr>
            {SPEC_ROWS.map(r => (
              <tr key={r.label} style={{ borderTop: `1px solid ${C.border}` }}>
                <td className="py-1.5 pr-2 align-top" style={{ color: C.muted }}>{r.label}</td>
                <td className="py-1.5 pr-2 align-top" style={{ color: '#e2e8f0', fontWeight: r.label === 'RAM' ? 700 : 400 }}>{r.min}</td>
                <td className="py-1.5 align-top" style={{ color: '#86efac', fontWeight: r.label === 'RAM' ? 700 : 400 }}>{r.rec}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="text-[10px] list-disc pl-5 space-y-0.5" style={{ color: C.muted }}>
          {SPEC_NOTES.map(n => <li key={n}>{n}</li>)}
        </ul>
      </Box>

      <Box title="Tips PC spek rendah">
        <ul className="text-[11px] list-disc pl-5 space-y-0.5" style={{ color: '#e2e8f0' }}>
          {SPEC_TIPS.map(t => <li key={t}>{t}</li>)}
        </ul>
      </Box>
    </>
  )
}
