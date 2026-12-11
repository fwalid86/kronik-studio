import type {
  AiImageProviderId,
  AspectRatioMode,
  ComicProject,
  FreeImageProviderId,
  NarrationStyleId,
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
  TtsProviderId,
  VisualSourceMode,
  VisualStoryContext,
} from '../shared/comicTypes';
import type { SocialCaptionResult, SocialPlatform } from '../shared/socialCaption';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const rawText = await res.text().catch(() => '');
  let data: (T & { error?: string }) | null = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText) as T & { error?: string };
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    throw new Error(data?.error || `Permintaan gagal (${res.status}).`);
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Respons server tidak valid atau terputus sebelum selesai.');
  }
  return data;
}

function uploadFormDataWithProgress<T>(
  url: string,
  body: FormData,
  onProgress?: (percent: number) => void
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    if (onProgress) {
      onProgress(5);
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(95, Math.max(5, Math.round((ev.loaded / ev.total) * 95)));
          onProgress(pct);
        }
      };
    }
    xhr.onload = () => {
      let data = {} as T & { error?: string };
      try {
        data = JSON.parse(xhr.responseText || '{}') as T & { error?: string };
      } catch {
        // biarkan kosong
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve(data);
      } else {
        reject(new Error(data.error || `Permintaan gagal (${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error('Koneksi terputus saat mengunggah berkas.'));
    xhr.onabort = () => reject(new Error('Unggahan dibatalkan.'));
    xhr.send(body);
  });
}

export async function fetchProviderCatalog(): Promise<ProviderStatus> {
  return apiJson<ProviderStatus>('/api/providers');
}

export async function fetchAllProjects(): Promise<ComicProject[]> {
  const res = await apiJson<{ projects: ComicProject[] }>('/api/projects');
  return res.projects;
}

export async function createProjectOnServer(
  title: string,
  aspectRatio: AspectRatioMode,
  customProject?: ComicProject
): Promise<ComicProject> {
  const res = await apiJson<{ project: ComicProject }>('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(customProject ?? { title, aspectRatio }),
  });
  return res.project;
}

export async function saveProjectOnServer(project: ComicProject): Promise<ComicProject> {
  const res = await apiJson<{ project: ComicProject }>(
    `/api/projects/${encodeURIComponent(project.id)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(project),
    }
  );
  return res.project;
}

export interface AssetLibraryItem {
  filename: string;
  url: string;
  size: number;
  updatedAt: string;
  folder?: string;
  tags?: string[];
  favorite?: boolean;
  lastUsedAt?: string;
}

export async function fetchAssetLibrary(): Promise<AssetLibraryItem[]> {
  const res = await apiJson<{ assets: AssetLibraryItem[] }>('/api/assets');
  return res.assets;
}

export async function uploadAssetToLibrary(
  file: File,
  onProgress?: (percent: number) => void
): Promise<AssetLibraryItem> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await uploadFormDataWithProgress<{
    filename: string;
    url: string;
    mimeType: string;
  }>('/api/assets', fd, onProgress);
  return { filename: res.filename, url: res.url, size: 0, updatedAt: new Date().toISOString() };
}

export async function updateAssetMetaOnServer(
  filename: string,
  patch: { folder?: string; tags?: string[]; favorite?: boolean; touch?: boolean }
): Promise<void> {
  await apiJson<{ ok: boolean }>(`/api/assets/${encodeURIComponent(filename)}/meta`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export async function deleteAssetFromLibrary(filename: string): Promise<void> {
  await apiJson<{ ok: boolean }>(`/api/assets/${encodeURIComponent(filename)}`, {
    method: 'DELETE',
  });
}

export async function deleteProjectOnServer(projectId: string): Promise<void> {
  await apiJson<{ ok: boolean }>(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
  });
}

export async function uploadProjectMedia(
  projectId: string,
  file: File,
  onProgress?: (percent: number) => void
): Promise<{
  url: string;
  filename: string;
  mimeType: string;
  durationSec: number;
}> {
  const fd = new FormData();
  fd.append('file', file);
  return uploadFormDataWithProgress(
    `/api/upload/${encodeURIComponent(projectId)}`,
    fd,
    onProgress
  );
}

export async function generateTtsOnServer(params: {
  projectId: string;
  sceneId: string;
  text: string;
  provider: TtsProviderId;
  voice: string;
  style?: NarrationStyleId;
  stylePrompt?: string;
}): Promise<{
  audioUrl: string;
  durationSec: number;
  provider: TtsProviderId;
  voice: string;
  wordTimings?: Array<{ word: string; start: number; end: number }>;
  cached?: boolean;
  cacheKey?: string;
  cachedAt?: string;
}> {
  const res = await apiJson<{
    audioUrl: string;
    durationSec: number;
    provider: TtsProviderId;
    voice: string;
    wordTimings: Array<{ word: string; start: number; end: number }>;
    cached?: boolean;
    cacheKey?: string;
    cachedAt?: string;
  }>('/api/tts/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  notifyTtsCacheUpdates();
  return res;
}

const ttsCacheListeners = new Set<() => void>();

export function subscribeTtsCacheUpdates(listener: () => void): () => void {
  ttsCacheListeners.add(listener);
  return () => {
    ttsCacheListeners.delete(listener);
  };
}

export function notifyTtsCacheUpdates(): void {
  for (const fn of ttsCacheListeners) {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  }
}

export interface TtsCacheEntryInfo {
  key: string;
  audioUrl?: string;
  provider: TtsProviderId;
  voice: string;
  text: string;
  durationSec: number;
  bytes: number;
  createdAt: string;
  lastUsedAt: string;
  projectId: string;
  sceneId: string;
  isBatch?: boolean;
  sceneCount?: number;
  batchSegments?: Array<{
    sceneId: string;
    title?: string;
    text: string;
    startSec: number;
    endSec: number;
  }>;
}

export interface TtsCacheResponse {
  entries: TtsCacheEntryInfo[];
  summary: { count: number; bytes: number };
}

export interface AudioSilenceIntervalInfo {
  start: number;
  end: number;
  mid: number;
  duration: number;
}

export interface BatchTtsSegmentResult {
  sceneId: string;
  startSec: number;
  endSec: number;
  audioUrl: string;
  durationSec: number;
  snappedToSilence?: boolean;
  wordTimings: Array<{ word: string; start: number; end: number }>;
}

export interface BatchTtsResponse {
  masterAudioUrl: string;
  masterDurationSec: number;
  provider: TtsProviderId;
  voice: string;
  cached: boolean;
  cacheKey?: string;
  silences: AudioSilenceIntervalInfo[];
  segments: BatchTtsSegmentResult[];
}

export async function generateBatchTtsOnServer(params: {
  projectId: string;
  scenes: Array<{ sceneId: string; title?: string; text: string }>;
  provider: TtsProviderId;
  voice: string;
  style?: NarrationStyleId;
  stylePrompt?: string;
  forceRegenerate?: boolean;
}): Promise<BatchTtsResponse> {
  const res = await apiJson<BatchTtsResponse>('/api/tts/batch-generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  notifyTtsCacheUpdates();
  return res;
}

export async function detectAudioSilencesOnServer(params: {
  audioUrl: string;
  scenes?: Array<{ sceneId: string; title?: string; text: string }>;
}): Promise<{
  durationSec: number;
  silences: AudioSilenceIntervalInfo[];
  boundaries?: Array<{
    sceneId: string;
    startSec: number;
    endSec: number;
    snappedToSilence: boolean;
  }>;
}> {
  return apiJson('/api/tts/detect-silences', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function splitAudioForScenesOnServer(params: {
  projectId: string;
  audioUrl: string;
  cacheKey?: string;
  segments: Array<{
    sceneId: string;
    title?: string;
    text: string;
    startSec: number;
    endSec: number;
  }>;
}): Promise<{
  masterAudioUrl: string;
  masterDurationSec: number;
  segments: BatchTtsSegmentResult[];
}> {
  const res = await apiJson<{
    masterAudioUrl: string;
    masterDurationSec: number;
    segments: BatchTtsSegmentResult[];
  }>('/api/tts/split-audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  notifyTtsCacheUpdates();
  return res;
}

export async function applyTtsCacheEntryToSceneOnServer(
  key: string,
  params: {
    projectId: string;
    sceneId: string;
    text?: string;
  }
): Promise<{
  audioUrl: string;
  durationSec: number;
  provider: TtsProviderId;
  voice: string;
  wordTimings: Array<{ word: string; start: number; end: number }>;
  cached: boolean;
  cacheKey: string;
}> {
  return apiJson(`/api/tts/cache/${encodeURIComponent(key)}/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function applySavedNarrationBatchOnServer(
  key: string,
  params: {
    projectId: string;
    scenes: Array<{ sceneId: string; title?: string; text: string }>;
  }
): Promise<BatchTtsResponse> {
  const res = await apiJson<BatchTtsResponse>(
    `/api/tts/cache/${encodeURIComponent(key)}/apply-batch`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }
  );
  notifyTtsCacheUpdates();
  return res;
}

export async function fetchTtsCache(): Promise<TtsCacheResponse> {
  return apiJson('/api/tts/cache');
}

export async function deleteTtsCacheEntryOnServer(
  key: string
): Promise<TtsCacheResponse & { ok: true }> {
  const res = await apiJson<TtsCacheResponse & { ok: true }>(
    `/api/tts/cache/${encodeURIComponent(key)}`,
    { method: 'DELETE' }
  );
  notifyTtsCacheUpdates();
  return res;
}

export async function clearTtsCacheOnServer(): Promise<
  TtsCacheResponse & { ok: true; deleted: number }
> {
  const res = await apiJson<TtsCacheResponse & { ok: true; deleted: number }>(
    '/api/tts/cache',
    { method: 'DELETE' }
  );
  notifyTtsCacheUpdates();
  return res;
}

export async function generateAutoBgmOnServer(params: {
  projectId: string;
  style?: string;
  atmosphere?: string;
}): Promise<{
  audioUrl: string;
  filename: string;
  moodKey: string;
  moodLabel: string;
  durationSec: number;
}> {
  return apiJson('/api/audio/auto-bgm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export interface FreeImageCandidateInfo {
  url: string;
  thumbUrl: string;
  title: string;
  source: Exclude<FreeImageProviderId, 'auto'>;
  sourceLabel: string;
  width: number;
  height: number;
  author?: string;
  license?: string;
  score: number;
}

export async function searchFreeImageOnServer(params: {
  query: string;
  keywords?: string;
  provider?: FreeImageProviderId;
  projectId?: string;
  sceneId?: string;
  excludeUrls?: string[];
  aspectRatio?: AspectRatioMode;
  limit?: number;
  previewOnly?: boolean;
}): Promise<{
  imageUrl: string;
  sourceUrl?: string;
  provider?: FreeImageProviderId;
  candidates?: string[];
  richCandidates?: FreeImageCandidateInfo[];
}> {
  return apiJson('/api/ai/search-free-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function downloadFreeImageOnServer(params: {
  projectId: string;
  sceneId?: string;
  sourceUrl: string;
}): Promise<{ imageUrl: string; sourceUrl: string }> {
  return apiJson('/api/ai/download-free-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function searchNewsOnServer(params: {
  query?: string;
  region?: NewsRegion;
  category?: NewsCategory;
  provider?: NewsProviderId;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  enrichImages?: boolean;
  sortOrder?: 'latest' | 'oldest';
}): Promise<{ articles: NewsArticleItem[]; total: number; radar?: NewsTrendRadar }> {
  return apiJson('/api/news/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function fetchNewsHealthReport(params?: {
  region?: NewsRegion;
  refresh?: boolean;
}): Promise<{ report: NewsProviderHealthReport }> {
  const qs = new URLSearchParams();
  if (params?.region) qs.set('region', params.region);
  if (params?.refresh) qs.set('refresh', '1');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiJson(`/api/news/health${suffix}`);
}

export async function fetchFullNewsArticleOnServer(
  url: string
): Promise<{ article: NewsFullArticle }> {
  return apiJson('/api/news/article', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
}

export async function extractNewsPhotosOnServer(
  url: string
): Promise<{ photos: string[] }> {
  return apiJson('/api/news/photos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
}

export async function generateComicImageOnServer(params: {
  projectId: string;
  sceneId: string;
  narrationText: string;
  customVisualPrompt?: string;
  stylePrompt: string;
  aspectRatio: AspectRatioMode;
  provider: AiImageProviderId;
  storyContext?: VisualStoryContext;
}): Promise<{
  imageUrl: string;
  provider: AiImageProviderId;
  resolvedPrompt?: string;
  contextSource?: 'gemini' | 'context-stitcher' | 'direct';
}> {
  return apiJson('/api/ai/generate-comic', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function refineVisualPromptOnServer(params: {
  prompt: string;
  narrationText?: string;
  stylePrompt: string;
  aspectRatio: AspectRatioMode;
  storyContext?: VisualStoryContext;
}): Promise<{
  resolvedPrompt: string;
  contextSource: 'gemini' | 'context-stitcher' | 'direct';
}> {
  return apiJson('/api/ai/refine-visual-prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function generateStoryboardOnServer(params: {
  topic: string;
  sceneCount: number;
  style?: string;
  narrationStyle?: NarrationStyleId;
  aspectRatio?: AspectRatioMode;
  visualMode?: VisualSourceMode;
  ttsVoice?: string;
  ttsProvider?: TtsProviderId;
  newsArticles?: NewsStoryboardSource[];
  newsAutoResearch?: boolean;
  newsDateFrom?: string;
  newsDateTo?: string;
  newsMode?: NewsKronikMode;
  newsIncludeTrendCard?: boolean;
}): Promise<{
  projectTitle: string;
  stylePreset?: string;
  comicStylePrompt?: string;
  sourceNewsArticles?: NewsStoryboardSource[];
  newsTrendRadar?: NewsTrendRadar;
  projectDirectives?: {
    aspectRatio?: AspectRatioMode;
    sceneCount?: number;
    visualMode?: VisualSourceMode;
    includeNewsPhotos?: boolean;
    ttsProvider?: TtsProviderId;
    ttsVoice?: string;
    voiceGender?: 'male' | 'female';
    narrationStyle?: NarrationStyleId;
    bgmEnabled?: boolean;
    bgmVolume?: number;
    subtitleEnabled?: boolean;
    interpretationSummary?: string;
  };
  subtitleStyle?: {
    bgStyle?: 'box' | 'line';
    bgColor?: string;
    bgOpacity?: number;
    wordByWord?: boolean;
    activeWordColor?: string;
    fontFamily?: 'sans' | 'serif' | 'mono';
  };
  scenes: Array<{
    title: string;
    yearLocation: string;
    narrationText: string;
    comicCaption: string;
    visualPrompt: string;
    atmosphere?: string;
    transition?: string;
    cameraSweepX?: number;
    cameraSweepY?: number;
    cameraMotionPreset?: string;
    vignetteIntensity?: number;
    colorGrading?: {
      brightness?: number;
      contrast?: number;
      saturation?: number;
      temperature?: number;
      tint?: number;
    };
    subtitleCues?: Array<{ start: number; end: number; text: string }>;
    shots?: Array<{
      narration: string;
      subtitlePhrases?: string[];
      visualPrompt: string;
      searchKeywords?: string;
      visualType?: string;
      layerRole?: 'background' | 'object';
      cameraMovement?: string;
      motionPreset?: string;
      fitMode?: 'cover' | 'contain';
      transitionIn?: string | { mode?: string; durationSec?: number };
      transitionOut?: string | { mode?: string; durationSec?: number };
      keyframes?: Array<Record<string, unknown>>;
      overlayObjects?: Array<Record<string, unknown>>;
    }>;
    overlayObjects?: Array<Record<string, unknown>>;
    textOverlays?: Array<Record<string, unknown>>;
    shapes?: Array<Record<string, unknown>>;
  }>;
}> {
  return apiJson('/api/ai/generate-storyboard', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function generateQuickScriptOnServer(params: {
  topic: string;
  sceneCount: number;
  style?: string;
  aspectRatio: AspectRatioMode;
  narrationStyle?: NarrationStyleId;
  visualMode?: VisualSourceMode;
  ttsVoice?: string;
  ttsProvider?: TtsProviderId;
  newsArticles?: NewsStoryboardSource[];
  newsAutoResearch?: boolean;
  newsDateFrom?: string;
  newsDateTo?: string;
  newsMode?: NewsKronikMode;
}): Promise<{
  projectTitle: string;
  stylePreset?: string;
  comicStylePrompt?: string;
  sourceNewsArticles?: NewsStoryboardSource[];
  newsTrendRadar?: NewsTrendRadar;
  projectDirectives?: {
    aspectRatio?: AspectRatioMode;
    sceneCount?: number;
    visualMode?: VisualSourceMode;
    includeNewsPhotos?: boolean;
    ttsProvider?: TtsProviderId;
    ttsVoice?: string;
    voiceGender?: 'male' | 'female';
    narrationStyle?: NarrationStyleId;
    bgmEnabled?: boolean;
    bgmVolume?: number;
    subtitleEnabled?: boolean;
    interpretationSummary?: string;
  };
  subtitleStyle?: {
    bgStyle?: 'box' | 'line';
    bgColor?: string;
    bgOpacity?: number;
    wordByWord?: boolean;
    activeWordColor?: string;
    fontFamily?: 'sans' | 'serif' | 'mono';
  };
  scenes: Array<{
    title: string;
    yearLocation: string;
    narrationText: string;
    comicCaption: string;
    visualPrompt: string;
    atmosphere?: string;
    transition?: string;
    cameraMotionPreset?: string;
    vignetteIntensity?: number;
    colorGrading?: {
      brightness?: number;
      contrast?: number;
      saturation?: number;
      temperature?: number;
      tint?: number;
    };
  }>;
}> {
  return apiJson('/api/ai/quick-script', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function planShotsFromCuesOnServer(params: {
  topic: string;
  style?: string;
  aspectRatio?: AspectRatioMode;
  visualMode?: VisualSourceMode;
  scenes: Array<{
    sceneIndex: number;
    sceneId: string;
    title: string;
    yearLocation?: string;
    narrationText: string;
    durationSec: number;
    cues: Array<{ cueIndex: number; start: number; end: number; text: string }>;
  }>;
}): Promise<{
  scenes: Array<import('../shared/quickShotPlanner').AiSceneCuePlanResult>;
}> {
  return apiJson('/api/ai/plan-shots-from-cues', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export type RenderAspectRatio = '9:16' | '16:9' | '1:1';

export type RenderStage =
  | 'queued'
  | 'prepare'
  | 'frames'
  | 'encoding'
  | 'done'
  | 'error'
  | 'cancelled';

export type RenderSpeedMode = 'fast' | 'balanced' | 'quality';

export interface ServerRenderJob {
  id: string;
  projectId: string;
  format: 'mp4' | 'webm';
  status: 'queued' | 'rendering' | 'encoding' | 'done' | 'error' | 'cancelled';
  stage: RenderStage;
  progress: number;
  message: string;
  outputUrl?: string;
  filename?: string;
  error?: string;
  outputAspectRatio?: string;
  speedMode?: RenderSpeedMode;
  etaSec?: number;
  timings?: Record<string, number>;
  logUrl?: string;
  outputPath?: string;
  startedAt?: string;
  finishedAt?: string;
}

export async function startRenderOnServer(
  project: ComicProject,
  format: 'mp4' | 'webm',
  quality: 'standard' | 'hd' | 'preview',
  aspectRatio?: RenderAspectRatio,
  options?: { sceneIndex?: number; includeAudio?: boolean; speedMode?: RenderSpeedMode }
): Promise<ServerRenderJob> {
  const res = await apiJson<{ job: ServerRenderJob }>('/api/render', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project,
      format,
      quality,
      aspectRatio,
      sceneIndex: options?.sceneIndex,
      includeAudio: options?.includeAudio,
      speedMode: options?.speedMode,
    }),
  });
  return res.job;
}

export async function revealRenderOutput(
  jobId: string
): Promise<{ ok: boolean; folder?: string }> {
  return apiJson(`/api/render/${encodeURIComponent(jobId)}/reveal`, { method: 'POST' });
}

export async function fetchTemplates(): Promise<
  Array<{
    id: string;
    name: string;
    createdAt: string;
    aspectRatio: AspectRatioMode;
    sceneCount: number;
  }>
> {
  const res = await apiJson<{
    templates: Array<{
      id: string;
      name: string;
      createdAt: string;
      aspectRatio: AspectRatioMode;
      sceneCount: number;
    }>;
  }>('/api/templates');
  return res.templates;
}

export async function saveProjectAsTemplate(
  name: string,
  project: ComicProject
): Promise<void> {
  await apiJson('/api/templates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, project }),
  });
}

export async function fetchTemplateProject(id: string): Promise<ComicProject> {
  const res = await apiJson<{ template: { project: ComicProject } }>(
    `/api/templates/${encodeURIComponent(id)}`
  );
  return res.template.project;
}

export async function deleteTemplateOnServer(id: string): Promise<void> {
  await apiJson(`/api/templates/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function pollRenderJob(jobId: string): Promise<ServerRenderJob> {
  const res = await apiJson<{ job: ServerRenderJob }>(
    `/api/render/${encodeURIComponent(jobId)}`
  );
  return res.job;
}

export async function cancelRenderJob(jobId: string): Promise<ServerRenderJob> {
  const res = await apiJson<{ job: ServerRenderJob }>(
    `/api/render/${encodeURIComponent(jobId)}/cancel`,
    { method: 'POST' }
  );
  return res.job;
}

export interface AssistantAction {
  type: string;
  projectId?: string;
  title?: string;
  topic?: string;
  style?: string;
  yearLocation?: string;
  narrationText?: string;
  visualDescription?: string;
  shots?: Array<{
    label?: string;
    narration?: string;
    visualDescription?: string;
    visualPrompt?: string;
    searchKeywords?: string;
    visualType?: string;
    layerRole?: 'background' | 'object';
    cameraMovement?: string;
    motionPreset?: string;
    fitMode?: 'cover' | 'contain';
    transitionIn?: string | { mode?: string; durationSec?: number };
    transitionOut?: string | { mode?: string; durationSec?: number };
    cueIndices?: number[];
    cueIds?: string[];
    keyframes?: Array<{
      time?: number;
      x?: number;
      y?: number;
      scale?: number;
      scaleX?: number;
      scaleY?: number;
      rotation?: number;
      opacity?: number;
      easing?: string;
    }>;
    overlayObjects?: Array<Record<string, unknown>>;
  }>;
  overlayObjects?: Array<Record<string, unknown>>;
  splitMode?: 'sentence' | 'words' | 'manual';
  maxWords?: number;
  createShots?: boolean;
  cues?: Array<{ start?: number; end?: number; text: string }>;
  cueGroups?: Array<{
    cueIndices: number[];
    visualDescription?: string;
    searchKeywords?: string;
    visualType?: string;
    cameraMovement?: string;
    motionPreset?: string;
    fitMode?: 'cover' | 'contain';
    transitionOut?: string;
    keyframes?: Array<Record<string, unknown>>;
  }>;
  cueIndex?: number;
  cueId?: string;
  shotIndex?: number;
  shotId?: string;
  searchKeywords?: string;
  searchQuery?: string;
  templateId?: string;
  templateName?: string;
  aspectRatio?: '9:16' | '16:9';
  sceneCount?: number;
  sceneIndex?: number;
  direction?: -1 | 1;
  text?: string;
  kicker?: string;
  layerIndex?: number;
  layerId?: string;
  textId?: string;
  shapeId?: string;
  markerId?: string;
  imageSrc?: string;
  layerRole?: 'background' | 'object';
  motionPreset?: string;
  motionIntensity?: number;
  animation?: string;
  x?: number;
  y?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  opacity?: number;
  rotation?: number;
  visible?: boolean;
  fitMode?: 'cover' | 'contain';
  blendMode?: string;
  visibleFromSec?: number;
  visibleToSec?: number | null;
  transitionIn?: { mode?: string; durationSec?: number };
  transitionOut?: { mode?: string; durationSec?: number };
  camera?: { panX?: number; panY?: number; zoom?: number; tilt?: number };
  cameraKeyframes?: Array<{
    time?: number;
    panX?: number;
    panY?: number;
    zoom?: number;
    tilt?: number;
    easing?: string;
  }>;
  cameraMotionPreset?: string;
  timeSec?: number;
  label?: string;
  pairWith?: string;
  targetLayerId?: string;
  targetTextId?: string;
  frameBorder?: {
    enabled?: boolean;
    shape?: 'rectangle' | 'ellipse' | 'triangle' | 'line';
    color?: string;
    strokeWidth?: number;
    borderRadius?: number;
    fillColor?: string;
    fillOpacity?: number;
  };
  color?: string;
  markerKind?: 'shot' | 'subtitle';
  shape?: 'rectangle' | 'ellipse' | 'triangle' | 'line';
  purpose?: 'photo_frame' | 'text_backdrop' | 'timeline_divider' | 'focus_callout';
  fillColor?: string;
  fillOpacity?: number;
  strokeColor?: string;
  strokeWidth?: number;
  strokeStyle?: 'solid' | 'dashed' | 'dotted' | 'double';
  strokeOpacity?: number;
  borderRadius?: number;
  fontFamily?: 'sans' | 'serif' | 'mono';
  textAlign?: 'left' | 'center' | 'right';
  bold?: boolean;
  italic?: boolean;
  textColor?: string;
  accentColor?: string;
  bgColor?: string;
  bgOpacity?: number;
  borderEnabled?: boolean;
  borderStyle?: 'solid' | 'dashed' | 'dotted' | 'double';
  borderColor?: string;
  borderWidth?: number;
  borderOpacity?: number;
  padding?: number;
  paddingBgColor?: string;
  paddingBgOpacity?: number;
  minHeightPct?: number;
  onlyMissing?: boolean;
  visualMode?: 'auto' | 'ai' | 'free-stock';
  keyframes?: Array<{
    time?: number;
    x?: number;
    y?: number;
    scale?: number;
    scaleX?: number;
    scaleY?: number;
    rotation?: number;
    opacity?: number;
    easing?: string;
  }>;
  xPct?: number;
  yPct?: number;
  widthPct?: number;
  heightPct?: number;
  fontSize?: number;
  layerPatch?: Record<string, unknown>;
  patch?: Record<string, unknown>;
}

export async function sendStudioAssistantMessage(params: {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  context: unknown;
}): Promise<{ reply: string; actions: AssistantAction[]; statusLog?: string[]; rawResponse?: string }> {
  return apiJson<{ reply: string; actions: AssistantAction[] }>('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function generateSocialCaptionOnServer(params: {
  project: ComicProject;
  platform: SocialPlatform;
  variantSeed?: number;
}): Promise<SocialCaptionResult> {
  return apiJson<SocialCaptionResult>('/api/ai/social-caption', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}
