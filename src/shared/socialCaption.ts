import type { ComicProject } from './comicTypes.ts';

export type SocialPlatform = 'all' | 'tiktok' | 'reels' | 'shorts';

export interface SocialCaptionResult {
  caption: string;
  hashtags: string[];
  fullText: string;
  source: 'gemini' | 'auto';
}

const STOPWORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'pada', 'untuk', 'dengan', 'atau', 'dalam',
  'ini', 'itu', 'adalah', 'oleh', 'saat', 'ketika', 'sebelum', 'sesudah', 'setelah',
  'hingga', 'sampai', 'menjadi', 'sebagai', 'akan', 'telah', 'sudah', 'masih',
  'tidak', 'bukan', 'tak', 'pernah', 'juga', 'karena', 'agar', 'supaya', 'bahwa',
  'mereka', 'kita', 'kami', 'anda', 'saya', 'dia', 'ia', 'nya', 'pun', 'lah',
  'para', 'tiap', 'setiap', 'semua', 'seluruh', 'banyak', 'lebih', 'sangat',
  'paling', 'hanya', 'saja', 'bisa', 'dapat', 'ada', 'kini', 'lalu', 'kemudian',
  'atas', 'bawah', 'tengah', 'antara', 'sekitar', 'tahun', 'abad', 'masa', 'hari',
  'satu', 'dua', 'tiga', 'empat', 'lima', 'seribu', 'ratus', 'puluh', 'juta',
  'ribu', 'belas', 'adegan', 'babak', 'bagian', 'proyek', 'kronik', 'studio',
]);

function normalizeWordForTag(raw: string): string {
  return raw
    .replace(/[^\p{L}\p{N}]/gu, '')
    .trim();
}

function toPascalTag(words: string[]): string {
  const joined = words
    .map((w) => {
      const clean = normalizeWordForTag(w);
      if (!clean) return '';
      return clean.charAt(0).toUpperCase() + clean.slice(1);
    })
    .join('');
  return joined.length >= 3 && joined.length <= 28 ? `#${joined}` : '';
}

function extractTopicTags(project: ComicProject, platform: SocialPlatform): string[] {
  const tags: string[] = [];
  const seenLower = new Set<string>();
  const pushTag = (rawTag: string) => {
    const clean = rawTag.startsWith('#') ? rawTag : `#${rawTag}`;
    const body = clean.slice(1).replace(/[^\p{L}\p{N}_]/gu, '');
    if (body.length < 3 || body.length > 30) return;
    const key = body.toLowerCase();
    if (seenLower.has(key)) return;
    seenLower.add(key);
    tags.push(`#${body}`);
  };

  // 1. Tag utama dari judul proyek (bagian sebelum ':' atau seluruh judul ringkas)
  const rawTitle = (project.title || '').trim();
  const mainTitle = rawTitle.split(/[:\-–—]/)[0]?.trim() || rawTitle;
  const titleWords = mainTitle
    .split(/\s+/)
    .map(normalizeWordForTag)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w.toLowerCase()));

  if (titleWords.length >= 2) {
    pushTag(toPascalTag(titleWords.slice(0, 3)));
  } else if (titleWords.length === 1) {
    pushTag(toPascalTag([titleWords[0]]));
  }

  // 2. Kata kunci penting (kata benda / nama tempat / tokoh kapital) dari judul & adegan
  const corpus = [
    rawTitle,
    ...(project.scenes || []).map((s) => `${s.title || ''} ${s.yearLocation || ''} ${s.narrationText || ''}`),
  ].join(' ');

  const freq = new Map<string, { display: string; score: number }>();
  const rawTokens = corpus.split(/\s+/);
  for (let i = 0; i < rawTokens.length; i++) {
    const tok = normalizeWordForTag(rawTokens[i]);
    if (tok.length < 4 || /^\d+$/.test(tok)) continue;
    const lower = tok.toLowerCase();
    if (STOPWORDS.has(lower)) continue;
    const isProper = /^[A-Z]/.test(tok);
    const prev = freq.get(lower);
    const addScore = isProper ? 2.2 : 1;
    if (prev) {
      prev.score += addScore;
    } else {
      freq.set(lower, {
        display: tok.charAt(0).toUpperCase() + tok.slice(1),
        score: addScore,
      });
    }
  }

  const ranked = Array.from(freq.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
  for (const item of ranked) {
    if (tags.length >= 5) break;
    pushTag(item.display);
  }

  // 3. Tag komunitas & platform relevan
  const hay = corpus.toLowerCase();
  if (/sejarah|kuno|abad|kerajaan|perang|kolonial|arsip/.test(hay)) pushTag('Sejarah');
  if (/sains|bintang|angkasa|voyager|teleskop|fisika|teknologi|kompas|fresnel/.test(hay)) pushTag('Sains');
  if (/nusantara|indonesia|banda|papua|jakarta|bandung/.test(hay)) pushTag('Nusantara');
  pushTag('FaktaMenarik');
  pushTag('Edukasi');

  if (platform === 'tiktok') {
    pushTag('TikTokEdukasi');
    pushTag('BelajarDiTikTok');
  } else if (platform === 'reels') {
    pushTag('ReelsIndonesia');
    pushTag('InfoSejarah');
  } else if (platform === 'shorts') {
    pushTag('YouTubeShorts');
    pushTag('ShortsEdukasi');
  } else {
    pushTag('Storytelling');
  }

  return tags.slice(0, 8);
}

