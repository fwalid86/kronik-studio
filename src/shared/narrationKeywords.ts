/**
 * Helper untuk mengekstrak kata kunci pencarian visual/berita yang konkret
 * langsung dari pecahan narasi (shot.narration atau cue.text) setelah pemecahan narasi.
 */

const NARRATION_STOPWORDS = new Set([
  // Indonesia - kata tugas, penghubung, pronomina, kata kerja umum
  'yang', 'dan', 'atau', 'serta', 'dengan', 'tanpa', 'untuk', 'bagi', 'demi', 'dari', 'pada',
  'dalam', 'akan', 'telah', 'sudah', 'sedang', 'pernah', 'masih', 'belum', 'tidak', 'bukan',
  'jangan', 'harus', 'wajib', 'bisa', 'dapat', 'mampu', 'mau', 'ingin', 'perlu', 'boleh',
  'ini', 'itu', 'tersebut', 'tertentu', 'adalah', 'ialah', 'merupakan', 'menjadi', 'jadi',
  'sebagai', 'seperti', 'laksana', 'bagaikan', 'antara', 'hingga', 'sampai', 'sejak', 'selama',
  'ketika', 'saat', 'waktu', 'kala', 'sebelum', 'sesudah', 'setelah', 'lalu', 'kemudian',
  'akhirnya', 'mulai', 'awal', 'kini', 'sekarang', 'nanti', 'kemarin', 'hari', 'tahun', 'bulan',
  'sangat', 'lebih', 'paling', 'amat', 'terlalu', 'cukup', 'hanya', 'saja', 'juga', 'pun',
  'lagi', 'kembali', 'terus', 'selalu', 'sering', 'jarang', 'perlu', 'banyak', 'sedikit',
  'semua', 'seluruh', 'setiap', 'tiap', 'para', 'kaum', 'beberapa', 'salah', 'satu', 'dua',
  'tiga', 'empat', 'lima', 'pertama', 'kedua', 'ketiga', 'lain', 'lainnya', 'sendiri',
  'kami', 'kita', 'mereka', 'anda', 'kamu', 'saya', 'aku', 'dia', 'beliau', 'nya',
  'oleh', 'karena', 'sebab', 'akibat', 'jika', 'bila', 'apabila', 'kalau', 'meski', 'walau',
  'walaupun', 'namun', 'tetapi', 'tapi', 'melainkan', 'padahal', 'sehingga', 'maka', 'agar',
  'supaya', 'bahwa', 'tentang', 'mengenai', 'terhadap', 'kepada', 'di', 'ke', 'sebuah', 'suatu',
  'ada', 'berada', 'terjadi', 'terdapat', 'membuat', 'melakukan', 'memiliki', 'punya', 'memberi',
  'mendapat', 'menerima', 'mengambil', 'melihat', 'tampak', 'terlihat', 'terdengar', 'menunjukkan',
  'mengatakan', 'menyebut', 'menjelaskan', 'mengungkap', 'mengaku', 'berhasil', 'gagal', 'mulanya',
  'fakta', 'kisah', 'cerita', 'kronologi', 'sejarah', 'misteri', 'kejadian', 'peristiwa',
  // Kata gaya kamera / visual AI yang tidak boleh ikut ke pencarian foto nyata
  'close', 'closeup', 'close-up', 'wide', 'medium', 'shot', 'angle', 'view', 'aerial', 'bird',
  'dramatic', 'cinematic', 'lighting', 'shadow', 'shadows', 'dark', 'moody', 'vibrant', 'color',
  'hyperrealistic', 'photorealistic', 'realistic', 'archival', 'documentary', 'photograph',
  'photography', 'photo', 'picture', 'image', 'illustration', 'painting', 'vintage', 'retro',
  'historic', 'historical', 'scene', 'depiction', 'showing', 'background', 'foreground',
  'portrait', 'vertical', 'horizontal', 'landscape', 'widescreen', 'framing', 'detailed',
  'high', 'resolution', '4k', '8k', 'text', 'watermark', 'bubbles', 'speech',
  'ilustrasi', 'foto', 'nyata', 'gambar', 'suasana', 'adegan', 'latar', 'sudut', 'kamera',
  'dramatis', 'sinematik', 'arsip', 'dokumenter', 'rekonstruksi', 'secara',
  // English stopwords
  'the', 'and', 'for', 'with', 'from', 'into', 'onto', 'over', 'under', 'near', 'about',
  'this', 'that', 'these', 'those', 'was', 'were', 'are', 'is', 'been', 'being', 'have',
  'has', 'had', 'will', 'would', 'could', 'should', 'after', 'before', 'during', 'while',
  'when', 'where', 'which', 'what', 'who', 'whom', 'how', 'why', 'than', 'then', 'only',
  'just', 'more', 'most', 'some', 'many', 'such', 'each', 'every', 'other', 'another',
  'there', 'their', 'they', 'them', 'then', 'very', 'also', 'even',
]);

