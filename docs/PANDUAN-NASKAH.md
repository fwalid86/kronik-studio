# Panduan Naskah Kronik (Story Blueprint v1)

Panduan ini menjelaskan format JSON **naskah produksi** yang bisa langsung diimpor ke Kronik Studio.
Satu naskah menghasilkan satu proyek: setiap `scenes[]` menjadi satu adegan, setiap `shots[]`
menjadi patokan waktu (marker) sekaligus objek gambar placeholder, dan setiap `subtitles[]`
menjadi cue subtitle manual.

## Cara memakai

1. Buka **Import Proyek dari JSON**.
2. Tempel naskah (atau pilih file `.json`).
3. Klik **Import dari Teks**. Kronik Studio mendeteksi `scenes[].shots` dan mengubahnya otomatis;
   JSON proyek hasil ekspor tetap diimpor seperti biasa.

Contoh siap tempel: [`docs/contoh-naskah.json`](./contoh-naskah.json).

Naskah tidak langsung membuat gambar AI atau TTS. Setiap shot hanya dibuatkan **objek gambar
placeholder** bawaan agar tiap shot punya slot gambar sendiri; ganti isinya lewat panel Layer
atau tombol generate yang sudah ada per adegan. Deskripsi visual tetap tersimpan di data shot.

## Skema minimal

```json
{
  "project": {
    "title": "Judul Proyek",
    "category": "Dokumenter Sejarah",
    "aspect_ratio": "9:16",
    "visual_style": "Cinematic Historical Documentary",
    "narration_style": "Male, warm, deep, documentary"
  },
  "subtitle_settings": {
    "max_words_per_segment": 6,
    "font_style": "bold_clean_sans_serif",
    "font_size": "medium_large",
    "text_alignment": "center",
    "text_color": "#FFFFFF",
    "background": "subtle_dark_transparent"
  },
  "scenes": [
    {
      "scene_title": "Mengenal Papua",
      "start": "00:00",
      "end": "00:10",
      "shots": [
        {
          "shot_id": "01",
          "start": "00:00",
          "end": "00:05",
          "narration": "Jauh di ujung timur Nusantara...",
          "visual_description": "Peta Indonesia, kamera mendekat ke Pulau Papua.",
          "visual_type": "animated_map",
          "camera_movement": "zoom_in",
          "transition_out": "smooth_zoom",
          "subtitles": [
            { "text": "Jauh di ujung timur", "start": "00:00", "end": "00:02" },
            { "text": "Nusantara...", "start": "00:02", "end": "00:05" }
          ]
        },
        {
          "shot_id": "02",
          "start": "00:05",
          "end": "00:10",
          "narration": "Terdapat sebuah tanah yang menyimpan sejarah luar biasa. Namanya Papua.",
          "visual_description": "Panorama pegunungan dan hutan tropis Papua, judul PAPUA.",
          "visual_type": "cinematic_photography",
          "camera_movement": "aerial_push_in",
          "transition_out": "cinematic_fade",
          "subtitles": [
            { "text": "Tanah yang menyimpan", "start": "00:05", "end": "00:07" },
            { "text": "sejarah luar biasa.", "start": "00:07", "end": "00:09" },
            { "text": "Namanya PAPUA.", "start": "00:09", "end": "00:10" }
          ]
        }
      ]
    }
  ]
}
```

## Aturan penulisan

### Adegan (`scenes[]`)

| Field | Wajib | Keterangan |
|---|---|---|
| `scene_title` | ya | Judul adegan. Kosong → "Adegan N". |
| `start` / `end` | disarankan | Waktu **global** `mm:ss` atau `mm:ss.s`. Boleh juga `duration` (detik). |
| `shots[]` | ya | Minimal satu shot. Tanpa shot, adegan tidak terbentuk. |

Durasi adegan = `end - start`. Jika `end` tidak ada, dipakai `duration`, lalu akhir shot terakhir,
lalu 7 detik. Waktu shot selalu dikonversi ke waktu lokal adegan (dikurangi `start` adegan).

### Shot (`shots[]`)

| Field | Wajib | Keterangan |
|---|---|---|
| `shot_id` | disarankan | Dipakai di label patokan, mis. "Shot 03 · Rekonstruksi sejarah". |
| `start` / `end` | ya | Waktu global. Boleh `duration` saja. |
| `narration` | ya | Narasi yang dibacakan; digabung menjadi `narrationText` adegan. |
| `visual_description` | ya | Disimpan sebagai rencana shot untuk prompt gambar. |
| `visual_type` | tidak | Menentukan label patokan dan suasana adegan. |
| `camera_movement` | tidak | Menentukan preset gerak kamera adegan. |
| `transition_out` | tidak | Transisi keluar adegan (diambil dari shot terakhir). |
| `subtitles[]` | tidak | Frasa subtitle; jika kosong, cue dibuat otomatis dari narasi. |

