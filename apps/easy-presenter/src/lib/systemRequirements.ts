// PC specifications shown in Settings → 💻 Spesifikasi PC. Same numbers as docs/SYSTEM_REQUIREMENTS.md —
// change both. Updated 2026-12-20 (Stage / Display 3, Props, background music, phone remote, Slide Show PowerPoint).

export interface SpecRow { label: string; min: string; rec: string }

export const SPEC_USAGE = {
  min: '1 output (proyektor): lirik, Alkitab, PDF, video ≤ 1080p',
  rec: '2–3 output (proyektor + livestream / ATEM + Stage), Slide Show PowerPoint, video & background bergerak, remote HP',
}

export const SPEC_ROWS: SpecRow[] = [
  { label: 'Windows',      min: 'Windows 10 64-bit (22H2)',                          rec: 'Windows 11 64-bit' },
  { label: 'Prosesor',     min: 'Intel Core i3 gen 7 / AMD Ryzen 3 2200U (2 core / 4 thread)', rec: 'Intel Core i5 gen 10+ / AMD Ryzen 5 4500U+ (4 core / 8 thread)' },
  { label: 'RAM',          min: '8 GB',                                              rec: '16 GB' },
  { label: 'Grafis',       min: 'Intel HD / UHD 620, AMD Vega 3 (DirectX 12)',       rec: 'Intel Iris Xe / UHD 730, AMD Radeon Vega 7+' },
  { label: 'Penyimpanan',  min: 'SSD, 10 GB kosong',                                 rec: 'SSD 256 GB+, 30 GB kosong' },
  { label: 'Layar operator', min: '1366 × 768',                                      rec: '1920 × 1080' },
  { label: 'Output',       min: '1× HDMI / DisplayPort / VGA',                       rec: '2–3× output (cek GPU mendukung 3 layar untuk Stage)' },
  { label: 'Office',       min: '— (presentasi diupload sebagai PDF)',               rec: 'Microsoft PowerPoint 2016 / 2019 / 2021 / 365 (PPTX → PDF + Slide Show PowerPoint)' },
  { label: 'Jaringan',     min: '—',                                                 rec: 'Wi-Fi / LAN yang sama untuk remote HP & Stage di browser' },
]

export const SPEC_NOTES = [
  'RAM 4 GB tidak didukung: Windows sendiri sudah ±2,5 GB.',
  'Semua fitur bersamaan (3 output + video + Slide Show PowerPoint) memakai ±6,5–8 GB RAM — karena itu disarankan 16 GB.',
  'Tanpa PowerPoint: WPS Office atau LibreOffice tetap bisa mengubah PPTX ke PDF, tapi Slide Show PowerPoint (animasi per klik) butuh Microsoft PowerPoint.',
]

export const SPEC_TIPS = [
  'PC spek rendah: aktifkan Settings → Performa → Mode PC Spek Rendah.',
  'Video maksimum 720p / 6 Mbps / 30 fps di PC lemah.',
  'Background gambar / solid lebih ringan dari background video (setiap layar men-decode videonya sendiri).',
  'Matikan Display 2 / Stage bila tidak dipakai.',
  'Output berkedip / hitam di GPU lama: matikan Hardware acceleration (Performa), lalu restart.',
  'Selama ibadah: tutup browser / aplikasi lain, power plan "High performance", laptop dicolok charger.',
]

/** Minimum checks for "PC ini" */
export const MIN_RAM_GB = 8
export const REC_RAM_GB = 16
export const MIN_THREADS = 4
