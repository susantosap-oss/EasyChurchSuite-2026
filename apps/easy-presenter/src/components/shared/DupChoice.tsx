'use client'

/** What to do with an imported song whose title is already in the library */
export type DupMode = 'skip' | 'replace'

/** Two-button switch: Lewati (keep the old song) / Timpa (replace its lyrics) */
export function DupToggle({ value, onChange }: { value: DupMode; onChange: (v: DupMode) => void }) {
  const btn = (mode: DupMode, label: string, title: string) => {
    const on = value === mode
    return (
      <button
        onClick={e => { e.stopPropagation(); onChange(mode) }}
        title={title}
        className="px-2 py-0.5 text-[10px] font-semibold"
        style={{
          background: on ? (mode === 'replace' ? '#7c2d12' : '#1e3a5f') : 'transparent',
          color:      on ? (mode === 'replace' ? '#fed7aa' : '#bfdbfe') : '#64748b',
        }}
      >{label}</button>
    )
  }
  return (
    <div className="flex flex-shrink-0 rounded overflow-hidden" style={{ border: '1px solid #2a3347' }}>
      {btn('skip', 'Lewati', 'Lagu lama tetap, yang ini tidak diimport')}
      {btn('replace', 'Timpa', 'Lirik lagu lama diganti dengan yang ini (background / animasi tersimpan tetap)')}
    </div>
  )
}

/** "N judul sudah ada" header with Lewati semua / Timpa semua */
export function DupBulkBar({ count, replaceCount, onAll }: { count: number; replaceCount: number; onAll: (v: DupMode) => void }) {
  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ background: '#2a1800', border: '1px solid #78350f' }}>
      <p className="flex-1 text-[11px]" style={{ color: '#fed7aa' }}>
        ⚠ <b>{count}</b> lagu judulnya sudah ada di Pustaka — pilih per lagu: <b>Lewati</b> atau <b>Timpa</b>
        {replaceCount > 0 && <span style={{ color: '#fdba74' }}> · {replaceCount} akan ditimpa</span>}
      </p>
      <button onClick={() => onAll('skip')} className="px-2 py-1 rounded text-[10px] font-semibold flex-shrink-0"
        style={{ background: '#1e3a5f', color: '#bfdbfe' }}>Lewati semua</button>
      <button onClick={() => onAll('replace')} className="px-2 py-1 rounded text-[10px] font-semibold flex-shrink-0"
        style={{ background: '#7c2d12', color: '#fed7aa' }}>Timpa semua</button>
    </div>
  )
}