function extractTokensFromText(raw: string): string[] {
  const cleaned = String(raw || '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of cleaned.split(' ')) {
    const token = part.replace(/^-+|-+$/g, '').trim();
    if (!token || token.length < 3) continue;
    const low = token.toLowerCase();
    if (NARRATION_STOPWORDS.has(low)) continue;
    if (/^\d{1,2}$/.test(token)) continue; // Abaikan angka 1-2 digit acak, pertahankan tahun 4 digit (1945, 2026)
    if (seen.has(low)) continue;
    seen.add(low);
    out.push(token);
  }
  return out;
}

/**
 * Membersihkan keyword AI dari kata sifat kamera / pengisi dan memvalidasi apakah masih cukup spesifik (>=2 kata atau proper noun).
 */
export function sanitizeAiSearchKeywords(rawKeywords?: string | null): string {
  const tokens = extractTokensFromText(rawKeywords || '');
  if (tokens.length === 0) return '';
  return tokens.slice(0, 4).join(' ');
}

/**
 * Menghasilkan kata kunci pencarian foto/berita berdasarkan pecahan narasi (`cueText` / `shotNarration`),
 * dengan prioritas kata benda, tokoh, lokasi, lembaga, tahun, dan peristiwa di dalam narasi itu sendiri.
 */
export function deriveNarrationSearchKeywords(opts: {
  shotNarration?: string | null;
  cueText?: string | null;
  aiSearchKeywords?: string | null;
  sceneNarration?: string | null;
  topic?: string | null;
}): string {
  const primaryText = [opts.cueText, opts.shotNarration]
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join(' ');

  const narrationTokens = extractTokensFromText(primaryText || String(opts.sceneNarration || ''));

  // Urutkan token agar nama diri / huruf kapital / tahun / kata panjang lebih diprioritaskan
  const rankedNarrationTokens = [...narrationTokens].sort((a, b) => {
    const aYear = /^(1\d{3}|20\d{2})$/.test(a) ? 1 : 0;
    const bYear = /^(1\d{3}|20\d{2})$/.test(b) ? 1 : 0;
    const aProper = /^[A-Z]/.test(a) ? 2 : 0;
    const bProper = /^[A-Z]/.test(b) ? 2 : 0;
    const scoreA = aProper + aYear + (a.length >= 6 ? 1 : 0);
    const scoreB = bProper + bYear + (b.length >= 6 ? 1 : 0);
    if (scoreA !== scoreB) return scoreB - scoreA;
    return 0;
  });

  // Prioritas #1: kata kunci konkret yang diekstrak langsung dari pecahan narasi (`cueText` / `shotNarration`)
  if (rankedNarrationTokens.length >= 2) {
    return rankedNarrationTokens.slice(0, 4).join(' ');
  }

  const cleanAi = sanitizeAiSearchKeywords(opts.aiSearchKeywords);
  const aiTokens = cleanAi ? cleanAi.split(' ') : [];

  // Jika pecahan narasi sangat pendek (<2 kata bermakna), gabungkan dengan narasi adegan, kata kunci AI bersih, lalu topik
  const fallbackPool = [
    ...rankedNarrationTokens,
    ...extractTokensFromText(opts.sceneNarration || ''),
    ...aiTokens,
    ...extractTokensFromText(opts.topic || ''),
  ];
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const t of fallbackPool) {
    const low = t.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    deduped.push(t);
    if (deduped.length >= 4) break;
  }
  return deduped.join(' ');
}
