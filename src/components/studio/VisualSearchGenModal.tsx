import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Camera,
  Check,
  Clapperboard,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Newspaper,
  Search,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AiImageProviderId,
  AspectRatioMode,
  FreeImageProviderId,
  NewsArticleItem,
  NewsCategory,
  NewsFullArticle,
  NewsKronikMode,
  NewsProviderId,
  NewsRegion,
  NewsStoryboardSource,
  ProviderStatus,
} from '../../shared/comicTypes';
import {
  downloadFreeImageOnServer,
  extractNewsPhotosOnServer,
  fetchFullNewsArticleOnServer,
  generateComicImageOnServer,
  searchFreeImageOnServer,
  searchNewsOnServer,
  type FreeImageCandidateInfo,
} from '../../utils/studioApi';

export type VisualStudioTab = 'search' | 'news' | 'generate';

interface VisualSearchGenModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  sceneId: string;
  sceneTitle: string;
  narrationText: string;
  stylePrompt: string;
  aspectRatio: AspectRatioMode;
  providers: ProviderStatus | null;
  defaultTab?: VisualStudioTab;
  pickerMode?: 'visual' | 'news-kronik';
  initialQuery?: string;
  initialPrompt?: string;
  targetLabel?: string;
  initialFreeProvider: FreeImageProviderId;
  initialAiProvider: AiImageProviderId;
  onChangeFreeProvider: (provider: FreeImageProviderId) => void;
  onChangeAiProvider: (provider: AiImageProviderId) => void;
  onApplyImage: (imageUrl: string, meta?: { title?: string; sourceLabel?: string }) => void;
  onApplyImageAsNewLayer?: (imageUrl: string, meta?: { title?: string; sourceLabel?: string }) => void;
  onApplyNewsNarration?: (article: NewsArticleItem) => void;
  onCreateKronikFromNews?: (articles: NewsStoryboardSource[], mode?: NewsKronikMode) => void;
}

type NewsDatePreset = 'all' | '24h' | '7d' | '30d' | 'custom';

