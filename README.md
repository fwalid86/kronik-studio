# Kronik Studio — Pembuat Komik Bergerak

## Menjalankan Secara Lokal

**Prasyarat:** Node.js (disarankan v20+).

1. Install dependensi:
   `npm install` (atau `bun install`)
2. Salin `.env.example` menjadi `.env.local`, lalu isi kunci yang diperlukan:
   - `GEMINI_API_KEY` — **wajib** untuk penulis naskah AI, Gemini TTS, dan Gemini Image.
   - `OPENAI_API_KEY` — opsional, untuk OpenAI TTS & DALL-E 3.
   - `ELEVENLABS_API_KEY` — opsional, untuk ElevenLabs TTS.
   - `APP_URL` — opsional.
3. Jalankan aplikasi:
   `npm run dev`

## Fitur AI

- **Buat proyek dengan AI** (Manajer Proyek → "Buat Naskah Multi-Adegan AI"): AI menulis naskah adegan, narasi TTS, caption subtitle, deskripsi visual, suasana, transisi, kamera, vignette, dan cue subtitle. Setelah proyek dibuat, aplikasi otomatis menghasilkan audio TTS dan ilustrasi komik per adegan.
- Provider yang tersedia (gratis): Edge Neural TTS (tanpa kuota) dan Flux Comic Generator (tanpa kuota). Provider berbayar memerlukan kunci API di atas.
- **Rotasi kunci API:** setiap variabel kunci (mis. `GEMINI_API_KEY`) dapat berisi banyak kunci yang dipisahkan koma/spasi/baris baru, atau gunakan `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`, ... Jika satu kunci terkena limit (429/quota), aplikasi otomatis mencoba kunci berikutnya. Jumlah kunci aktif ditampilkan di Manajer Proyek.
- Status konfigurasi provider dapat dilihat di Manajer Proyek (peringatan muncul jika AI penulis belum dikonfigurasi).
