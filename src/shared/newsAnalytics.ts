import type {
  NewsArticleItem,
  NewsEventCluster,
  NewsTrendRadar,
} from './comicTypes.ts';

const STOPWORDS = new Set([
  // Indonesia
  'yang', 'dan', 'di', 'ke', 'dari', 'pada', 'dalam', 'untuk', 'dengan', 'adalah',
  'ini', 'itu', 'atau', 'juga', 'akan', 'bisa', 'dapat', 'telah', 'sudah', 'belum',
  'tidak', 'tak', 'bukan', 'ada', 'karena', 'sebab', 'jika', 'bila', 'saat', 'ketika',
  'oleh', 'sebagai', 'tentang', 'antara', 'tersebut', 'hingga', 'sampai', 'bagi',
  'atas', 'bawah', 'luar', 'dalam', 'para', 'mereka', 'kami', 'kita', 'anda', 'saya',
  'dia', 'ia', 'nya', 'pun', 'lah', 'kah', 'agar', 'supaya', 'namun', 'tetapi', 'tapi',
  'lalu', 'kemudian', 'sedang', 'masih', 'lebih', 'kurang', 'paling', 'sangat', 'sekali',
  'jadi', 'menjadi', 'buat', 'membuat', 'kata', 'ujar', 'sebut', 'menurut', 'melalui',
  'secara', 'hanya', 'harus', 'wajib', 'perlu', 'ingin', 'mau', 'baru', 'lama', 'tahun',
  'bulan', 'hari', 'minggu', 'jam', 'menit', 'detik', 'jakarta', 'indonesia', 'news',
  'berita', 'terkini', 'terbaru', 'hari', 'ini', 'update', 'video', 'foto', 'simak',
  'baca', 'cek', 'daftar', 'cara', 'apa', 'siapa', 'mana', 'kapan', 'bagaimana',
  // Media outlet names often appended to titles
  'kompas', 'detik', 'tempo', 'antara', 'tribun', 'cnn', 'cnbc', 'liputan6', 'kumparan',
  'republika', 'sindonews', 'okezone', 'viva', 'merdeka', 'suara', 'katadata', 'tirto',
  'bbc', 'ap', 'reuters', 'aljazeera', 'guardian', 'nytimes', 'cna', 'dw', 'npr',
  'rri', 'tvri', 'beritasatu', 'idntimes', 'jakartapost', 'com', 'org', 'net', 'www', 'http', 'https', 'html',
  // English
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'been',
  'have', 'has', 'had', 'not', 'but', 'what', 'when', 'where', 'who', 'why', 'how',
  'into', 'over', 'after', 'before', 'about', 'amid', 'amidst', 'says', 'said', 'will',
  'would', 'could', 'should', 'can', 'may', 'might', 'new', 'more', 'than', 'its',
  'their', 'his', 'her', 'our', 'you', 'your', 'they', 'them', 'out', 'off', 'now',
]);

const POSITIVE_CUES = [
  'naik', 'tumbuh', 'meningkat', 'menguat', 'rekor', 'sukses', 'berhasil', 'sepakat',
  'pulih', 'surplus', 'inovasi', 'apresiasi', 'juara', 'prestasi', 'resmi', 'diluncurkan',
  'positif', 'aman', 'stabil', 'optimis', 'dukungan', 'bantuan', 'solusi', 'untung',
  'growth', 'surge', 'record', 'win', 'wins', 'recovery', 'deal', 'peace', 'breakthrough',
  'boost', 'approval', 'gain', 'gains', 'positive', 'success', 'launch', 'clean',
];

const NEGATIVE_CUES = [
  'turun', 'anjlok', 'merosot', 'melemah', 'krisis', 'kasus', 'korupsi', 'tersangka',
  'ditangkap', 'bencana', 'gempa', 'banjir', 'kebakaran', 'kecelakaan', 'tewas',
  'meninggal', 'korban', 'konflik', 'perang', 'serangan', 'protes', 'demo', 'ricuh',
  'gagal', 'bangkrut', 'phk', 'defisit', 'sengketa', 'ancaman', 'bahaya', 'dugaan',
  'pelanggaran', 'kriminal', 'pencurian', 'penipuan', 'terancam', 'rugi', 'kerugian',
  'crash', 'drop', 'drops', 'crisis', 'war', 'attack', 'killed', 'dead', 'protest',
  'scandal', 'fraud', 'arrest', 'disaster', 'flood', 'quake', 'warning', 'threat',
];

function stripOutletSuffix(title: string): string {
  return String(title || '')
    .replace(/\s+[-|–—]\s+[^-|–—]{2,40}$/g, '')
    .trim();
}

export function extractSignificantTokens(text: string): string[] {
  const cleaned = stripOutletSuffix(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ');
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const raw of cleaned.split(/\s+/)) {
    const tok = raw.trim();
    if (tok.length < 3) continue;
    if (/^\d+$/.test(tok) && tok.length !== 4) continue; // Pertahankan tahun 4 digit
    if (STOPWORDS.has(tok)) continue;
    if (seen.has(tok)) continue;
    seen.add(tok);
    tokens.push(tok);
  }
  return tokens;
}

function jaccardSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  let inter = 0;
  for (const tok of a) {
    if (setB.has(tok)) inter += 1;
  }
  if (inter < 2) return 0;
  const union = a.length + b.length - inter;
  return union > 0 ? inter / union : 0;
}

function daysBetweenIso(a: string | null | undefined, b: string | null | undefined): number {
  if (!a || !b) return 0;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return 0;
  return Math.abs(ta - tb) / 86_400_000;
}