function getJakartaDateString(offsetDays = 0): string {
  const dt = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

function formatNewsRelativeTime(isoDate: string | null): string {
  if (!isoDate) return '';
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return '';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `${diffHours} jam lalu`;
  const diffDays = Math.round(diffHours / 24);
  if (diffDays <= 7) return `${diffDays} hari lalu`;
  return new Date(ts).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatFullNewsDate(isoDate: string | null): string {
  if (!isoDate) return '';
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isHttpUrl(url: string | null | undefined): url is string {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

export const VisualSearchGenModal: React.FC<VisualSearchGenModalProps> = ({
  open,
  onClose,
  projectId,
  sceneId,
  sceneTitle,
  narrationText,
  stylePrompt,
  aspectRatio,
  providers,
  defaultTab = 'search',
  pickerMode = 'visual',
  initialQuery = '',
  initialPrompt = '',
  targetLabel,
  initialFreeProvider,
  initialAiProvider,
  onChangeFreeProvider,
  onChangeAiProvider,
  onApplyImage,
  onApplyImageAsNewLayer,
  onApplyNewsNarration,
  onCreateKronikFromNews,
}) => {
  const [activeTab, setActiveTab] = useState<VisualStudioTab>(defaultTab);
  const [searchProvider, setSearchProvider] = useState<FreeImageProviderId>(initialFreeProvider || 'auto');
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<FreeImageCandidateInfo[]>([]);
  const [applyingUrl, setApplyingUrl] = useState<string | null>(null);

  // Tab Berita & Foto Terkini
  const [newsRegion, setNewsRegion] = useState<NewsRegion>('all');
  const [newsCategory, setNewsCategory] = useState<NewsCategory>('all');
  const [newsProvider, setNewsProvider] = useState<NewsProviderId>('auto');
  const [newsQuery, setNewsQuery] = useState('');
  const [newsDatePreset, setNewsDatePreset] = useState<NewsDatePreset>('all');
  const [newsDateFrom, setNewsDateFrom] = useState('');
  const [newsDateTo, setNewsDateTo] = useState('');
  const [newsSortOrder, setNewsSortOrder] = useState<'latest' | 'oldest'>('latest');
  const [kronikMode, setKronikMode] = useState<NewsKronikMode>('auto');
  const [newsPhotosOnly, setNewsPhotosOnly] = useState(false);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsError, setNewsError] = useState<string | null>(null);
  const [newsArticles, setNewsArticles] = useState<NewsArticleItem[]>([]);
  const [extractingArticleId, setExtractingArticleId] = useState<string | null>(null);
  const [expandedPhotosId, setExpandedPhotosId] = useState<string | null>(null);

  // Pembaca Artikel Lengkap & Multi-Pilih Video Kronik
  const [readingArticleId, setReadingArticleId] = useState<string | null>(null);
  const [readerArticle, setReaderArticle] = useState<NewsFullArticle | null>(null);
  const [readerSourceItem, setReaderSourceItem] = useState<NewsArticleItem | null>(null);
  const [selectedNewsMap, setSelectedNewsMap] = useState<Record<string, NewsArticleItem>>({});
  const [creatingKronik, setCreatingKronik] = useState(false);

  // Tab Generate Gambar AI
  const [aiProvider, setAiProvider] = useState<AiImageProviderId>(initialAiProvider || 'pollinations-flux');
  const [aiPrompt, setAiPrompt] = useState(initialPrompt || narrationText);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [generatedPreviewUrl, setGeneratedPreviewUrl] = useState<string | null>(null);
  const [generatedProviderLabel, setGeneratedProviderLabel] = useState<string>('');

  const runNewsSearch = useCallback(
    async (opts?: {
      q?: string;
      region?: NewsRegion;
      category?: NewsCategory;
      provider?: NewsProviderId;
      dateFrom?: string;
      dateTo?: string;
      sortOrder?: 'latest' | 'oldest';
    }) => {
      const q = opts?.q !== undefined ? opts.q : newsQuery;
      const reg = opts?.region ?? newsRegion;
      const cat = opts?.category ?? newsCategory;
      const prov = opts?.provider ?? newsProvider;
      const dFrom = opts?.dateFrom !== undefined ? opts.dateFrom : newsDateFrom;
      const dTo = opts?.dateTo !== undefined ? opts.dateTo : newsDateTo;
      const sOrder = opts?.sortOrder ?? newsSortOrder;
      setNewsLoading(true);
      setNewsError(null);
      try {
        const res = await searchNewsOnServer({
          query: q.trim(),
          region: reg,
          category: cat,
          provider: prov,
          dateFrom: dFrom.trim() || undefined,
          dateTo: dTo.trim() || undefined,
          limit: 60,
          enrichImages: true,
          sortOrder: sOrder,
        });
        setNewsArticles(res.articles || []);
        if (!res.articles || res.articles.length === 0) {
          setNewsError('Belum ada berita yang cocok untuk filter, rentang tanggal, atau kata kunci ini.');
        }
      } catch (err) {
        setNewsArticles([]);
        setNewsError(err instanceof Error ? err.message : 'Gagal memuat berita terkini.');
      } finally {
        setNewsLoading(false);
      }
    },
    [newsQuery, newsRegion, newsCategory, newsProvider, newsDateFrom, newsDateTo, newsSortOrder]
  );

  useEffect(() => {
    if (!open) return;
    setActiveTab(pickerMode === 'news-kronik' ? 'news' : defaultTab);
    setSearchProvider(initialFreeProvider || 'auto');
    setAiProvider(initialAiProvider || 'pollinations-flux');
    setSearchQuery(initialQuery || '');
    setAiPrompt(initialPrompt || narrationText || '');
    setSearchError(null);
    setGenError(null);
    setNewsError(null);
    setGeneratedPreviewUrl(null);
    setReaderArticle(null);
    setReaderSourceItem(null);
    setSelectedNewsMap({});
    setCreatingKronik(false);
    const cleanedInitNewsQ =
      (defaultTab === 'news' || pickerMode === 'news-kronik') &&
      initialQuery &&
      !/^adegan\s+\d+$/i.test(initialQuery.trim())
        ? initialQuery.trim()
        : '';
    if (defaultTab === 'news' || pickerMode === 'news-kronik') {
      if (cleanedInitNewsQ) {
        setNewsQuery(cleanedInitNewsQ);
        void runNewsSearch({ q: cleanedInitNewsQ });
      } else if (newsArticles.length === 0) {
        void runNewsSearch({ q: '' });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultTab, pickerMode, initialQuery, initialPrompt, narrationText, initialFreeProvider, initialAiProvider]);

  if (!open) return null;

  const freeCatalog = providers?.freeImage || [];
  const newsCatalog = providers?.news || [];
  const aiCatalog = providers?.aiImage || [];
  const selectedFreeMeta = freeCatalog.find((p) => p.id === searchProvider);
  const selectedNewsMeta = newsCatalog.find((p) => p.id === newsProvider);
  const selectedAiMeta = aiCatalog.find((p) => p.id === aiProvider);

  const keylessFree = freeCatalog.filter((p) => p.category === 'gratis');
  const keyedFree = freeCatalog.filter((p) => p.category === 'kunci-gratis');

  const idNewsFree = newsCatalog.filter((p) => p.category === 'gratis' && p.region === 'id');
  const globalNewsFree = newsCatalog.filter((p) => p.category === 'gratis' && p.region === 'global');
  const keyedNewsFree = newsCatalog.filter((p) => p.category === 'kunci-gratis');

  const keylessAi = aiCatalog.filter((p) => p.free && !p.requiresKey);
  const dailyQuotaAi = aiCatalog.filter((p) => p.free && p.requiresKey);
  const paidAi = aiCatalog.filter((p) => !p.free);

  const executeFreeImageSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery !== undefined ? overrideQuery : searchQuery).trim();
    if (!q) {
      setSearchError('Masukkan kata kunci pencarian gambar.');
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const res = await searchFreeImageOnServer({
        query: q,
        keywords: q,
        provider: searchProvider,
        aspectRatio,
        limit: 24,
        previewOnly: true,
      });
      setResults(res.richCandidates || []);
      if (!res.richCandidates || res.richCandidates.length === 0) {
        setSearchError('Tidak ada gambar yang cocok. Coba kata kunci bahasa Inggris atau pilih Auto.');
      }
    } catch (err) {
      setResults([]);
      setSearchError(err instanceof Error ? err.message : 'Gagal mencari gambar.');
    } finally {
      setSearching(false);
    }
  };

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    await executeFreeImageSearch();
  };

  const handleApplyExternalPhoto = async (
    imageUrl: string,
    meta: { title?: string; sourceLabel?: string; asNewLayer?: boolean }
  ) => {
    if (!isHttpUrl(imageUrl)) return;
    setApplyingUrl(imageUrl);
    setSearchError(null);
    setNewsError(null);
    const applyFn =
      meta.asNewLayer && onApplyImageAsNewLayer ? onApplyImageAsNewLayer : onApplyImage;
    try {
      const dl = await downloadFreeImageOnServer({
        projectId,
        sceneId,
        sourceUrl: imageUrl,
      });
      applyFn(dl.imageUrl, meta);
      onClose();
    } catch {
      applyFn(imageUrl, meta);
      onClose();
    } finally {
      setApplyingUrl(null);
    }
  };

  const handleExtractArticlePhotos = async (article: NewsArticleItem) => {
    setExtractingArticleId(article.id);
    setNewsError(null);
    try {
      const res = await extractNewsPhotosOnServer(article.url);
      const merged = Array.from(new Set([...(article.images || []), ...(res.photos || [])])).filter(
        isHttpUrl
      );
      setNewsArticles((prev) =>
        prev.map((it) =>
          it.id === article.id
            ? { ...it, images: merged, imageUrl: it.imageUrl || merged[0] || null }
            : it
        )
      );
      setExpandedPhotosId(article.id);
      if (merged.length === 0) {
        setNewsError(
          `Artikel "${article.title.slice(0, 48)}..." tidak menyertakan foto terbuka. Gunakan tombol "Cari Foto Terkait" untuk mencari foto topiknya.`
        );
      }
    } catch (err) {
      setNewsError(err instanceof Error ? err.message : 'Gagal mengambil foto artikel berita.');
    } finally {
      setExtractingArticleId(null);
    }
  };

  const handleSearchRelatedPhotosForArticle = (article: NewsArticleItem) => {
    const cleanKeywords = article.title
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2)
      .slice(0, 6)
      .join(' ');
    setSearchQuery(cleanKeywords);
    setActiveTab('search');
    void executeFreeImageSearch(cleanKeywords);
  };

  const handleApplyDatePreset = (preset: Exclude<NewsDatePreset, 'custom'>) => {
    setNewsDatePreset(preset);
    let nextFrom = '';
    let nextTo = '';
    if (preset === '24h') {
      nextFrom = getJakartaDateString(-1);
      nextTo = getJakartaDateString(0);
    } else if (preset === '7d') {
      nextFrom = getJakartaDateString(-7);
      nextTo = getJakartaDateString(0);
    } else if (preset === '30d') {
      nextFrom = getJakartaDateString(-30);
      nextTo = getJakartaDateString(0);
    }
    setNewsDateFrom(nextFrom);
    setNewsDateTo(nextTo);
    void runNewsSearch({ dateFrom: nextFrom, dateTo: nextTo });
  };

  const handleReadFullArticle = async (article: NewsArticleItem) => {
    if (!isHttpUrl(article.url)) return;
    setReadingArticleId(article.id);
    setNewsError(null);
    try {
      const res = await fetchFullNewsArticleOnServer(article.url);
      const full = res.article;
      const mergedImages = Array.from(
        new Set([...(full.images || []), ...(article.images || []), ...(article.imageUrl ? [article.imageUrl] : [])])
      ).filter(isHttpUrl);
      const enrichedFull: NewsFullArticle = {
        ...full,
        title: full.title || article.title,
        sourceLabel: article.sourceLabel || full.sourceLabel,
        author: full.author || article.author || null,
        publishedAt: full.publishedAt || article.publishedAt,
        images: mergedImages,
      };
      setNewsArticles((prev) =>
        prev.map((it) =>
          it.id === article.id
            ? {
                ...it,
                images: mergedImages,
                imageUrl: it.imageUrl || mergedImages[0] || null,
                author: enrichedFull.author || it.author,
              }
            : it
        )
      );
      setReaderSourceItem(article);
      setReaderArticle(enrichedFull);
    } catch (err) {
      setNewsError(
        err instanceof Error
          ? err.message
          : 'Isi artikel lengkap gagal dibaca (portal mungkin membatasi akses).'
      );
    } finally {
      setReadingArticleId(null);
    }
  };

  const handleToggleSelectNews = (article: NewsArticleItem) => {
    setSelectedNewsMap((prev) => {
      if (prev[article.url]) {
        const next = { ...prev };
        delete next[article.url];
        return next;
      }
      if (Object.keys(prev).length >= 6) {
        setNewsError('Maksimal 6 artikel berita dapat digabung menjadi satu Video Kronik.');
        return prev;
      }
      setNewsError(null);
      return { ...prev, [article.url]: article };
    });
  };

  const handleCreateKronikFromItems = async (
    items: NewsArticleItem[],
    preloadedFull?: NewsFullArticle | null
  ) => {
    if (!onCreateKronikFromNews || items.length === 0) return;
    setCreatingKronik(true);
    setNewsError(null);
    try {
      const resolved = await Promise.all(
        items.slice(0, 6).map(async (item): Promise<NewsStoryboardSource> => {
          if (preloadedFull && preloadedFull.url === item.url && preloadedFull.content.length >= 200) {
            return {
              title: preloadedFull.title || item.title,
              sourceLabel: item.sourceLabel || preloadedFull.sourceLabel,
              publishedAt: preloadedFull.publishedAt || item.publishedAt,
              author: preloadedFull.author || item.author,
              url: item.url,
              content: preloadedFull.content,
              images: Array.from(
                new Set([
                  ...(preloadedFull.images || []),
                  ...(item.images || []),
                  ...(item.imageUrl ? [item.imageUrl] : []),
                ])
              ).filter(isHttpUrl),
            };
          }
          try {
            const res = await fetchFullNewsArticleOnServer(item.url);
            const full = res.article;
            return {
              title: full.title || item.title,
              sourceLabel: item.sourceLabel || full.sourceLabel,
              publishedAt: full.publishedAt || item.publishedAt,
              author: full.author || item.author,
              url: item.url,
              content: full.content || item.summary || item.title,
              images: Array.from(
                new Set([
                  ...(full.images || []),
                  ...(item.images || []),
                  ...(item.imageUrl ? [item.imageUrl] : []),
                ])
              ).filter(isHttpUrl),
            };
          } catch {
            return {
              title: item.title,
              sourceLabel: item.sourceLabel,
              publishedAt: item.publishedAt,
              author: item.author,
              url: item.url,
              content: item.summary || item.title,
              images: Array.from(
                new Set([...(item.images || []), ...(item.imageUrl ? [item.imageUrl] : [])])
              ).filter(isHttpUrl),
            };
          }
        })
      );
      onCreateKronikFromNews(resolved, kronikMode);
      onClose();
    } catch (err) {
      setNewsError(err instanceof Error ? err.message : 'Gagal menyiapkan riset artikel untuk Video Kronik.');
    } finally {
      setCreatingKronik(false);
    }
  };

  const handleGenerateAi = async () => {
    const prompt = aiPrompt.trim() || narrationText.trim();
    if (!prompt) {
      setGenError('Tuliskan deskripsi visual terlebih dahulu.');
      return;
    }
    setGenerating(true);
    setGenError(null);
    try {
      const res = await generateComicImageOnServer({
        projectId,
        sceneId,
        narrationText: narrationText || prompt,
        customVisualPrompt: prompt,
        stylePrompt,
        aspectRatio,
        provider: aiProvider,
      });
      setGeneratedPreviewUrl(res.imageUrl);
      const usedMeta = aiCatalog.find((p) => p.id === res.provider);
      setGeneratedProviderLabel(usedMeta?.label || res.provider);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Gagal membuat gambar AI.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Studio Visual: Cari Gambar, Berita Terkini & Generator AI"
    >
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#242938] bg-[#11141C] text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#242938] bg-[#0D1017] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              {pickerMode === 'news-kronik' ? (
                <>
                  <Newspaper className="h-4 w-4 text-indigo-400" />
                  <span>Riset Berita &amp; Foto Terkini untuk Video Kronik</span>
                </>
              ) : (
                <>
                  <ImageIcon className="h-4 w-4 text-indigo-400" />
                  <span>Studio Visual: Foto Gratis, Berita &amp; Foto Terkini, dan Generate AI</span>
                </>
              )}
            </h2>
            <p className="mt-0.5 truncate text-[11px] text-slate-400">
              {pickerMode === 'news-kronik' ? (
                <span>Pilih 1–4 artikel berita untuk dibaca isinya dan dijadikan video kronik faktual</span>
              ) : (
                <>
                  Adegan: <span className="text-slate-200">{sceneTitle}</span>
                  {targetLabel ? (
                    <>
                      {' '}
                      · Target: <span className="text-indigo-300">{targetLabel}</span>
                    </>
                  ) : null}
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#242938] bg-[#181C27] text-slate-400 hover:border-slate-600 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Bar */}
        {pickerMode !== 'news-kronik' && (
          <div className="flex flex-wrap items-center gap-2 border-b border-[#242938] bg-[#0F131C] px-5 py-2.5">
            <button
              type="button"
              onClick={() => setActiveTab('search')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'search'
                  ? 'bg-[#6366F1] text-white'
                  : 'border border-[#242938] bg-[#181C27] text-slate-300 hover:text-white'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              <span>Cari Gambar Gratis ({freeCatalog.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('news');
                if (newsArticles.length === 0 && !newsLoading) {
                  void runNewsSearch({ q: '' });
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'news'
                  ? 'bg-[#6366F1] text-white'
                  : 'border border-[#242938] bg-[#181C27] text-slate-300 hover:text-white'
              }`}
            >
              <Newspaper className="h-3.5 w-3.5" />
              <span>Berita &amp; Foto Terkini ({newsCatalog.length || 28})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('generate')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'generate'
                  ? 'bg-[#6366F1] text-white'
                  : 'border border-[#242938] bg-[#181C27] text-slate-300 hover:text-white'
              }`}
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>Generate Gambar AI ({aiCatalog.length})</span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'search' ? (
            <div className="space-y-4">
              <form onSubmit={handleSearch} className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Sumber / Provider Gambar Gratis
                  </label>
                  <select
                    value={searchProvider}
                    onChange={(e) => {
                      const next = e.target.value as FreeImageProviderId;
                      setSearchProvider(next);
                      onChangeFreeProvider(next);
                    }}
                    className="w-full rounded-lg border border-[#242938] bg-[#090B10] px-2.5 py-2 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                  >
                    <option value="auto">Auto · Semua Sumber Gratis (Multi-Provider)</option>
                    <optgroup label="Gratis Langsung (Tanpa API Key)">
                      {keylessFree.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </optgroup>
                    {keyedFree.length > 0 && (
                      <optgroup label="Kuota Gratis (Membutuhkan API Key di Secrets)">
                        {keyedFree.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label} {p.configured ? '✓ Aktif' : `(Perlu ${p.envVar})`}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                <div className="sm:col-span-7">
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Kata Kunci Pencarian (Indonesia / Inggris)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Contoh: Banda Neira fort, astronaut moon, Borobudur temple..."
                      className="min-w-0 flex-1 rounded-lg border border-[#242938] bg-[#090B10] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#6366F1] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={searching}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
                    >
                      {searching ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Search className="h-3.5 w-3.5" />
                      )}
                      <span>{searching ? 'Mencari...' : 'Cari'}</span>
                    </button>
                  </div>
                </div>
              </form>

              {selectedFreeMeta && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#242938] bg-[#0D1017] px-3 py-2 text-[11px] text-slate-300">
                  <span>
                    Sumber aktif: <strong className="text-white">{selectedFreeMeta.label}</strong>
                  </span>
                  <span className="text-slate-400">
                    {selectedFreeMeta.quotaLabel || 'Gratis'}
                    {selectedFreeMeta.requiresKey && !selectedFreeMeta.configured && selectedFreeMeta.envVar
                      ? ` · Atur ${selectedFreeMeta.envVar} di Settings > Secrets`
                      : ''}
                  </span>
                </div>
              )}

              {searchError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
                  {searchError}
                </div>
              )}

              {results.length === 0 && !searching && !searchError && (
                <div className="rounded-xl border border-dashed border-[#242938] bg-[#090B10]/60 px-6 py-10 text-center text-xs text-slate-400">
                  Ketik kata kunci objek, lokasi, tokoh, atau tema lalu tekan <strong>Cari</strong> untuk menelusuri koleksi gambar gratis.
                </div>
              )}

              {results.length > 0 && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                  {results.map((item) => {
                    const isApplying = applyingUrl === item.url;
                    return (
                      <div
                        key={`${item.source}-${item.url}`}
                        className="group flex flex-col overflow-hidden rounded-lg border border-[#242938] bg-[#181C27] transition-colors hover:border-[#6366F1]/70"
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-[#090B10]">
                          <img
                            src={item.thumbUrl || item.url}
                            alt={item.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                          <span className="absolute left-1.5 top-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-200">
                            {item.sourceLabel}
                          </span>
                          {item.width > 0 && item.height > 0 && (
                            <span className="absolute bottom-1.5 right-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] text-slate-300">
                              {item.width}×{item.height}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-1 flex-col justify-between gap-2 p-2.5">
                          <div>
                            <p className="line-clamp-2 text-[11px] font-medium leading-snug text-slate-100">
                              {item.title}
                            </p>
                            {(item.author || item.license) && (
                              <p className="mt-0.5 truncate text-[10px] text-slate-400">
                                {[item.author, item.license].filter(Boolean).join(' · ')}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={Boolean(applyingUrl)}
                            onClick={() =>
                              void handleApplyExternalPhoto(item.url, {
                                title: item.title,
                                sourceLabel: item.sourceLabel,
                              })
                            }
                            className="inline-flex w-full items-center justify-center gap-1 rounded bg-[#6366F1] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
                          >
                            {isApplying ? (
                              <>
                                <Loader2 className="h-3 w-3 animate-spin" />
                                <span>Mengunduh...</span>
                              </>
                            ) : (
                              <>
                                <Check className="h-3 w-3" />
                                <span>Pasang</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeTab === 'news' ? (
            readerArticle && readerSourceItem ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242938] pb-3">
                  <button
                    type="button"
                    onClick={() => {
                      setReaderArticle(null);
                      setReaderSourceItem(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#242938] bg-[#181C27] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-[#6366F1] hover:text-white"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Kembali ke Daftar Berita</span>
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    {onCreateKronikFromNews && (
                      <button
                        type="button"
                        disabled={creatingKronik}
                        onClick={() =>
                          void handleCreateKronikFromItems([readerSourceItem], readerArticle)
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
                      >
                        {creatingKronik ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Clapperboard className="h-3.5 w-3.5" />
                        )}
                        <span>Jadikan Video Kronik</span>
                      </button>
                    )}

                    {isHttpUrl(readerArticle.url) && (
                      <a
                        href={readerArticle.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#242938] bg-[#181C27] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Sumber Asli</span>
                      </a>
                    )}
                  </div>
                </div>

                <article className="rounded-xl border border-[#242938] bg-[#0D1017] p-5 space-y-4">
                  <div className="space-y-2 border-b border-[#242938] pb-4">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                      <span className="font-semibold text-indigo-300">{readerArticle.sourceLabel}</span>
                      {readerArticle.category && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-300">{readerArticle.category}</span>
                        </>
                      )}
                      {readerArticle.author && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Oleh {readerArticle.author}</span>
                        </>
                      )}
                      {readerArticle.publishedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatFullNewsDate(readerArticle.publishedAt)}</span>
                        </>
                      )}
                    </div>
                    <h3 className="font-serif text-lg font-semibold leading-snug text-white sm:text-xl">
                      {readerArticle.title}
                    </h3>
                    {readerArticle.summary && (
                      <p className="text-xs leading-relaxed text-slate-300">
                        {readerArticle.summary}
                      </p>
                    )}
                  </div>

                  {readerArticle.images.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-medium text-slate-400">
                        Foto Artikel Terverifikasi ({readerArticle.images.length})
                        {pickerMode !== 'news-kronik' ? ' — klik untuk pasang ke adegan:' : ':'}
                      </p>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        {readerArticle.images.map((photoUrl) => (
                          <div
                            key={photoUrl}
                            className="group relative overflow-hidden rounded-lg border border-[#242938] bg-[#090B10]"
                          >
                            <img
                              src={photoUrl}
                              alt={readerArticle.title}
                              referrerPolicy="no-referrer"
                              className="aspect-video w-full object-cover"
                            />
                            {pickerMode !== 'news-kronik' && (
                              <div className="flex items-center gap-1 border-t border-[#242938] bg-[#141824] p-1.5">
                                <button
                                  type="button"
                                  disabled={Boolean(applyingUrl)}
                                  onClick={() =>
                                    void handleApplyExternalPhoto(photoUrl, {
                                      title: readerArticle.title,
                                      sourceLabel: readerArticle.sourceLabel,
                                    })
                                  }
                                  className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-[#6366F1] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
                                >
                                  <Check className="h-3 w-3" />
                                  <span>Pasang Foto</span>
                                </button>
                                {onApplyImageAsNewLayer && (
                                  <button
                                    type="button"
                                    disabled={Boolean(applyingUrl)}
                                    onClick={() =>
                                      void handleApplyExternalPhoto(photoUrl, {
                                        title: readerArticle.title,
                                        sourceLabel: readerArticle.sourceLabel,
                                        asNewLayer: true,
                                      })
                                    }
                                    className="inline-flex items-center justify-center rounded border border-[#242938] bg-[#181C27] px-2 py-1 text-[10px] font-medium text-indigo-200 hover:border-indigo-400 disabled:opacity-50"
                                  >
                                    + Layer
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {readerArticle.paragraphs.length > 0 ? (
                    <div className="space-y-3 pt-1 text-[13px] leading-relaxed text-slate-200">
                      {readerArticle.paragraphs.map((p, idx) => (
                        <p key={idx}>{p}</p>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">
                      Paragraf lengkap tidak tersedia secara terbuka dari portal asal; ringkasan headline tetap dapat dipakai sebagai bahan narasi.
                    </p>
                  )}
                </article>
              </div>
            ) : (
            <div className="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runNewsSearch();
                }}
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-12"
              >
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Wilayah Berita
                  </label>
                  <select
                    value={newsRegion}
                    onChange={(e) => {
                      const next = e.target.value as NewsRegion;
                      setNewsRegion(next);
                      void runNewsSearch({ region: next });
                    }}
                    className="w-full rounded-lg border border-[#242938] bg-[#090B10] px-2.5 py-2 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                  >
                    <option value="all">Semua (Indonesia &amp; Dunia)</option>
                    <option value="id">Indonesia Saja</option>
                    <option value="global">Dunia / Internasional</option>
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Kategori
                  </label>
                  <select
                    value={newsCategory}
                    onChange={(e) => {
                      const next = e.target.value as NewsCategory;
                      setNewsCategory(next);
                      void runNewsSearch({ category: next });
                    }}
                    className="w-full rounded-lg border border-[#242938] bg-[#090B10] px-2.5 py-2 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                  >
                    <option value="all">Terkini / Semua Topik</option>
                    <option value="national">Nasional</option>
                    <option value="world">Dunia / Global</option>
                    <option value="business">Ekonomi &amp; Bisnis</option>
                    <option value="tech">Teknologi</option>
                    <option value="science">Sains &amp; Antariksa</option>
                    <option value="law">Hukum &amp; Investigasi</option>
                  </select>
                </div>

                <div className="sm:col-span-6">
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    API / Sumber Berita Gratis
                  </label>
                  <select
                    value={newsProvider}
                    onChange={(e) => {
                      const next = e.target.value as NewsProviderId;
                      setNewsProvider(next);
                      void runNewsSearch({ provider: next });
                    }}
                    className="w-full rounded-lg border border-[#242938] bg-[#090B10] px-2.5 py-2 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                  >
                    <option value="auto">Auto · Semua API Berita Gratis (Indonesia &amp; Dunia)</option>
                    {idNewsFree.length > 0 && (
                      <optgroup label="Berita Indonesia Gratis (Tanpa API Key)">
                        {idNewsFree.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {globalNewsFree.length > 0 && (
                      <optgroup label="Berita Dunia / Global Gratis (Tanpa API Key)">
                        {globalNewsFree.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {keyedNewsFree.length > 0 && (
                      <optgroup label="API Berita Kuota Harian Gratis (Secrets Server)">
                        {keyedNewsFree.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label} {p.configured ? '✓ Aktif' : `(Perlu ${p.envVar})`}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                {/* Rentang Tanggal & Urutan Kronologi */}
                <div className="sm:col-span-12 flex flex-wrap items-center gap-2 rounded-lg border border-[#242938] bg-[#0D1017] px-3 py-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                    <Calendar className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Periode:</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: 'all', label: 'Semua Waktu' },
                        { id: '24h', label: '24 Jam' },
                        { id: '7d', label: '7 Hari' },
                        { id: '30d', label: '30 Hari' },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyDatePreset(preset.id)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          newsDatePreset === preset.id
                            ? 'bg-[#6366F1] text-white'
                            : 'border border-[#242938] bg-[#181C27] text-slate-300 hover:text-white'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <select
                    aria-label="Urutan berita"
                    value={newsSortOrder}
                    onChange={(e) => {
                      const nextSort = e.target.value === 'oldest' ? 'oldest' : 'latest';
                      setNewsSortOrder(nextSort);
                      if (nextSort === 'oldest') {
                        setKronikMode('chronology');
                      }
                      void runNewsSearch({ sortOrder: nextSort });
                    }}
                    className="rounded border border-[#242938] bg-[#090B10] px-2 py-1 text-[11px] text-slate-200 focus:border-[#6366F1] focus:outline-none"
                  >
                    <option value="latest">Urutkan: Terbaru</option>
                    <option value="oldest">Urutkan: Kronologi (Awal → Terbaru)</option>
                  </select>
                  <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                    <input
                      type="date"
                      aria-label="Tanggal mulai berita"
                      value={newsDateFrom}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewsDateFrom(val);
                        setNewsDatePreset(val || newsDateTo ? 'custom' : 'all');
                      }}
                      className="rounded border border-[#242938] bg-[#090B10] px-2 py-1 text-[11px] text-slate-200 focus:border-[#6366F1] focus:outline-none"
                    />
                    <span className="text-[11px] text-slate-500">s/d</span>
                    <input
                      type="date"
                      aria-label="Tanggal akhir berita"
                      value={newsDateTo}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewsDateTo(val);
                        setNewsDatePreset(newsDateFrom || val ? 'custom' : 'all');
                      }}
                      className="rounded border border-[#242938] bg-[#090B10] px-2 py-1 text-[11px] text-slate-200 focus:border-[#6366F1] focus:outline-none"
                    />
                    {(newsDateFrom || newsDateTo) && (
                      <button
                        type="button"
                        onClick={() => void runNewsSearch()}
                        className="rounded border border-[#6366F1]/50 bg-[#6366F1]/20 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-[#6366F1]/30"
                      >
                        Terapkan
                      </button>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-12">
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Cari Topik Berita &amp; Foto (kosongkan untuk berita utama terkini)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newsQuery}
                      onChange={(e) => setNewsQuery(e.target.value)}
                      placeholder="Contoh: Ibu Kota Nusantara, gempa bumi, AI technology, harga emas, KPK..."
                      className="min-w-0 flex-1 rounded-lg border border-[#242938] bg-[#090B10] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#6366F1] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={newsLoading}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
                    >
                      {newsLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Globe className="h-3.5 w-3.5" />
                      )}
                      <span>{newsLoading ? 'Memuat...' : newsQuery.trim() ? 'Cari Berita' : 'Muat Terkini'}</span>
                    </button>
                  </div>
                </div>
              </form>

              {selectedNewsMeta && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#242938] bg-[#0D1017] px-3 py-2 text-[11px] text-slate-300">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      Sumber aktif: <strong className="text-white">{selectedNewsMeta.label}</strong>
                    </span>
                    {!newsLoading && newsArticles.length > 0 && (
                      <span className="text-indigo-300">· {newsArticles.length} berita</span>
                    )}
                    {newsQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewsQuery('');
                          void runNewsSearch({ q: '' });
                        }}
                        className="rounded border border-[#242938] bg-[#141824] px-2 py-0.5 text-[10px] text-slate-300 hover:border-[#6366F1] hover:text-white"
                      >
                        Reset kata kunci
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                      <input
                        type="checkbox"
                        checked={newsPhotosOnly}
                        onChange={(e) => setNewsPhotosOnly(e.target.checked)}
                        className="rounded border-slate-600 bg-slate-900 text-indigo-500"
                      />
                      <span>Hanya yang berfoto</span>
                    </label>
                    <span className="text-slate-400">
                      {selectedNewsMeta.quotaLabel || 'Gratis'}
                      {selectedNewsMeta.requiresKey && !selectedNewsMeta.configured && selectedNewsMeta.envVar
                        ? ` · Atur ${selectedNewsMeta.envVar} di Settings > Secrets`
                        : ''}
                    </span>
                  </div>
                </div>
              )}

              {/* Multi-Article Selection Bar untuk Video Kronik */}
              {onCreateKronikFromNews && Object.keys(selectedNewsMap).length > 0 && (() => {
                const selectedList = Object.values(selectedNewsMap);
                const uniqueOutlets = new Set(selectedList.map((a) => a.sourceLabel)).size;
                return (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#6366F1]/50 bg-[#6366F1]/12 px-4 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-white">
                      {selectedList.length}/6 berita dipilih ({uniqueOutlets} media) untuk diriset menjadi Video Kronik
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-indigo-200/80">
                      {selectedList.map((a) => a.title).join(' · ')}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label="Mode Kronik Berita"
                      value={kronikMode}
                      disabled={creatingKronik}
                      onChange={(e) => setKronikMode(e.target.value as NewsKronikMode)}
                      className="rounded-lg border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
                    >
                      <option value="auto">Mode: Otomatis</option>
                      <option value="chronology">Mode: Timeline Kronologi</option>
                      <option value="multi-perspective">Mode: Multi-Sudut Pandang</option>
                      <option value="daily-digest">Mode: Rangkuman Harian</option>
                    </select>
                    <button
                      type="button"
                      disabled={creatingKronik}
                      onClick={() => setSelectedNewsMap({})}
                      className="rounded-lg border border-[#242938] bg-[#11141C] px-3 py-1.5 text-[11px] font-medium text-slate-300 hover:text-white"
                    >
                      Batal Pilih
                    </button>
                    <button
                      type="button"
                      disabled={creatingKronik}
                      onClick={() => void handleCreateKronikFromItems(selectedList)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
                    >
                      {creatingKronik ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Membaca Artikel...</span>
                        </>
                      ) : (
                        <>
                          <Clapperboard className="h-3.5 w-3.5" />
                          <span>Jadikan Video Kronik ({selectedList.length})</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
                );
              })()}

              {newsError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
                  {newsError}
                </div>
              )}

              {newsLoading && newsArticles.length === 0 && (
                <div className="flex items-center justify-center gap-2 rounded-xl border border-[#242938] bg-[#090B10]/70 py-12 text-xs text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                  <span>Mengambil berita terkini dari sumber Indonesia &amp; dunia...</span>
                </div>
              )}

              {(() => {
                const visibleNewsArticles = newsPhotosOnly
                  ? newsArticles.filter(
                      (a) => isHttpUrl(a.imageUrl) || (a.images || []).some(isHttpUrl)
                    )
                  : newsArticles;
                if (newsArticles.length > 0 && visibleNewsArticles.length === 0) {
                  return (
                    <div className="rounded-xl border border-dashed border-[#242938] bg-[#090B10]/60 px-6 py-8 text-center text-xs text-slate-400">
                      Tidak ada artikel yang menyertakan foto langsung. Matikan filter <strong>Hanya yang berfoto</strong> atau klik <strong>Foto Artikel</strong> untuk mengekstrak foto dari halaman beritanya.
                    </div>
                  );
                }
                if (visibleNewsArticles.length === 0) return null;
                return (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {visibleNewsArticles.map((art) => {
                    const validPhotos = (art.images || []).filter(isHttpUrl);
                    const mainImg = isHttpUrl(art.imageUrl) ? art.imageUrl : validPhotos[0] || null;
                    const isExtracting = extractingArticleId === art.id;
                    const isReading = readingArticleId === art.id;
                    const isExpanded = expandedPhotosId === art.id;
                    const isSelectedForKronik = Boolean(selectedNewsMap[art.url]);
                    const timeLabel = formatNewsRelativeTime(art.publishedAt);
                    const isoDateBadge = art.publishedAt ? art.publishedAt.slice(0, 10) : '';

                    return (
                      <div
                        key={art.id}
                        className={`flex flex-col overflow-hidden rounded-lg border transition-colors ${
                          isSelectedForKronik
                            ? 'border-[#6366F1] bg-[#1B2032]'
                            : 'border-[#242938] bg-[#181C27] hover:border-[#6366F1]/60'
                        }`}
                      >
                        <div className="flex gap-3 p-3">
                          <div className="relative h-24 w-32 shrink-0 overflow-hidden rounded-md border border-[#242938] bg-[#090B10]">
                            {mainImg ? (
                              <img
                                src={mainImg}
                                alt={art.title}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-600">
                                <Newspaper className="h-5 w-5" />
                                <span className="text-[9px]">Tanpa Foto</span>
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                              <span className="truncate font-semibold text-indigo-300">
                                {art.sourceLabel} · {art.region === 'id' ? 'Indonesia' : 'Global'}
                              </span>
                              {(isoDateBadge || timeLabel) && (
                                <span className="shrink-0 font-mono text-[10px]">
                                  {isoDateBadge && timeLabel && isoDateBadge !== timeLabel
                                    ? `${isoDateBadge} · ${timeLabel}`
                                    : timeLabel || isoDateBadge}
                                </span>
                              )}
                            </div>
                            <h3 className="mt-1 line-clamp-2 text-xs font-semibold leading-snug text-white">
                              {art.title}
                            </h3>
                            {art.summary && (
                              <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-400">
                                {art.summary}
                              </p>
                            )}
                          </div>
                        </div>

                        {isExpanded && validPhotos.length > 0 && (
                          <div className="border-t border-[#242938] bg-[#0D1017] px-3 py-2">
                            <p className="mb-1.5 text-[10px] font-medium text-slate-400">
                              Foto dari artikel ({validPhotos.length})
                              {pickerMode !== 'news-kronik' ? ' — klik untuk memasang:' : ':'}
                            </p>
                            <div className="flex gap-2 overflow-x-auto pb-1">
                              {validPhotos.map((photoUrl) => (
                                <button
                                  key={photoUrl}
                                  type="button"
                                  disabled={Boolean(applyingUrl) || pickerMode === 'news-kronik'}
                                  onClick={() => {
                                    if (pickerMode === 'news-kronik') return;
                                    void handleApplyExternalPhoto(photoUrl, {
                                      title: art.title,
                                      sourceLabel: art.sourceLabel,
                                    });
                                  }}
                                  className="relative h-16 w-24 shrink-0 overflow-hidden rounded border border-[#242938] hover:border-indigo-400 disabled:cursor-default"
                                >
                                  <img
                                    src={photoUrl}
                                    alt={art.title}
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover"
                                  />
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-[#242938] bg-[#111520] px-3 py-2">
                          {pickerMode !== 'news-kronik' && mainImg && (
                            <button
                              type="button"
                              disabled={Boolean(applyingUrl)}
                              onClick={() =>
                                void handleApplyExternalPhoto(mainImg, {
                                  title: art.title,
                                  sourceLabel: art.sourceLabel,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded bg-[#6366F1] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
                            >
                              {applyingUrl === mainImg ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Check className="h-3 w-3" />
                              )}
                              <span>Pasang Foto</span>
                            </button>
                          )}

                          {pickerMode !== 'news-kronik' && mainImg && onApplyImageAsNewLayer && (
                            <button
                              type="button"
                              disabled={Boolean(applyingUrl)}
                              onClick={() =>
                                void handleApplyExternalPhoto(mainImg, {
                                  title: art.title,
                                  sourceLabel: art.sourceLabel,
                                  asNewLayer: true,
                                })
                              }
                              title="Tambahkan sebagai foto melayang baru di atas adegan"
                              className="inline-flex items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 py-1 text-[11px] font-medium text-indigo-200 hover:border-[#6366F1]/60 disabled:opacity-50"
                            >
                              <Layers className="h-3 w-3" />
                              <span>+ Layer</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isReading}
                            onClick={() => void handleReadFullArticle(art)}
                            className="inline-flex items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#6366F1]/60 disabled:opacity-50"
                          >
                            {isReading ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <BookOpen className="h-3 w-3 text-indigo-300" />
                            )}
                            <span>{isReading ? 'Membaca...' : 'Baca Artikel'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isExtracting}
                            onClick={() => {
                              if (isExpanded) {
                                setExpandedPhotosId(null);
                              } else if (validPhotos.length > 1) {
                                setExpandedPhotosId(art.id);
                              } else {
                                void handleExtractArticlePhotos(art);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#6366F1]/60 disabled:opacity-50"
                          >
                            {isExtracting ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Camera className="h-3 w-3 text-indigo-300" />
                            )}
                            <span>
                              {isExtracting
                                ? 'Mengambil...'
                                : validPhotos.length > 1
                                  ? `Foto (${validPhotos.length})`
                                  : 'Foto Artikel'}
                            </span>
                          </button>

                          {pickerMode !== 'news-kronik' && (
                            <button
                              type="button"
                              onClick={() => handleSearchRelatedPhotosForArticle(art)}
                              className="inline-flex items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#6366F1]/60"
                            >
                              <Search className="h-3 w-3 text-slate-400" />
                              <span>Cari Foto Terkait</span>
                            </button>
                          )}

                          {pickerMode !== 'news-kronik' && onApplyNewsNarration && (
                            <button
                              type="button"
                              onClick={() => {
                                onApplyNewsNarration(art);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-950/30 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-900/40"
                            >
                              <FileText className="h-3 w-3" />
                              <span>Pakai ke Narasi</span>
                            </button>
                          )}

                          {onCreateKronikFromNews && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleToggleSelectNews(art)}
                                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                  isSelectedForKronik
                                    ? 'border-[#6366F1] bg-[#6366F1] text-white'
                                    : 'border-[#242938] bg-[#181C27] text-slate-200 hover:border-[#6366F1]/60'
                                }`}
                              >
                                <Check className="h-3 w-3" />
                                <span>{isSelectedForKronik ? 'Dipilih' : 'Pilih'}</span>
                              </button>

                              <button
                                type="button"
                                disabled={creatingKronik}
                                onClick={() => void handleCreateKronikFromItems([art])}
                                className="inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-950/40 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-900/50 disabled:opacity-50"
                              >
                                <Clapperboard className="h-3 w-3" />
                                <span>Jadikan Kronik</span>
                              </button>
                            </>
                          )}

                          {isHttpUrl(art.url) && (
                            <a
                              href={art.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Baca berita asli"
                              className="ml-auto inline-flex items-center gap-1 rounded border border-[#242938] bg-[#0D1017] px-2 py-1 text-[11px] text-slate-400 hover:border-slate-600 hover:text-slate-200"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                );
              })()}
            </div>
            )
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-400">
                    Provider AI Pembuat Gambar
                  </label>
                  <select
                    value={aiProvider}
                    onChange={(e) => {
                      const next = e.target.value as AiImageProviderId;
                      setAiProvider(next);
                      onChangeAiProvider(next);
                    }}
                    className="w-full rounded-lg border border-[#242938] bg-[#090B10] px-2.5 py-2 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                  >
                    <optgroup label="Gratis Tanpa API Key">
                      {keylessAi.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Kuota Harian Gratis (Secrets Server)">
                      {dailyQuotaAi.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} {p.configured ? '✓ Aktif' : `(Perlu ${p.envVar})`}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Provider Lainnya (Secrets Server)">
                      {paidAi.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} {p.configured ? '✓ Aktif' : `(Perlu ${p.envVar})`}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>

                <div className="flex flex-col justify-end">
                  {selectedAiMeta && (
                    <div className="rounded-lg border border-[#242938] bg-[#0D1017] px-3 py-2 text-[11px] text-slate-300">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          {selectedAiMeta.quotaLabel || (selectedAiMeta.free ? 'Gratis' : 'API Key')}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            selectedAiMeta.configured
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {selectedAiMeta.configured ? 'Siap Pakai' : `Perlu ${selectedAiMeta.envVar}`}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-400">
                  Deskripsi Visual / Prompt ({aspectRatio})
                </label>
                <textarea
                  rows={3}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Deskripsikan adegan atau objek visual yang ingin dibuat..."
                  className="w-full rounded-lg border border-[#242938] bg-[#090B10] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#6366F1] focus:outline-none"
                />
                <p className="mt-1 truncate text-[10px] text-slate-500">
                  Gaya proyek diterapkan otomatis: {stylePrompt}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={generating}
                  onClick={handleGenerateAi}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
                >
                  {generating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>{generating ? 'Sedang Membuat Gambar...' : 'Generate Gambar AI'}</span>
                </button>
                {generatedPreviewUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      onApplyImage(generatedPreviewUrl, {
                        title: aiPrompt.slice(0, 48),
                        sourceLabel: generatedProviderLabel,
                      });
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Pasang ke Adegan</span>
                  </button>
                )}
              </div>

              {genError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
                  {genError}
                </div>
              )}

              {generatedPreviewUrl && (
                <div className="overflow-hidden rounded-xl border border-[#242938] bg-[#090B10] p-3">
                  <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
                    <span>Pratinjau Hasil AI ({generatedProviderLabel})</span>
                  </div>
                  <img
                    src={generatedPreviewUrl}
                    alt="Hasil AI"
                    className="mx-auto max-h-[340px] rounded-lg object-contain"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
