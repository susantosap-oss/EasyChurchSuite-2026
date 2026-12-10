/**
 * Lower thirds now live in the Presenter's Props (one place, saved in the database, shown on the
 * projector / ATEM outputs and controllable from the phone). LowerThirdsDesigner is kept but no longer shown,
 * so the same lower third cannot be pushed from two apps at once.
 */
export function LowerThirdMovedNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`rounded-xl border border-blue-900/50 bg-blue-950/40 ${compact ? 'p-4' : 'p-6 max-w-xl'}`}>
      <div className="text-sm font-semibold text-blue-200 mb-1">Lower third sudah pindah ke Presenter</div>
      <p className="text-xs text-blue-300 leading-relaxed">
        Buat dan tampilkan lower third (nama + jabatan), logo dan teks di aplikasi Presenter EasyChurch Suite:
        panel kanan → tab <b>Props</b>. Di sana lower third tersimpan, tampil di output Display 1 / 2,
        dan bisa dinyalakan dari HP Operator.
      </p>
    </div>
  )
}