export function classifyArticleSentiment(title: string, summary = ''): 'positive' | 'neutral' | 'negative' {
  const words = `${title} ${summary}`
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/);
  let pos = 0;
  let neg = 0;
  for (const w of words) {
    if (!w) continue;
    if (POSITIVE_CUES.includes(w)) pos += 1;
    if (NEGATIVE_CUES.includes(w)) neg += 1;
  }
  if (neg > pos) return 'negative';
  if (pos > neg) return 'positive';
  return 'neutral';
}

export function clusterNewsEvents(articles: NewsArticleItem[]): {
  annotatedArticles: NewsArticleItem[];
  clusters: NewsEventCluster[];
} {
  if (articles.length === 0) {
    return { annotatedArticles: [], clusters: [] };
  }

  interface InternalCluster {
    id: string;
    lead: NewsArticleItem;
    tokens: string[];
    items: NewsArticleItem[];
    outlets: Set<string>;
  }

  const internal: InternalCluster[] = [];

  for (const art of articles) {
    const tokens = extractSignificantTokens(art.title);
    let bestCluster: InternalCluster | null = null;
    let bestScore = 0;

    for (const cl of internal) {
      if (daysBetweenIso(art.publishedAt, cl.lead.publishedAt) > 3) continue;
      const sim = jaccardSimilarity(tokens, cl.tokens);
      if (sim >= 0.42 && sim > bestScore) {
        bestScore = sim;
        bestCluster = cl;
      }
    }

    if (bestCluster) {
      bestCluster.items.push(art);
      bestCluster.outlets.add(art.sourceLabel);
    } else {
      internal.push({
        id: `evt-${internal.length + 1}`,
        lead: art,
        tokens,
        items: [art],
        outlets: new Set([art.sourceLabel]),
      });
    }
  }

  const itemClusterMeta = new Map<string, { id: string; size: number; outlets: string[] }>();
  const clusters: NewsEventCluster[] = [];

  for (const cl of internal) {
    const outlets = Array.from(cl.outlets);
    const urls = cl.items.map((it) => it.url);
    const dateYmd = cl.lead.publishedAt ? cl.lead.publishedAt.slice(0, 10) : null;
    for (const it of cl.items) {
      itemClusterMeta.set(it.id, {
        id: cl.id,
        size: cl.items.length,
        outlets,
      });
    }
    clusters.push({
      id: cl.id,
      title: stripOutletSuffix(cl.lead.title) || cl.lead.title,
      dateYmd,
      outlets,
      articleCount: cl.items.length,
      articleUrls: urls,
      leadUrl: cl.lead.url,
      keywords: cl.tokens.slice(0, 5),
    });
  }

  clusters.sort((a, b) => {
    if (b.outlets.length !== a.outlets.length) return b.outlets.length - a.outlets.length;
    return b.articleCount - a.articleCount;
  });

  const annotatedArticles = articles.map((art) => {
    const meta = itemClusterMeta.get(art.id);
    if (!meta) return art;
    return {
      ...art,
      clusterId: meta.id,
      clusterSize: meta.size,
      clusterOutlets: meta.outlets,
    };
  });

  return { annotatedArticles, clusters };
}

export function buildNewsTrendRadar(articles: NewsArticleItem[]): {
  annotatedArticles: NewsArticleItem[];
  radar: NewsTrendRadar;
} {
  const { annotatedArticles, clusters } = clusterNewsEvents(articles);

  const outletCounts = new Map<string, number>();
  const dateCounts = new Map<string, number>();
  const keywordCounts = new Map<string, number>();
  const sentimentCounts = { positive: 0, neutral: 0, negative: 0 };

  let minTs = Number.POSITIVE_INFINITY;
  let maxTs = Number.NEGATIVE_INFINITY;
  let earliest: string | null = null;
  let latest: string | null = null;

  for (const art of annotatedArticles) {
    const label = art.sourceLabel || art.source;
    outletCounts.set(label, (outletCounts.get(label) || 0) + 1);

    if (art.publishedAt) {
      const ts = Date.parse(art.publishedAt);
      const ymd = art.publishedAt.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
        dateCounts.set(ymd, (dateCounts.get(ymd) || 0) + 1);
      }
      if (Number.isFinite(ts)) {
        if (ts < minTs) {
          minTs = ts;
          earliest = ymd;
        }
        if (ts > maxTs) {
          maxTs = ts;
          latest = ymd;
        }
      }
    }

    const toks = extractSignificantTokens(`${art.title} ${art.summary || ''}`);
    for (const tok of toks) {
      keywordCounts.set(tok, (keywordCounts.get(tok) || 0) + 1);
    }

    const sent = classifyArticleSentiment(art.title, art.summary);
    sentimentCounts[sent] += 1;
  }

  const total = annotatedArticles.length;
  const topOutlets = Array.from(outletCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([label, count]) => ({
      label,
      count,
      sharePct: total > 0 ? Math.round((count / total) * 100) : 0,
    }));

  const timelineBuckets = Array.from(dateCounts.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([date, count]) => ({ date, count }));

  const topKeywords = Array.from(keywordCounts.entries())
    .filter(([, count]) => count >= (total >= 6 ? 2 : 1))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([word, count]) => ({ word, count }));

  return {
    annotatedArticles,
    radar: {
      totalArticles: total,
      uniqueOutlets: outletCounts.size,
      dateSpan: { earliest, latest },
      topOutlets,
      timelineBuckets,
      topKeywords,
      sentimentCounts,
      eventClusters: clusters.slice(0, 15),
    },
  };
}
