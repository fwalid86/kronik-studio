import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  BookOpen,
  Calendar,
  Camera,
  Check,
  Clapperboard,
  Download,
  ExternalLink,
  FileSearch,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Newspaper,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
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
  NewsProviderHealthReport,
  NewsProviderId,
  NewsRegion,
  NewsStoryboardSource,
  NewsTrendRadar,
  ProviderStatus,
  VisualStoryContext,
} from '../../shared/comicTypes';
import {
  downloadFreeImageOnServer,
  extractNewsPhotosOnServer,
  fetchFullNewsArticleOnServer,
  fetchNewsHealthReport,
  generateComicImageOnServer,
  refineVisualPromptOnServer,
  searchFreeImageOnServer,
  searchNewsOnServer,
  type FreeImageCandidateInfo,
} from '../../utils/studioApi';
import {
  exportNewsResearchAsCsv,
  exportNewsResearchAsJson,
} from '../../utils/newsExport';
import { VisualEvidenceBrowser } from './VisualEvidenceBrowser';

export type VisualStudioTab = 'search' | 'news' | 'generate' | 'evidence';

interface VisualSearchGenModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  sceneId: string;
  shotId?: string;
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
  storyContext?: VisualStoryContext;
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
  shotId,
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
  storyContext,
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
  const [newsRadar, setNewsRadar] = useState<NewsTrendRadar | null>(null);
  const [dedupByEvent, setDedupByEvent] = useState(false);
  const [showRadarPanel, setShowRadarPanel] = useState(true);
  const [showHealthPanel, setShowHealthPanel] = useState(false);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthReport, setHealthReport] = useState<NewsProviderHealthReport | null>(null);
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
  const [refiningPrompt, setRefiningPrompt] = useState(false);
  const [resolvedPromptHint, setResolvedPromptHint] = useState<string | null>(null);

  const loadHealthReport = useCallback(
    async (refresh = false) => {
      setHealthLoading(true);
      setHealthError(null);
      try {
        const res = await fetchNewsHealthReport({ region: newsRegion, refresh });
        setHealthReport(res.report);
      } catch (err) {
        setHealthError(err instanceof Error ? err.message : 'Gagal memeriksa kesehatan sumber.');
      } finally {
        setHealthLoading(false);
      }
    },
    [newsRegion]
  );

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
        setNewsRadar(res.radar || null);
        if (!res.articles || res.articles.length === 0) {
          setNewsError('Belum ada berita yang cocok untuk filter, rentang tanggal, atau kata kunci ini.');
        }
      } catch (err) {
        setNewsArticles([]);
        setNewsRadar(null);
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
    setResults([]);
    setExpandedPhotosId(null);
    setApplyingUrl(null);
    setSearchError(null);
    setGenError(null);
    setNewsError(null);
    setGeneratedPreviewUrl(null);
    setResolvedPromptHint(null);
    setReaderArticle(null);
    setReaderSourceItem(null);
    setSelectedNewsMap({});
    setCreatingKronik(false);
    const isPlaceholderTitle = (raw: string) =>
      /^(?:adegan\s*\d+|scene\s*\d+|shot\s*\d+|test(?:ing)?|coba|uji\s*coba|draft|untitled|tanpa\s*judul|pembukaan|pembuka|inti\s*cerita|penutup|prolog|epilog|intro|outro)$/i.test(
        raw.trim()
      );
    const cleanedInitNewsQ =
      (defaultTab === 'news' || pickerMode === 'news-kronik') &&
      initialQuery &&
      !isPlaceholderTitle(initialQuery)
        ? initialQuery.trim()
        : '';
    if (defaultTab === 'news' || pickerMode === 'news-kronik') {
      if (cleanedInitNewsQ) {
        setNewsQuery(cleanedInitNewsQ);
        setNewsArticles([]);
        void runNewsSearch({ q: cleanedInitNewsQ });
      } else if (newsQuery.trim() || newsArticles.length === 0) {
        setNewsQuery('');
        setNewsArticles([]);
        void runNewsSearch({ q: '' });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultTab, pickerMode, sceneId, initialQuery, initialPrompt, narrationText, initialFreeProvider, initialAiProvider]);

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

  const handleRefinePromptWithContext = async () => {
    const prompt = aiPrompt.trim() || narrationText.trim();
    if (!prompt) {
      setGenError('Tuliskan deskripsi visual atau narasi terlebih dahulu.');
      return;
    }
    setRefiningPrompt(true);
    setGenError(null);
    try {
      const res = await refineVisualPromptOnServer({
        prompt,
        narrationText: narrationText || prompt,
        stylePrompt,
        aspectRatio,
        storyContext,
      });
      if (res.resolvedPrompt) {
        setAiPrompt(res.resolvedPrompt);
        setResolvedPromptHint(res.resolvedPrompt);
      }
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Gagal memperjelas prompt dengan konteks.');
    } finally {
      setRefiningPrompt(false);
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
        storyContext,
      });
      setGeneratedPreviewUrl(res.imageUrl);
      if (res.resolvedPrompt) {
        setResolvedPromptHint(res.resolvedPrompt);
      }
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
              onClick={() => setActiveTab('evidence')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === 'evidence'
                  ? 'bg-[#6366F1] text-white'
                  : 'border border-indigo-500/40 bg-indigo-950/35 text-indigo-200 hover:text-white'
              }`}
            >
              <FileSearch className="h-3.5 w-3.5" />
              <span>Riset Bukti</span>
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
                      <span className="text-indigo-300">
                        · {newsArticles.length} berita
                        {newsRadar ? ` (${newsRadar.uniqueOutlets} media)` : ''}
                      </span>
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
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                      <input
                        type="checkbox"
                        checked={newsPhotosOnly}
                        onChange={(e) => setNewsPhotosOnly(e.target.checked)}
                        className="rounded border-slate-600 bg-slate-900 text-indigo-500"
                      />
                      <span>Hanya berfoto</span>
                    </label>
                    <label
                      className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300"
                      title="Gabungkan berita dengan peristiwa yang sama dari berbagai media"
                    >
                      <input
                        type="checkbox"
                        checked={dedupByEvent}
                        onChange={(e) => setDedupByEvent(e.target.checked)}
                        className="rounded border-slate-600 bg-slate-900 text-indigo-500"
                      />
                      <span>Kelompokkan peristiwa sama</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !showHealthPanel;
                        setShowHealthPanel(next);
                        if (next && !healthReport && !healthLoading) {
                          void loadHealthReport(false);
                        }
                      }}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                        showHealthPanel
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                          : 'border-[#242938] bg-[#141824] text-slate-300 hover:border-[#6366F1] hover:text-white'
                      }`}
                    >
                      <Activity className="h-3 w-3" />
                      <span>Kesehatan Sumber</span>
                    </button>
                    {newsArticles.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowRadarPanel((v) => !v)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                            showRadarPanel
                              ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200'
                              : 'border-[#242938] bg-[#141824] text-slate-300 hover:border-[#6366F1] hover:text-white'
                          }`}
                        >
                          <BarChart3 className="h-3 w-3" />
                          <span>Radar Tren</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportNewsResearchAsJson(newsArticles, newsRadar, newsQuery)
                          }
                          title="Unduh hasil riset berita terstruktur dalam format JSON"
                          className="inline-flex items-center gap-1 rounded border border-[#242938] bg-[#141824] px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-[#6366F1] hover:text-white"
                        >
                          <Download className="h-3 w-3" />
                          <span>JSON</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => exportNewsResearchAsCsv(newsArticles, newsQuery)}
                          title="Unduh hasil riset berita dalam format CSV (Excel)"
                          className="inline-flex items-center gap-1 rounded border border-[#242938] bg-[#141824] px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-[#6366F1] hover:text-white"
                        >
                          <Download className="h-3 w-3" />
                          <span>CSV</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Dashboard Kesehatan Sumber Berita (--health-report) */}
              {showHealthPanel && (
                <div className="space-y-3 rounded-xl border border-[#242938] bg-[#0D1017] p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Activity className="h-4 w-4 text-emerald-400" />
                      <div>
                        <p className="font-semibold text-white">
                          Laporan Kesehatan Sumber Berita
                        </p>
                        <p className="text-[10px] text-slate-400">
                          Klik media yang aktif untuk langsung memfilter pencarian berita.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {healthReport && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-300">
                            {healthReport.healthyCount} Sehat
                          </span>
                          {healthReport.slowCount > 0 && (
                            <span className="rounded bg-amber-500/15 px-2 py-0.5 font-medium text-amber-300">
                              {healthReport.slowCount} Lambat
                            </span>
                          )}
                          {(healthReport.emptyCount + healthReport.errorCount) > 0 && (
                            <span className="rounded bg-rose-500/15 px-2 py-0.5 font-medium text-rose-300">
                              {healthReport.emptyCount + healthReport.errorCount} Gangguan/Kosong
                            </span>
                          )}
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={healthLoading}
                        onClick={() => void loadHealthReport(true)}
                        className="inline-flex items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-[#6366F1] disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${healthLoading ? 'animate-spin' : ''}`} />
                        <span>{healthLoading ? 'Memeriksa...' : 'Cek Ulang'}</span>
                      </button>
                    </div>
                  </div>

                  {healthError && (
                    <div className="rounded border border-rose-500/30 bg-rose-950/30 px-2.5 py-1.5 text-[11px] text-rose-300">
                      {healthError}
                    </div>
                  )}

                  {healthLoading && !healthReport ? (
                    <div className="flex items-center justify-center gap-2 py-6 text-[11px] text-slate-400">
                      <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                      <span>Menguji respons seluruh sumber media secara paralel...</span>
                    </div>
                  ) : healthReport ? (
                    <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                      {healthReport.items.map((item) => {
                        const badgeCls =
                          item.status === 'ok'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : item.status === 'slow'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              : item.status === 'unconfigured'
                                ? 'bg-slate-700/30 text-slate-400 border-slate-600/30'
                                : 'bg-rose-500/15 text-rose-300 border-rose-500/30';
                        const statusText =
                          item.status === 'ok'
                            ? 'Sehat'
                            : item.status === 'slow'
                              ? 'Lambat'
                              : item.status === 'empty'
                                ? 'Kosong'
                                : item.status === 'unconfigured'
                                  ? 'Perlu Key'
                                  : 'Error';
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setNewsProvider(item.id);
                              setShowHealthPanel(false);
                              void runNewsSearch({ provider: item.id });
                            }}
                            className="flex items-center justify-between gap-2 rounded-lg border border-[#242938] bg-[#141824] px-2.5 py-1.5 text-left transition-colors hover:border-[#6366F1]/60"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[11px] font-medium text-slate-100">
                                {item.label.split(' (')[0]}
                              </p>
                              <p className="truncate font-mono text-[10px] text-slate-400">
                                {item.status === 'unconfigured'
                                  ? item.error
                                  : `${item.latencyMs}ms · ${item.sampleCount} berita`}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold ${badgeCls}`}
                            >
                              {statusText}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              )}

              {/* Panel Radar Tren & Statistik Topik */}
              {showRadarPanel && newsRadar && newsRadar.totalArticles >= 2 && (
                <div className="space-y-3 rounded-xl border border-[#242938] bg-[#0D1017] p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-indigo-400" />
                      <span className="font-semibold text-white">
                        Radar Tren &amp; Sebaran Liputan ({newsRadar.totalArticles} artikel · {newsRadar.uniqueOutlets} media)
                      </span>
                      {newsRadar.dateSpan.earliest && newsRadar.dateSpan.latest && (
                        <span className="rounded bg-[#181C27] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                          {newsRadar.dateSpan.earliest === newsRadar.dateSpan.latest
                            ? newsRadar.dateSpan.latest
                            : `${newsRadar.dateSpan.earliest} → ${newsRadar.dateSpan.latest}`}
                        </span>
                      )}
                    </div>

                    {onCreateKronikFromNews && (
                      <button
                        type="button"
                        disabled={creatingKronik}
                        onClick={() => {
                          const diverse: NewsArticleItem[] = [];
                          const usedCluster = new Set<string>();
                          const usedOutlet = new Set<string>();
                          for (const art of newsArticles) {
                            const cKey = art.clusterId || art.url;
                            if (!usedCluster.has(cKey) && !usedOutlet.has(art.sourceLabel)) {
                              usedCluster.add(cKey);
                              usedOutlet.add(art.sourceLabel);
                              diverse.push(art);
                              if (diverse.length >= 6) break;
                            }
                          }
                          for (const art of newsArticles) {
                            if (diverse.length >= 6) break;
                            if (!diverse.some((d) => d.url === art.url)) diverse.push(art);
                          }
                          void handleCreateKronikFromItems(diverse);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#6366F1] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#4F46E5] disabled:opacity-50"
                      >
                        <Clapperboard className="h-3 w-3" />
                        <span>Buat Video Kronik + Kartu Tren</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    {/* Media Teraktif */}
                    <div className="rounded-lg border border-[#242938] bg-[#141824] p-2.5">
                      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Media Teraktif
                      </p>
                      <div className="space-y-1">
                        {newsRadar.topOutlets.slice(0, 4).map((o) => (
                          <div key={o.label} className="space-y-0.5">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="truncate text-slate-200">{o.label}</span>
                              <span className="font-mono text-indigo-300">
                                {o.count} ({o.sharePct}%)
                              </span>
                            </div>
                            <div className="h-1 w-full overflow-hidden rounded-full bg-[#090B10]">
                              <div
                                className="h-full rounded-full bg-[#6366F1]"
                                style={{ width: `${Math.max(8, o.sharePct)}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Kata Kunci & Klaster Peristiwa */}
                    <div className="rounded-lg border border-[#242938] bg-[#141824] p-2.5">
                      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Kata Kunci Dominan (klik untuk filter)
                      </p>
                      <div className="flex flex-wrap gap-1">
                        {newsRadar.topKeywords.slice(0, 8).map((kw) => (
                          <button
                            key={kw.word}
                            type="button"
                            onClick={() => {
                              setNewsQuery(kw.word);
                              void runNewsSearch({ q: kw.word });
                            }}
                            className="rounded border border-[#242938] bg-[#0D1017] px-2 py-0.5 text-[10px] text-slate-200 hover:border-[#6366F1] hover:text-indigo-200"
                          >
                            {kw.word}{' '}
                            <span className="font-mono text-indigo-300">×{kw.count}</span>
                          </button>
                        ))}
                      </div>
                      {newsRadar.eventClusters.some((c) => c.articleCount > 1) && (
                        <p className="mt-2 text-[10px] text-emerald-300">
                          {newsRadar.eventClusters.filter((c) => c.articleCount > 1).length} peristiwa diliput multi-media
                        </p>
                      )}
                    </div>

                    {/* Sebaran Tanggal & Nada Liputan */}
                    <div className="rounded-lg border border-[#242938] bg-[#141824] p-2.5">
                      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Nada Liputan &amp; Sebaran Tanggal
                      </p>
                      <div className="mb-2 flex items-center gap-1.5 text-[10px]">
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                          +{newsRadar.sentimentCounts.positive} Positif
                        </span>
                        <span className="rounded bg-slate-600/25 px-1.5 py-0.5 text-slate-300">
                          {newsRadar.sentimentCounts.neutral} Netral
                        </span>
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                          !{newsRadar.sentimentCounts.negative} Kritis
                        </span>
                      </div>
                      {newsRadar.timelineBuckets.length > 0 && (
                        <div className="flex h-8 items-end gap-1 pt-1">
                          {(() => {
                            const maxC = Math.max(
                              1,
                              ...newsRadar.timelineBuckets.map((b) => b.count)
                            );
                            return newsRadar.timelineBuckets.map((b) => (
                              <div
                                key={b.date}
                                title={`${b.date}: ${b.count} berita`}
                                className="flex-1 rounded-t bg-indigo-500/60 hover:bg-indigo-400"
                                style={{
                                  height: `${Math.max(18, Math.round((b.count / maxC) * 100))}%`,
                                }}
                              />
                            ));
                          })()}
                        </div>
                      )}
                    </div>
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
                const photoFiltered = newsPhotosOnly
                  ? newsArticles.filter(
                      (a) => isHttpUrl(a.imageUrl) || (a.images || []).some(isHttpUrl)
                    )
                  : newsArticles;
                const visibleNewsArticles = dedupByEvent
                  ? (() => {
                      const seenClusters = new Set<string>();
                      return photoFiltered.filter((a) => {
                        const cKey = a.clusterId || a.url;
                        if (seenClusters.has(cKey)) return false;
                        seenClusters.add(cKey);
                        return true;
                      });
                    })()
                  : photoFiltered;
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
                            {art.clusterOutlets && art.clusterOutlets.length > 1 && (
                              <p className="mt-1 truncate text-[10px] text-emerald-300/90">
                                Diliput {art.clusterOutlets.length} media: {art.clusterOutlets.slice(0, 3).join(', ')}
                                {art.clusterOutlets.length > 3 ? ` +${art.clusterOutlets.length - 3}` : ''}
                              </p>
                            )}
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
          ) : activeTab === 'evidence' ? (
            <VisualEvidenceBrowser
              projectId={projectId}
              sceneId={sceneId}
              sceneTitle={sceneTitle}
              narrationText={narrationText}
              shotId={shotId}
              initialQuery={initialQuery}
              targetLabel={targetLabel}
              onApplyImage={(imageUrl, meta) => {
                onApplyImage(imageUrl, meta);
                onClose();
              }}
              onApplyImageAsNewLayer={
                onApplyImageAsNewLayer
                  ? (imageUrl, meta) => {
                      onApplyImageAsNewLayer(imageUrl, meta);
                      onClose();
                    }
                  : undefined
              }
              onClose={onClose}
            />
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

              {storyContext && (storyContext.projectTitle || storyContext.fullSceneNarration || storyContext.yearLocation) && (
                <div className="rounded-lg border border-indigo-500/25 bg-indigo-950/20 px-3 py-2 text-[11px] text-slate-300">
                  <div className="flex flex-wrap items-center gap-1.5 font-medium text-indigo-200">
                    <span>Konteks Cerita Aktif:</span>
                    {storyContext.projectTitle && (
                      <span className="text-white">{storyContext.projectTitle}</span>
                    )}
                    {storyContext.yearLocation && (
                      <span className="text-slate-400">· {storyContext.yearLocation}</span>
                    )}
                    {storyContext.layerRole && (
                      <span className="text-emerald-300">
                        · {storyContext.layerRole === 'object' ? 'Objek Melayang' : 'Latar Adegan'}
                      </span>
                    )}
                  </div>
                  {storyContext.fullSceneNarration && (
                    <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-slate-400">
                      Narasi utuh adegan otomatis dipakai AI untuk mencegah ambiguitas kata ganti/potongan subtitle: “{storyContext.fullSceneNarration}”
                    </p>
                  )}
                </div>
              )}

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-[11px] font-medium text-slate-400">
                    Deskripsi Visual / Prompt ({aspectRatio})
                  </label>
                  <button
                    type="button"
                    disabled={refiningPrompt || generating}
                    onClick={handleRefinePromptWithContext}
                    className="inline-flex items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 py-0.5 text-[10px] font-medium text-indigo-300 hover:border-indigo-400/60 disabled:opacity-50"
                  >
                    {refiningPrompt ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Wand2 className="h-3 w-3" />
                    )}
                    <span>{refiningPrompt ? 'Memperjelas...' : 'Perjelas dgn Konteks'}</span>
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Deskripsikan adegan atau objek visual (kata ganti/potongan subtitle otomatis dipahami dari konteks adegan)..."
                  className="w-full rounded-lg border border-[#242938] bg-[#090B10] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#6366F1] focus:outline-none"
                />
                <p className="mt-1 truncate text-[10px] text-slate-500">
                  Gaya proyek diterapkan otomatis: {stylePrompt}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={generating || refiningPrompt}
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
                  {resolvedPromptHint && (
                    <p className="mt-2 rounded bg-[#111520] px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-400">
                      <span className="font-semibold text-slate-300">Prompt kontekstual:</span> {resolvedPromptHint}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
