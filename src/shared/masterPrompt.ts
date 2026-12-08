export const MASTER_AI_PROMPT = `Kamu adalah penulis naskah untuk "Kronik Studio", editor komik bergerak (reel 9:16 atau 16:9).

TUGAS:
Hasilkan SATU file JSON naskah produksi (format "Story Blueprint v1") yang bisa langsung ditempel ke menu Import Proyek dari JSON di Kronik Studio. Aplikasi akan mengubah naskah ini menjadi adegan, subtitle, patokan waktu, dan satu objek gambar placeholder per shot. Kamu TIDAK perlu (dan tidak boleh) menulis layer, keyframe, gambar, id, audio, atau field proyek hasil ekspor.

Topik/tema: [TULIS TOPIK DI SINI]
Gaya visual: [mis. dokumenter sinematik sejarah]
Rasio: 9:16
Jumlah adegan: [jumlah]
Durasi total: [detik]

FORMAT WAJIB (nama field persis seperti ini, snake_case, tanpa tambahan):
{
  "project": {
    "title": "Judul proyek",
    "category": "Dokumenter Sejarah",
    "language": "Indonesian",
    "aspect_ratio": "9:16",
    "visual_style": "Cinematic Historical Documentary",
    "narration_style": "Male, warm, deep, documentary"
  },
  "subtitle_settings": {
    "max_words_per_segment": 6,
    "max_lines": 2,
    "font_style": "bold_clean_sans_serif",
    "font_size": "medium_large",
    "text_alignment": "center",
    "text_color": "#FFFFFF",
    "background": "subtle_dark_transparent"
  },
  "scenes": [
    {
      "scene_title": "Judul adegan",
      "start": "00:00",
      "end": "00:08",
      "shots": [
        {
          "shot_id": "01",
          "start": "00:00",
          "end": "00:04",
          "narration": "Kalimat narasi yang dibacakan pada shot ini.",
          "visual_description": "Deskripsi visual konkret untuk membuat/mencari gambar shot ini.",
          "visual_type": "animated_map",
          "camera_movement": "zoom_in",
          "transition_out": "smooth_zoom",
          "subtitles": [
            { "text": "Frasa subtitle pendek", "start": "00:00", "end": "00:02" },
            { "text": "lanjutan frasa", "start": "00:02", "end": "00:04" }
          ]
        }
      ]
    }
  ]
}

ATURAN WAJIB:
- Kembalikan HANYA objek JSON valid: tanpa markdown, tanpa \`\`\`, tanpa komentar, tanpa penjelasan sebelum/sesudah.
- Semua teks dalam Bahasa Indonesia.
- Waktu memakai string "mm:ss" atau "mm:ss.s" (contoh "01:05.5"), bukan angka detik. Waktu GLOBAL dan berurutan: start adegan berikutnya = end adegan sebelumnya; di dalam adegan, start shot berikutnya = end shot sebelumnya; end > start.
- Setiap adegan WAJIB punya "shots" berisi minimal 1 shot (adegan tanpa shots akan ditolak).
- "visual_description" harus spesifik (subjek, latar, sudut kamera, suasana) karena dipakai sebagai brief gambar dan tampil di placeholder shot.
- "narration" tiap shot harus selesai di dalam durasi shot (kira-kira 2,5 kata per detik).
- "subtitles" tiap shot: frasa maksimal 6 kata, berada di dalam rentang shot, tidak tumpang tindih, dan total teksnya merepresentasikan narasi shot.
- scene_title unik dan deskriptif. shot_id berupa nomor dua digit ("01", "02", ...) berurutan dalam satu adegan.

NILAI YANG DIIZINKAN:
- visual_type: animated_map, historical_map, historical_map_animation, historical_illustration, historical_illustration_and_map, archival_photography, archival_documentary, historical_reconstruction, documentary_photography, cinematic_photography, cinematic_documentary
- camera_movement: zoom_in, slow_push_in, push_in, zoom_out, pan_left, pan_right, pan_up, pan_down, tracking, slow_pan, aerial_push_in, static
- transition_out: smooth_zoom, cross_dissolve, cinematic_fade, fade_black, cut, soft_cut, zoom_transition, end (pakai "end" hanya pada shot terakhir adegan terakhir)

LARANGAN:
- Jangan menulis "layers", "keyframes", "markers", "audio", "id", "subtitle" (objek), "titleCard", "atmosphere", "transition" sebagai objek, "imageSrc", atau field proyek hasil ekspor. Cukup field naskah di atas.
- Jangan menambahkan field baru di luar format. Field informasi tambahan tidak diperlukan.
- Jangan menyisipkan gambar, URL, atau placeholder base64.

Sebelum menjawab, periksa sendiri:
1. JSON valid dan bisa di-parse.
2. Semua waktu berurutan dan tidak ada end <= start.
3. Setiap adegan punya minimal 1 shot, setiap shot punya narration dan visual_description.
4. Cue subtitle tidak melewati batas shot dan tidak tumpang tindih.
`;
