# EasyChurch Suite — Catatan Pengembangan

Aplikasi utama: `apps/easy-presenter` (Electron 33 + Next.js 14 + SQLite).

## Status branch (12 Des 2026)

| Branch | Isi | Status |
|---|---|---|
| `feature/arrangement-props` | Arrangement lagu, Props (logo / teks / Lower Third / Lower Third (2)), musik latar MP3/WAV, fix import PPTX Mandarin | Sudah di-push, installer `lt2music1`, belum masuk `main` |
| `feature/stage-display` | Stage display (TV mimbar): slide sekarang & berikutnya, jam, timer, pesan operator; Display 3 / Display 2 mode Stage / link browser | Sudah di-push, installer `stage1`, belum masuk `main` (dibuat dari `feature/arrangement-props`) |

Belum diuji: jendela Stage di monitor fisik dan lewat extender HDMI-over-LAN.

---

## Next develop

### 1. Browser Source (OBS / vMix)

**Tujuan:** OBS / vMix mengambil tampilan EasyChurch langsung lewat URL (Browser Source / Web Browser input), dengan latar transparan, tanpa kabel HDMI, capture card, atau chroma key.

**Yang sudah ada:**
- Opsi `props.on.browser` di Settings → Output, masih ditandai "soon" (`PropsOutput = 'browser'` di `src/components/settings/appSettings.ts`).
- Server remote di LAN (`electron/remote.ts`) dengan feed SSE dan kunci per peran. Pola halaman Stage (`electron/stagePage.ts`, `role: 'stage'`) bisa dipakai ulang.
- Halaman output `/output?display=N` memakai BroadcastChannel. Ini hanya jalan di jendela yang origin-nya sama, sehingga **tidak sampai ke OBS/vMix** (browser terpisah).

**Rencana:**
- Peran baru `browser` di server remote (kunci sendiri, hanya bisa membaca) dengan route `GET /browser?k=…&layer=…`.
- Feed live lewat SSE, dikirim dari operator lewat IPC seperti `stage:state`.
- Pilihan layer per URL, supaya tiap layer bisa jadi source sendiri di OBS:
  - `lyrics`: teks lirik/ayat saja di atas latar transparan (lower third / subtitle untuk livestream).
  - `full`: tampilan sama dengan Display 1 (background + teks).
  - `props`: logo / lower third / running text saja.
- Latar transparan (`background: transparent`). Animasi dibuat ringan, supaya CPU PC streaming tidak berat.
- Gambar dan font lewat proxy server remote, karena server Next hanya mendengar di 127.0.0.1.
- Settings → Output: bagian "Browser Source" berisi URL per layer + tombol Salin, resolusi (1920×1080), ukuran/posisi teks khusus browser, dan centang props.
- Modal 📱 Remote atau Settings: tampilkan URL `http://127.0.0.1:<port>/browser?...` (OBS di PC yang sama) dan URL LAN (OBS di PC lain).

**Cara tes:** OBS → Sources → Browser → URL layer `lyrics`, 1920×1080, centang "Shutdown source when not visible" **mati**. Go Live lagu: teks muncul di atas kamera tanpa chroma.

### 2. Output NDI

**Tujuan:** Display 1 / 2 (atau layer Browser Source) dikirim sebagai sumber NDI di jaringan, sehingga vMix / OBS (plugin DistroAV) / ATEM Mini Extreme ISO / TriCaster bisa menerimanya tanpa kabel HDMI.

**Yang sudah ada:**
- `ndi: { enabled, sourceName }` di `AppSettings`, masih disiapkan saja.
- Settings → Output → "NDI Output" masih dinonaktifkan ("Belum tersedia — butuh integrasi NDI SDK").
- Solusi sementara yang tertulis di Settings: NDI Tools → Screen Capture, atau OBS + plugin NDI.

**Rencana:**
- Native addon NDI SDK (mis. `grandiose` atau binding sendiri ke `Processing.NDI.Lib.x64.dll`) di proses main Electron.
- Sumber frame: jendela output offscreen (`BrowserWindow({ webPreferences: { offscreen: true } })`) memuat `/output?display=N`. Event `paint` memberi bitmap BGRA, yang lalu dikirim ke `NDIlib_send_send_video_v2`.
  - Opsi alpha: layer `lyrics` dengan latar transparan → NDI dengan alpha (key tanpa chroma di vMix / TriCaster).
- Settings: aktif/nonaktif per output, nama sumber (`EasyChurch Suite - Display 1`), resolusi/fps (1080p30 default; 720p untuk PC lemah), dan pilihan alpha.
- Audio video (opsional, tahap 2): kirim audio dari master player operator sebagai audio NDI.
- Installer: ikutkan NDI runtime DLL (cek lisensi NDI SDK untuk redistribusi), atau minta user memasang NDI Tools/Runtime.

**Risiko / perlu dicek:**
- Beban CPU/GPU di PC gereja yang spek rendah: offscreen render + konversi frame. Butuh batas fps dan resolusi, serta Mode Spek Rendah.
- Lisensi dan ukuran runtime NDI.
- Jaringan: NDI full bandwidth ±125 Mbps untuk 1080p. Pakai LAN gigabit, bukan Wi-Fi.

**Urutan yang disarankan:** Browser Source dulu (tanpa native addon, cepat dan langsung berguna untuk OBS/vMix), lalu NDI memakai halaman/layer yang sama sebagai sumber frame.
