# Rencana Pengembangan Kronik Studio

Dokumen ini mencatat saran fitur, perbaikan, dan peningkatan yang sudah dieksekusi
maupun yang masih menjadi backlog. Status diperbarui setiap batch pekerjaan.

Legenda: `[x]` selesai · `[ ]` belum dikerjakan

## Batch 1 — Transisi & alur kerja

- [x] **Pratinjau transisi**: tombol “Pratinjau Transisi” di panel Transisi Antar Adegan.
      Memutar beberapa frame sebelum batas adegan sehingga transisi bisa dinilai tanpa
      memutar seluruh adegan.
- [x] **Ekspor subtitle SRT**: tombol di header menghasilkan file `.srt` dari subtitle
      otomatis maupun cue manual, memakai timing timeline project.
- [x] **Drag-reorder adegan**: kartu adegan di sidebar bisa diseret untuk mengubah urutan.
- [x] **Checklist pra-render + perbaiki otomatis**: pemeriksaan menambah deteksi adegan
      tanpa gambar; tombol “Perbaiki Otomatis” mengisi subtitle dari narasi, menyamakan
      durasi dengan durasi audio, membuat cue manual, dan mengisi title tag.
- [x] **Normalisasi loudness render**: audio hasil render dinormalisasi ke target
      -14 LUFS (TP -1.5 dB, LRA 11) agar volume konsisten antar video.

## Batch 2 — Prioritas cepat

- [x] **Zona transisi di timeline**: blok kuning di awal ruler timeline menunjukkan
      durasi transisi adegan aktif; tarik blok/tepinya untuk mengubah durasi
      (0,2–2,5 dtk) tanpa membuka panel kanan.
- [x] **Progres render per tahap**: job render sekarang punya `stage`
      (menyiapkan → render frame → encoding), label tahap, estimasi sisa waktu (ETA),
      tombol “Buka Folder Hasil”, unduhan log FFmpeg (`/api/render/:id/log`), dan
      benchmark durasi tiap tahap di modal render.
- [x] **Cache TTS berbasis hash**: kunci SHA-256 dari provider + suara + teks +
      style prompt (`server/ttsCache.ts`), dipakai ulang sebelum memanggil TTS
      sehingga teks yang sama tidak disintesis dua kali.
- [x] **Drag-reorder layer + align/distribute**: kartu layer bisa diseret untuk
      mengubah urutan; tombol Rata Kiri/Tengah/Kanan/Atas/Tengah-Y/Bawah serta
      Sebar X/Y mengatur posisi semua layer pada keyframe waktu aktif.

## Batch 3 — Fitur baru

- [x] **Ekspor subtitle `.vtt`**: tombol VTT di header, memakai cue yang sama dengan SRT.
- [x] **Audio ducking otomatis**: opsi “Ducking BGM Otomatis” + kekuatan 2–20×;
      render memakai `sidechaincompress` dari mix narasi sehingga BGM turun saat
      narasi berbunyi (FFmpeg, `server/renderVideo.ts`).
- [x] **Multi-rasio dari satu project**: pilihan rasio output 9:16, 1:1, dan 16:9 di
      modal render; server merender ulang dengan reframe cover otomatis dan nama file
      mengikuti rasio output.
- [x] **Simpan project sebagai template** pribadi: bagian “Template Saya” di Manajer
      Proyek (simpan project aktif, pakai template, hapus). Disimpan di
      `data/templates.json` lewat `/api/templates`.
- [x] **Pustaka aset pintar**: pencarian nama/folder/tag, filter favorit, folder
      (termasuk folder baru), edit tag per aset, ingat folder terakhir, unggah
      beberapa file sekaligus; metadata di `data/asset-meta.json`.
- [x] **AI assistant yang mengeksekusi perintah** lewat actions/tool-calling, ditambah
      aksi massal `update_all_scenes` (mis. “percepat semua adegan jadi 5 detik”,
      “ganti semua transisi ke Pan Kamera”).
- [x] **Preset kamera Ken Burns + editor easing visual**: pilihan preset gerak kamera
      per layer dengan slider intensitas, serta editor kurva bezier (4 kontrol + grafik
      kurva + preset Linear/Ease/Ease In-Out/Snap) pada keyframe ber-easing bezier.
- [x] **Copy/paste cue subtitle dan keyframe antar adegan**, ripple delete cue
      (cue sesudahnya rapat otomatis), plus tombol salin/tempel keyframe antar layer.

## Batch 4 — UX & performa

- [x] **Panel inspector responsif**: tab 5 bagian dapat digulir horizontal pada layar
      sempit (tidak lagi terpotong).
- [x] **Virtualisasi daftar**: kartu adegan memakai `content-visibility: auto` +
      `contain-intrinsic-size` sehingga project dengan banyak adegan tetap ringan.
- [x] **Benchmark render** per tahap: durasi persiapan, render frame, dan encoding
      dicatat di job render dan ditampilkan setelah render selesai.

## Catatan verifikasi

- `bun run lint` (tsc --noEmit) dan `bun run build` (vite build) lulus.
- Rantai filter FFmpeg untuk ducking diuji terpisah dengan input sintetis.
- Render penuh ber-audio dan interaksi drag di browser tetap perlu dicoba manual
  pada project nyata (lihat bagian “Belum diverifikasi” di ringkasan pekerjaan).