### Placeholder objek gambar

- Satu objek gambar dibuat untuk **setiap shot**, dengan nama `Shot <id> · <jenis visual>`.
- Objek memakai gambar SVG bawaan (bukan file media) dan ditampilkan `contain` agar tidak menutupi seluruh frame.
- Rentang tampilnya mengikuti shot: `visibleFromSec` = awal shot, `visibleToSec` = akhir shot
  (shot terakhir bertahan sampai akhir adegan).
- Placeholder memuat nomor shot, jenis visual, dan `visual_description`, jadi urutan shot tetap terbaca
  di kanvas.
- Ganti gambar lewat panel Layer (ganti media) atau generate AI per adegan. Menghapus placeholder
  tidak memengaruhi marker maupun subtitle.

### Patokan waktu (marker)

- Satu marker dibuat di **awal setiap shot**, kecuali shot yang mulai tepat di detik 0 adegan.
- Marker bersifat lokal per adegan dan otomatis bisa di-snap di timeline.
- Label: `Shot <id> · <jenis visual>`, warna mengikuti siklus 5 warna Kronik.
- Marker dengan jarak < 0,02 detik dari tepi adegan dilewati agar tidak menumpuk.

Contoh: adegan 00:10–00:27 dengan shot di 10, 15, 19, 23 menghasilkan marker di 5, 9, dan 13 detik.

### Subtitle (`subtitle_settings` + `shots[].subtitles[]`)

- Cue disimpan **lokal per adegan** dan `timelineMode` diset `manual`.
- Waktu cue di luar durasi adegan dipotong; cue kosong dibuang; durasi minimum 0,1 detik.
- Tanpa `subtitles[]`, narasi tiap shot dipotong menjadi cue maksimal
  `max_words_per_segment` kata dan disebar proporsional sepanjang shot.
- Cue tidak boleh tumpang tindih kalau ingin tampil bersih; Kronik menampilkan cue pertama yang aktif.

| `subtitle_settings` | Dipetakan ke |
|---|---|
| `max_words_per_segment` | `maxWordsPerLine` (default 6) |
| `font_style` | `fontFamily` + `bold` |
| `font_size` | `small`=18, `medium`=24, `large`=28 |
| `text_alignment` | `textAlign` |
| `text_color` | `textColor` |
| `background` | `bgColor` hitam + `bgOpacity` 0,45–0,6 |

### Kamera, transisi, suasana

| `camera_movement` | Preset |
|---|---|
| `*zoom_out*` | `ken-zoom-out` |
| `pan_left`, `pan_to_map` | `pan-left` |
| `pan_right`, `*tracking*`, `slow_pan`, `archival_pan` | `pan-right` |
| `pan_up` | `pan-up` |
| `*zoom*`, `*push*`, `aerial*`, `*montage*` | `ken-zoom-in` |
| lainnya | `none` |

| `transition_out` | Transisi |
|---|---|
| `end`, kosong | `none` |
| `cross_dissolve` | `dissolve` 0,6 dtk |
| `*fade*`, `*dissolve*`, `document_transition` | `fade-black` 0,6 dtk |
| `*zoom*`, `*morph*`, `map_transition` | `zoom` 0,5 dtk |
| `*cut*` | `dissolve` 0,35 dtk |

Suasana: `*map*` → `none`, `*cinematic*` → `sunbeams`, lainnya → `dust`.

## Field yang diabaikan

Field berikut boleh tetap ada di naskah, tetapi tidak dipakai Kronik Studio:
`resolution`, `shot_count`, `scene_count`, `total_duration_seconds` (hanya informasi),
`highlight_keywords`, `highlight_color`, `animation_in`, `animation_out`, `max_lines`,
`outline`, `position`, dan `production_notes`.

## Checklist sebelum impor

- [ ] Setiap scene punya minimal satu shot dengan `start` dan `end`.
- [ ] Waktu memakai `mm:ss` atau `mm:ss.s`, tidak ada yang terbalik (`end` > `start`).
- [ ] Narasi tiap shot selesai dalam durasi shot; jika tidak, aktifkan auto-fit durasi adegan.
- [ ] Frasa subtitle maksimal 6 kata dan tidak melewati batas shot.
- [ ] Total durasi adegan sama dengan durasi video yang diinginkan.
