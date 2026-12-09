import type { NewsArticleItem, NewsTrendRadar } from '../shared/comicTypes';

function csvCell(value: unknown): string {
  const s = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (/[",;\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildExportSlug(query?: string): string {
  const clean = (query || 'berita-terkini')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  const dateStamp = new Date().toISOString().slice(0, 10);
  return `kronik-riset-${clean || 'berita'}-${dateStamp}`;
}

export function exportNewsResearchAsJson(
  articles: NewsArticleItem[],
  radar?: NewsTrendRadar | null,
  query?: string
): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    query: query?.trim() || null,
    total: articles.length,
    radar: radar || null,
    articles,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerDownload(blob, `${buildExportSlug(query)}.json`);
}

export function exportNewsResearchAsCsv(
  articles: NewsArticleItem[],
  query?: string
): void {
  const headers = [
    'title',
    'publishedAt',
    'sourceLabel',
    'region',
    'language',
    'author',
    'category',
    'clusterId',
    'clusterSize',
    'summary',
    'url',
    'imageUrl',
  ];
  const rows = articles.map((a) =>
    [
      a.title,
      a.publishedAt || '',
      a.sourceLabel,
      a.region,
      a.language,
      a.author || '',
      a.category || '',
      a.clusterId || '',
      a.clusterSize ?? 1,
      a.summary || '',
      a.url,
      a.imageUrl || '',
    ]
      .map(csvCell)
      .join(',')
  );
  // UTF-8 BOM agar Excel membuka karakter Indonesia tanpa rusak
  const csvContent = `\uFEFF${headers.join(',')}\n${rows.join('\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, `${buildExportSlug(query)}.csv`);
}