function firstCleanSentence(text: string): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const match = clean.match(/^[^.!?]+[.!?]/);
  return (match ? match[0] : clean).trim();
}

export function buildLocalSocialCaption(
  project: ComicProject,
  platform: SocialPlatform = 'all',
  variantSeed = 0
): SocialCaptionResult {
  const title = (project.title || 'Kisah Kronik').trim();
  const scenes = Array.isArray(project.scenes) ? project.scenes : [];
  const firstScene = scenes[0];
  const lastScene = scenes.length > 1 ? scenes[scenes.length - 1] : null;

  const hookSentence = firstCleanSentence(firstScene?.narrationText || '');
  const closingSentence = lastScene ? firstCleanSentence(lastScene.narrationText || '') : '';

  const ctaPool =
    platform === 'tiktok'
      ? [
          'Menurutmu bagian mana yang paling mind-blowing? Tulis di komentar!',
          'Simpan video ini biar nggak lupa, dan follow untuk kisah sejarah berikutnya!',
        ]
      : platform === 'reels'
        ? [
            'Simpan & bagikan ke teman yang suka sejarah dan sains!',
            'Mana momen favoritmu? Ceritakan di kolom komentar.',
          ]
        : platform === 'shorts'
          ? [
              'Suka kisah singkat seperti ini? Like & subscribe untuk episode selanjutnya!',
              'Tulis topik sejarah atau sains apa lagi yang ingin kita bahas!',
            ]
          : [
              'Simpan, bagikan, dan tulis pendapatmu di komentar!',
              'Ikuti terus kronik singkat penuh wawasan lainnya.',
            ];

  const cta = ctaPool[Math.abs(variantSeed) % ctaPool.length];

  const summaryParts: string[] = [];
  if (hookSentence && hookSentence.length <= 155) {
    summaryParts.push(hookSentence);
  } else if (hookSentence) {
    summaryParts.push(`${hookSentence.slice(0, 145).trimEnd()}…`);
  }

  if (
    closingSentence &&
    closingSentence !== hookSentence &&
    summaryParts.join(' ').length + closingSentence.length <= 220
  ) {
    summaryParts.push(closingSentence);
  }

  const body = summaryParts.join(' ').trim();
  const captionLines = [title, body ? `${body}` : '', cta].filter(Boolean);
  const caption = captionLines.join('\n\n');
  const hashtags = extractTopicTags(project, platform);

  return {
    caption,
    hashtags,
    fullText: `${caption}\n\n${hashtags.join(' ')}`.trim(),
    source: 'auto',
  };
}
