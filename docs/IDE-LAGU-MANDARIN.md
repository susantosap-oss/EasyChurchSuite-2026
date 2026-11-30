# Lagu Mandarin (Ibadah Mandarin)

> Status: **keputusan sudah diambil, belum dikerjakan** — dibahas 2026-11-14, diputuskan 2026-11-30.

## Keputusan

1. **Offline-first.** Semua fitur inti jalan tanpa internet. Internet hanya opsional (tidak ada fitur wajib online).
2. **Tidak ada terjemahan otomatis** ID → Mandarin. Terjemahan mesin tidak bisa dinyanyikan (suku kata / melodi),
   dan banyak lagu sudah punya versi Mandarin resmi. Lirik disiapkan **tim Mandarin**.
3. **Sumber lagu: file PPT / Word** yang disiapkan tim Mandarin dengan format di bawah, lalu di-**import**.
4. **Database lagu Mandarin terpisah** dari database lagu Indonesia:
   - tab / library sendiri ("Lagu Mandarin"), pencarian tidak tercampur dengan lagu ID;
   - **"Hapus semua lagu" + import ulang lagu ID tidak menyentuh lagu Mandarin** (dan sebaliknya).
5. Lagu Mandarin masuk ke **jadwal (scene)** dan dioperasikan **seperti slide lagu** (bukan slide media):
   klik slide, ←/→ atau A/D, Live, Clear, background playlist, Font tab, Tap Tempo — semua sama.

## Tampilan per slide

```
        主啊，祢是我的力量          ← Mandarin (besar, utama)
     Zhǔ a, nǐ shì wǒ de lìliàng     ← Pinyin (kecil)
      Tuhan, Engkaulah kekuatanku    ← Indonesia (sedang, warna beda)
```

Tiap baris punya gaya sendiri (ukuran, warna, miring). Pinyin / Indonesia bisa disembunyikan per jadwal.

## Format file untuk tim Mandarin

Format yang **sudah dipakai tim Mandarin saat ini: Mandarin – Pinyin – Indonesia.** Tidak perlu diubah.

Aturan umum (berlaku untuk PPT dan Word):

- Baris berisi huruf Mandarin (汉字) = **baris Mandarin**.
- Baris **Pinyin** dikenali dengan mencocokkannya ke pinyin hasil hitungan dari baris Mandarin di atasnya
  (jadi tetap terbaca walau diketik **tanpa** tanda nada, mis. `zhu a ni shi wo de li liang`).
  Pinyin yang diketik tim **dipakai apa adanya** (sudah dikoreksi untuk 多音字);
  hanya baris yang tidak punya pinyin yang diisi otomatis.
- Baris huruf latin lainnya = **terjemahan Indonesia** (boleh kosong).
- Pemasangan: Mandarin ke-1 ↔ Pinyin ke-1 ↔ Indonesia ke-1, dst. — berlaku baik untuk susunan
  **per baris** (汉字 / pinyin / indo, 汉字 / pinyin / indo …) maupun **per blok**
  (semua 汉字, lalu semua pinyin, lalu semua indo).

### PowerPoint (.pptx)

- **1 file = 1 lagu**. Nama file = judul lagu (mis. `主啊祢是我的力量 - Tuhan Engkaulah Kekuatanku.pptx`).
- **1 slide PPT = 1 slide lagu.**
- Label bagian (opsional) di baris pertama slide: `Verse 1`, `Reff`, `Bridge`, `副歌`…

### Word (.docx)

- **Boleh banyak lagu dalam satu file.**
- Tiap lagu diawali baris `Judul: ...` (atau Heading 1).
- **Baris kosong = pindah slide.**
- Label bagian (opsional) di baris sendiri: `Verse 1`, `Reff`…

Contoh (Word):

```
Judul: 主啊祢是我的力量 / Tuhan Engkaulah Kekuatanku

Verse 1
主啊，祢是我的力量
Zhǔ a, nǐ shì wǒ de lìliàng
Tuhan, Engkaulah kekuatanku
祢是我的盼望
Nǐ shì wǒ de pànwàng
Engkaulah harapanku

Reff
...
```

## Catatan teknis

- **Font Mandarin:** Windows 10/11 sudah menyertakan **Microsoft YaHei** — tidak perlu install apa pun di PC gereja.
- **Pinyin:** utamakan pinyin dari file tim. `pinyin-pro` (offline, ~300 KB) dipakai untuk
  (a) mengenali baris pinyin dan (b) mengisi baris yang belum ada pinyinnya — tetap bisa dikoreksi di pratinjau.
- **Data:** tabel terpisah (mis. `songs_zh` + `songs_zh_slides` dengan kolom `hanzi`, `pinyin`, `indonesian`),
  sehingga clear/re-import lagu ID aman.
- **Import:** parser .pptx / .docx lokal (offline), lalu layar **pratinjau** sebelum disimpan
  (cek pasangan baris, perbaiki pinyin) — tidak ada perbaikan massal tanpa dilihat.
- **Pindah PC:** ekspor/impor database lagu Mandarin ke satu file (flashdisk) dari laptop ke PC gereja.
- **Ringan:** tidak ada model AI / terjemahan offline (ratusan MB, lambat di PC gereja yang lemah).

## Livestream / ATEM (diputuskan 2026-11-30)

Format sama dengan proyektor (汉字 + Pinyin + Indonesia), hanya posisinya di bawah — diatur lewat
Settings → teks Display 2 / subtitle Chroma yang sudah ada. Pengaturan itu mengganti font, ukuran (= ukuran 汉字)
dan posisi; pilihan baris 中文 (pinyin/indo, % ukuran, warna) tetap ikut dari lagu.

## Status

- Contoh file tim (PPT, 1 baris lirik per slide, 汉字/pinyin/indo dipisah Shift+Enter) terbaca benar.
- Sudah dibuat (commit 4215f4b) — trial di ibadah Minggu 2026-12-06.
- Belum: ekspor/impor database lagu Mandarin ke file (flashdisk) untuk pindah PC; editor lirik 3 baris.
