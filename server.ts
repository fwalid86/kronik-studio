import dotenv from 'dotenv';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import {
  deleteProjectById,
  deleteTemplate,
  ensureDataDirs,
  getProjectById,
  getProjectMediaDir,
  getTemplate,
  listTemplates,
  loadAllProjects,
  loadAssetMeta,
  removeAssetMeta,
  saveTemplate,
  updateAssetMeta,
  ASSET_DIR,
  MEDIA_DIR,
  probeAudioDurationSec,
  RENDERS_DIR,
  sanitizeFilename,
  sanitizeId,
  upsertProject,
} from './server/storage.ts';
import {
  generateBatchTtsAudio,
  generateTtsAudio,
  getProviderCatalog,
} from './server/ttsProviders.ts';
import {
  clearTtsCache,
  deleteTtsCacheEntry,
  findTtsCacheEntryByKey,
  getTtsCacheAudioPathByKey,
  listTtsCache,
  materializeTtsCacheEntry,
  touchTtsCacheEntry,
  updateTtsCacheBatchSegments,
} from './server/ttsCache.ts';
import {
  autoComputeSceneBoundaries,
  buildWordTimingsForSlice,
  detectAudioSilences,
  resolveServerAudioFile,
  sliceAudioSegments,
} from './server/ttsBatchSplit.ts';
import {
  generateComicImage,
  generateQuickScriptFromTopic,
  generateSocialCaptionForProject,
  generateStoryboardFromTopic,
  planShotsAndInsertsFromCues,
  refineVisualPromptWithContext,
  runStudioAssistant,
  type CuePlanningSceneInput,
} from './server/aiProviders.ts';
import type { SocialPlatform } from './src/shared/socialCaption.ts';
import {
  downloadImageToProjectMedia,
  searchFreeImages,
} from './server/freeImageProviders.ts';
import {
  checkNewsProvidersHealth,
  extractFullNewsArticle,
  extractPhotosFromNewsArticle,
  getNewsProviderCatalog,
  searchNewsArticles,
  searchNewsWithAnalytics,
} from './server/newsProviders.ts';
import { buildNewsTrendRadar } from './src/shared/newsAnalytics.ts';
import type {
  AspectRatioMode,
  FreeImageProviderId,
  NarrationStyleId,
  NewsArticleItem,
  NewsCategory,
  NewsKronikMode,
  NewsProviderId,
  NewsRegion,
  NewsStoryboardSource,
  NewsTrendRadar,
  TtsProviderId,
  VisualSourceMode,
  VisualStoryContext,
} from './src/shared/comicTypes.ts';
import { interpretQuickPromptDirectives } from './src/shared/quickPromptDirectives.ts';
import {
  cancelRenderJob,
  getRenderJob,
  getRenderLogPath,
  getRenderOutputPath,
  startVideoRenderJob,
  type RenderSpeedMode,
  type VideoFormat,
  type VideoQuality,
} from './server/renderVideo.ts';
import { spawn as spawnProcess } from 'node:child_process';
import type { ComicProject } from './src/shared/comicTypes.ts';
import type { VisualResearchProviderId } from './src/shared/visualResearchTypes.ts';
import { createBlankProject } from './src/shared/defaultProject.ts';
import { getVisualResearchProviderCatalog } from './server/visualResearch/searchAdapters.ts';
import {
  cancelVisualResearchJob,
  getVisualResearchJob,
  recordVisualApprovalDecision,
  runSceneVisualResearch,
  startVisualResearchJob,
  verifySingleCandidateVision,
} from './server/visualResearch/researchJobs.ts';
import { loadProjectVisualResearch } from './server/visualResearchStore.ts';

// Ikuti konvensi README: .env.local diprioritaskan, lalu .env.
// Nilai yang sudah diinject oleh runtime (mis. AI Studio) tidak ditimpa.
dotenv.config({ path: ['.env.local', '.env'], quiet: true });

ensureDataDirs();

const app = express();
app.use(express.json({ limit: '15mb' }));

const ALLOWED_MIME_PREFIXES = ['image/', 'audio/', 'video/'];
const ALLOWED_MEDIA_EXT_RE =
  /\.(png|jpe?g|webp|gif|svg|bmp|avif|mp4|webm|mov|m4v|ogv|mp3|wav|ogg|m4a|aac|flac)$/i;

function isAllowedMediaFile(file: Express.Multer.File): boolean {
  const mime = String(file.mimetype || '').toLowerCase();
  if (ALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p))) return true;
  if (!mime || mime === 'application/octet-stream') {
    return ALLOWED_MEDIA_EXT_RE.test(file.originalname || '');
  }
  return false;
}

const uploadStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    try {
      const dir = getProjectMediaDir(String(req.params.projectId || 'default'));
      cb(null, dir);
    } catch (err) {
      cb(err as Error, '');
    }
  },
  filename: (_req, file, cb) => {
    const safeOrig = sanitizeFilename(file.originalname || 'upload');
    const ext = path.extname(safeOrig);
    const stem = path.basename(safeOrig, ext).slice(0, 32);
    cb(null, `${stem}-${Date.now()}${ext}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 35 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (isAllowedMediaFile(file)) {
      cb(null, true);
    } else {
      cb(new Error('Hanya file gambar (PNG/JPG/WebP), audio (MP3/WAV/OGG/M4A) atau video (MP4/WebM/MOV) yang diizinkan.'));
    }
  },
});

const assetStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, ASSET_DIR),
  filename: (_req, file, cb) => {
    const safeOrig = sanitizeFilename(file.originalname || 'upload');
    const ext = path.extname(safeOrig);
    const stem = path.basename(safeOrig, ext).slice(0, 32);
    cb(null, `${stem}-${Date.now()}${ext}`);
  },
});

const assetUpload = multer({
  storage: assetStorage,
  limits: { fileSize: 35 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (isAllowedMediaFile(file)) {
      cb(null, true);
    } else {
      cb(new Error('Hanya file gambar/audio/video yang diizinkan.'));
    }
  },
});

// Serve uploaded & generated media files with path confinement
app.get('/api/media/:projectId/:filename', (req, res) => {
  try {
    const safeProject = sanitizeId(req.params.projectId);
    const safeFile = sanitizeFilename(req.params.filename);
    const target = path.resolve(MEDIA_DIR, safeProject, safeFile);
    if (!target.startsWith(MEDIA_DIR + path.sep) || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Berkas media tidak ditemukan.' });
      return;
    }
    res.sendFile(target);
  } catch {
    res.status(400).json({ error: 'Permintaan media tidak valid.' });
  }
});

// Serve rendered MP4/WebM files as downloadable attachments
app.get('/api/renders/:filename', (req, res) => {
  try {
    const safeFile = sanitizeFilename(req.params.filename);
    const target = path.resolve(RENDERS_DIR, safeFile);
    if (!target.startsWith(RENDERS_DIR + path.sep) || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Hasil render tidak ditemukan.' });
      return;
    }
    const downloadName = sanitizeFilename(
      typeof req.query.name === 'string' && req.query.name ? req.query.name : safeFile
    );
    res.download(target, downloadName);
  } catch {
    res.status(400).json({ error: 'Permintaan unduhan tidak valid.' });
  }
});

// Asset library (reusable media across projects)
app.get('/api/assets', (_req, res) => {
  try {
    const files = fs
      .readdirSync(ASSET_DIR)
      .filter((f) => !f.startsWith('.'));
    const meta = loadAssetMeta();
    const items = files.map((f) => {
      const stat = fs.statSync(path.join(ASSET_DIR, f));
      const info = meta[f];
      return {
        filename: f,
        url: `/api/assets/${encodeURIComponent(f)}`,
        size: stat.size,
        updatedAt: stat.mtime.toISOString(),
        folder: info?.folder ?? '',
        tags: info?.tags ?? [],
        favorite: info?.favorite ?? false,
        lastUsedAt: info?.lastUsedAt,
      };
    });
    res.json({ assets: items });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal membaca pustaka aset.' });
  }
});

app.get('/api/assets/:filename', (req, res) => {
  try {
    const safeFile = sanitizeFilename(req.params.filename);
    const target = path.resolve(ASSET_DIR, safeFile);
    if (!target.startsWith(ASSET_DIR + path.sep) || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Aset tidak ditemukan.' });
      return;
    }
    res.sendFile(target);
  } catch {
    res.status(400).json({ error: 'Permintaan aset tidak valid.' });
  }
});

app.post('/api/assets', assetUpload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Tidak ada file yang diunggah.' });
      return;
    }
    res.status(201).json({
      filename: req.file.filename,
      url: `/api/assets/${encodeURIComponent(req.file.filename)}`,
      mimeType: req.file.mimetype,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengunggah aset.' });
  }
});

app.patch('/api/assets/:filename/meta', (req, res) => {
  try {
    const body = (req.body ?? {}) as { folder?: string; tags?: string[]; favorite?: boolean; touch?: boolean };
    const meta = updateAssetMeta(req.params.filename, {
      folder: body.folder,
      tags: body.tags,
      favorite: body.favorite,
      lastUsedAt: body.touch ? new Date().toISOString() : undefined,
    });
    res.json({ ok: true, meta });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan metadata aset.' });
  }
});

app.delete('/api/assets/:filename', (req, res) => {
  try {
    const safeFile = sanitizeFilename(req.params.filename);
    const target = path.resolve(ASSET_DIR, safeFile);
    if (!target.startsWith(ASSET_DIR + path.sep) || !fs.existsSync(target)) {
      res.status(404).json({ error: 'Aset tidak ditemukan.' });
      return;
    }
    fs.unlinkSync(target);
    removeAssetMeta(safeFile);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus aset.' });
  }
});

// Template project pribadi
app.get('/api/templates', (_req, res) => {
  try {
    res.json({ templates: listTemplates() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal membaca template.' });
  }
});

app.get('/api/templates/:id', (req, res) => {
  try {
    const template = getTemplate(req.params.id);
    if (!template) {
      res.status(404).json({ error: 'Template tidak ditemukan.' });
      return;
    }
    res.json({ template });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memuat template.' });
  }
});

app.post('/api/templates', (req, res) => {
  try {
    const body = (req.body ?? {}) as { name?: string; project?: ComicProject };
    if (!body.project || !Array.isArray(body.project.scenes)) {
      res.status(400).json({ error: 'Data project tidak valid untuk dijadikan template.' });
      return;
    }
    const meta = saveTemplate(String(body.name || body.project.title || 'Template'), body.project);
    res.status(201).json({ template: meta });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan template.' });
  }
});

app.delete('/api/templates/:id', (req, res) => {
  try {
    if (!deleteTemplate(req.params.id)) {
      res.status(404).json({ error: 'Template tidak ditemukan.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus template.' });
  }
});

// Provider capabilities catalog
app.get('/api/providers', (_req, res) => {
  res.json(getProviderCatalog());
});

// Asisten AI interaktif Kronik Studio
app.post('/api/ai/chat', async (req, res) => {
  try {
    const body = (req.body ?? {}) as {
      messages?: Array<{ role?: string; content?: string }>;
      context?: unknown;
    };
    const messages = Array.isArray(body.messages)
      ? body.messages
          .filter((m) => m && typeof m.content === 'string')
          .map((m) => ({
            role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
            content: String(m.content),
          }))
      : [];
    const result = await runStudioAssistant({ messages, context: body.context ?? {} });
    res.json(result);
  } catch (err) {
    const formatted = formatGeminiRouteError(err, 'Gagal menjalankan asisten AI.');
    res.status(formatted.status).json({ error: formatted.error, detail: formatted.detail });
  }
});

function formatGeminiRouteError(
  err: unknown,
  fallbackMessage: string
): { status: number; error: string; detail: string } {
  const raw = err instanceof Error ? err.message : fallbackMessage;
  const lowered = raw.toLowerCase();
  if (
    lowered.includes('503') ||
    lowered.includes('unavailable') ||
    lowered.includes('high demand') ||
    lowered.includes('overloaded')
  ) {
    return {
      status: 503,
      error:
        'Server Gemini sedang mengalami lonjakan trafik sementara (503). Sistem sudah mencoba retry & model cadangan, silakan coba lagi beberapa detik lagi.',
      detail: raw,
    };
  }
  if (
    lowered.includes('quota') ||
    lowered.includes('rate limit') ||
    lowered.includes('429') ||
    lowered.includes('resource_exhausted') ||
    lowered.includes('resource exhausted')
  ) {
    return {
      status: 429,
      error:
        'Kuota API Gemini habis atau sedang dibatasi. Tunggu reset kuota atau tambahkan kunci cadangan di Settings > Secrets (GEMINI_API_KEY dipisah koma).',
      detail: raw,
    };
  }
  if (
    lowered.includes('api_key_invalid') ||
    lowered.includes('permission_denied') ||
    lowered.includes('api key not valid') ||
    /\b403\b/.test(raw)
  ) {
    return {
      status: 403,
      error:
        'Kunci API Gemini tidak valid atau ditolak. Periksa GEMINI_API_KEY pada panel Settings > Secrets.',
      detail: raw,
    };
  }
  return { status: 500, error: raw, detail: raw };
}

// Multi-project CRUD
app.get('/api/projects', (_req, res) => {
  res.json({ projects: loadAllProjects() });
});

app.post('/api/projects', (req, res) => {
  try {
    const body = req.body as Partial<ComicProject> & { title?: string };
    const project = body.id && body.scenes
      ? upsertProject(body as ComicProject)
      : upsertProject(
          createBlankProject(
            String(body.title || 'Proyek Komik Baru'),
            body.aspectRatio === '16:9' ? '16:9' : '9:16'
          )
        );
    res.status(201).json({ project });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal membuat proyek.',
    });
  }
});

app.put('/api/projects/:id', (req, res) => {
  try {
    const safeId = sanitizeId(req.params.id);
    const body = req.body as ComicProject;
    if (!body || !Array.isArray(body.scenes)) {
      res.status(400).json({ error: 'Struktur data proyek tidak valid.' });
      return;
    }
    const saved = upsertProject({ ...body, id: safeId });
    res.json({ project: saved });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal menyimpan proyek.',
    });
  }
});

app.delete('/api/projects/:id', (req, res) => {
  try {
    const deleted = deleteProjectById(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Proyek tidak ditemukan.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal menghapus proyek.',
    });
  }
});

// Upload image object, BGM, or alternative Voice Over
app.post('/api/upload/:projectId', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Tidak ada file yang diunggah.' });
      return;
    }
    const safeProject = sanitizeId(req.params.projectId);
    const url = `/api/media/${encodeURIComponent(safeProject)}/${encodeURIComponent(
      req.file.filename
    )}`;
    const isAudio = req.file.mimetype.startsWith('audio/');
    const durationSec = isAudio ? await probeAudioDurationSec(req.file.path) : 0;

    res.json({
      url,
      filename: req.file.originalname || req.file.filename,
      mimeType: req.file.mimetype,
      durationSec,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal mengunggah berkas.',
    });
  }
});

// Generate TTS narration audio (free Edge Neural TTS or optional paid providers)
app.post('/api/tts/generate', async (req, res) => {
  try {
    const { projectId, sceneId, text, provider, voice, style, stylePrompt } = req.body as {
      projectId: string;
      sceneId: string;
      text: string;
      provider: ComicProject['ttsProvider'];
      voice: string;
      style?: NarrationStyleId;
      stylePrompt?: string;
    };

    const result = await generateTtsAudio({
      projectId: sanitizeId(projectId),
      sceneId: sanitizeId(sceneId),
      text,
      provider: provider || 'edge-tts',
      voice: voice || 'id-ID-GadisNeural',
      style,
      stylePrompt,
    });

    res.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal menghasilkan suara narasi TTS.';
    const isUpstreamFailure =
      /(Edge|Gemini|OpenAI|ElevenLabs) TTS/i.test(message);
    res.status(isUpstreamFailure ? 502 : 400).json({ error: message });
  }
});

// Generate TTS batch: 1 request untuk seluruh adegan, cache di server, lalu pecah otomatis per adegan
app.post('/api/tts/batch-generate', async (req, res) => {
  try {
    const { projectId, scenes, provider, voice, style, stylePrompt, forceRegenerate } = req.body as {
      projectId: string;
      scenes: Array<{ sceneId: string; title?: string; text: string }>;
      provider: ComicProject['ttsProvider'];
      voice: string;
      style?: NarrationStyleId;
      stylePrompt?: string;
      forceRegenerate?: boolean;
    };

    const result = await generateBatchTtsAudio({
      projectId: sanitizeId(projectId),
      scenes: Array.isArray(scenes) ? scenes : [],
      provider: provider || 'edge-tts',
      voice: voice || 'id-ID-GadisNeural',
      style,
      stylePrompt,
      forceRegenerate: Boolean(forceRegenerate),
    });

    res.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal menghasilkan audio TTS batch.';
    const isUpstreamFailure = /(Edge|Gemini|OpenAI|ElevenLabs) TTS/i.test(message);
    res.status(isUpstreamFailure ? 502 : 400).json({ error: message });
  }
});

// Deteksi jeda suara otomatis pada file audio server / cache (tanpa request API TTS ulang)
app.post('/api/tts/detect-silences', async (req, res) => {
  try {
    const { audioUrl, scenes } = req.body as {
      audioUrl: string;
      scenes?: Array<{ sceneId: string; title?: string; text: string }>;
    };
    const audioPath = resolveServerAudioFile(audioUrl);
    const detected = await detectAudioSilences(audioPath);
    const boundaries =
      Array.isArray(scenes) && scenes.length > 0
        ? autoComputeSceneBoundaries(scenes, detected.durationSec, detected.silences)
        : undefined;
    res.json({
      durationSec: detected.durationSec,
      silences: detected.silences,
      ...(boundaries ? { boundaries } : {}),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal mendeteksi jeda audio.',
    });
  }
});

// Potong audio master/cache secara manual atau otomatis menjadi klip audio per adegan + wordTimings sinkron
app.post('/api/tts/split-audio', async (req, res) => {
  try {
    const { projectId, audioUrl, segments, cacheKey } = req.body as {
      projectId: string;
      audioUrl: string;
      segments: Array<{ sceneId: string; title?: string; text: string; startSec: number; endSec: number }>;
      cacheKey?: string;
    };

    const safeProjectId = sanitizeId(projectId);
    const sourcePath = resolveServerAudioFile(audioUrl);
    const sliced = await sliceAudioSegments({
      projectId: safeProjectId,
      sourcePath,
      segments,
    });

    const urlCacheMatch = String(audioUrl || '').match(/^\/api\/tts\/cache\/([a-f0-9]{16,64})\/audio/);
    const effectiveCacheKey = cacheKey || (urlCacheMatch ? urlCacheMatch[1] : undefined);
    if (effectiveCacheKey) {
      updateTtsCacheBatchSegments(
        effectiveCacheKey,
        sliced.segments.map((seg, idx) => ({
          sceneId: seg.sceneId,
          title: segments[idx]?.title,
          text: segments[idx]?.text || '',
          startSec: seg.startSec,
          endSec: seg.endSec,
        }))
      );
    }

    res.json({
      masterAudioUrl: audioUrl,
      masterDurationSec: sliced.durationSec,
      segments: sliced.segments,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal memecah audio ke adegan.',
    });
  }
});

// Cache suara TTS: daftar, putar audio tersimpan, hapus satu entri, atau bersihkan semuanya.
app.get('/api/tts/cache', (_req, res) => {
  try {
    res.json(listTtsCache());
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal membaca cache TTS.',
    });
  }
});

app.get('/api/tts/cache/:key/audio', (req, res) => {
  try {
    const filePath = getTtsCacheAudioPathByKey(req.params.key);
    if (!filePath) {
      res.status(404).json({ error: 'Berkas audio cache TTS tidak ditemukan.' });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.type(ext === '.wav' ? 'audio/wav' : 'audio/mpeg');
    res.sendFile(filePath);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal memutar audio cache TTS.',
    });
  }
});

// Pasang entri audio cache tersimpan ke adegan proyek (tanpa memanggil API TTS ulang)
app.post('/api/tts/cache/:key/apply', async (req, res) => {
  try {
    const entry = findTtsCacheEntryByKey(req.params.key);
    if (!entry) {
      res.status(404).json({ error: 'Entri cache TTS tidak ditemukan.' });
      return;
    }
    const { projectId, sceneId, text } = req.body as {
      projectId: string;
      sceneId: string;
      text?: string;
    };
    const safeProjectId = sanitizeId(projectId);
    const safeSceneId = sanitizeId(sceneId);
    const mat = await materializeTtsCacheEntry(entry, safeProjectId, safeSceneId);

    const effectiveText = String(text ?? entry.text ?? '').trim();
    const useStoredTimings =
      Array.isArray(entry.wordTimings) &&
      entry.wordTimings.length > 0 &&
      (!text || text.trim() === entry.text.trim());

    let wordTimings = useStoredTimings ? entry.wordTimings! : [];
    if (wordTimings.length === 0 && effectiveText) {
      let silences: Awaited<ReturnType<typeof detectAudioSilences>>['silences'] = [];
      try {
        const detected = await detectAudioSilences(mat.filePath);
        silences = detected.silences;
      } catch {
        silences = [];
      }
      wordTimings = buildWordTimingsForSlice(effectiveText, mat.durationSec, silences);
    }

    touchTtsCacheEntry(entry.key);
    res.json({
      audioUrl: mat.audioUrl,
      durationSec: mat.durationSec,
      provider: entry.provider,
      voice: entry.voice,
      wordTimings,
      cached: true,
      cacheKey: entry.key,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal menerapkan audio cache ke adegan.',
    });
  }
});

// Pasang rekaman narasi batch tersimpan ke seluruh adegan proyek (pecah otomatis per jeda tanpa API TTS)
app.post('/api/tts/cache/:key/apply-batch', async (req, res) => {
  try {
    const entry = findTtsCacheEntryByKey(req.params.key);
    if (!entry) {
      res.status(404).json({ error: 'Narasi tersimpan tidak ditemukan.' });
      return;
    }
    const { projectId, scenes } = req.body as {
      projectId: string;
      scenes: Array<{ sceneId: string; title?: string; text: string }>;
    };
    const safeProjectId = sanitizeId(projectId);
    const validScenes = (Array.isArray(scenes) ? scenes : [])
      .map((sc) => ({
        sceneId: String(sc.sceneId || '').trim(),
        title: sc.title,
        text: String(sc.text || '').trim(),
      }))
      .filter((sc) => sc.sceneId && sc.text.length > 0);

    if (validScenes.length === 0) {
      res.status(400).json({ error: 'Tidak ada adegan bernarasi untuk dipasangi suara.' });
      return;
    }

    const mat = await materializeTtsCacheEntry(entry, safeProjectId, 'batch-master');
    const detected = await detectAudioSilences(mat.filePath);
    const effectiveMasterDur =
      detected.durationSec > 0 ? detected.durationSec : mat.durationSec;

    const canReuseBounds =
      Array.isArray(entry.batchSegments) &&
      entry.batchSegments.length === validScenes.length &&
      entry.batchSegments.every(
        (seg, idx) =>
          seg.sceneId === validScenes[idx].sceneId && seg.endSec > seg.startSec
      );

    const boundaries = canReuseBounds
      ? entry.batchSegments!.map((seg) => ({
          sceneId: seg.sceneId,
          startSec: seg.startSec,
          endSec: seg.endSec,
          snappedToSilence: true,
        }))
      : autoComputeSceneBoundaries(validScenes, effectiveMasterDur, detected.silences);

    const sliced = await sliceAudioSegments({
      projectId: safeProjectId,
      sourcePath: mat.filePath,
      masterDurationSec: effectiveMasterDur,
      masterSilences: detected.silences,
      segments: boundaries.map((b, idx) => ({
        sceneId: validScenes[idx].sceneId,
        text: validScenes[idx].text,
        startSec: b.startSec,
        endSec: b.endSec,
      })),
    });

    touchTtsCacheEntry(entry.key);
    res.json({
      masterAudioUrl: mat.audioUrl,
      masterDurationSec: effectiveMasterDur,
      provider: entry.provider,
      voice: entry.voice,
      cached: true,
      cacheKey: entry.key,
      silences: detected.silences,
      segments: sliced.segments.map((seg, idx) => ({
        ...seg,
        snappedToSilence: Boolean(boundaries[idx]?.snappedToSilence),
      })),
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal memasang narasi tersimpan ke proyek.',
    });
  }
});

app.delete('/api/tts/cache/:key', (req, res) => {
  try {
    if (!deleteTtsCacheEntry(req.params.key)) {
      res.status(404).json({ error: 'Entri cache TTS tidak ditemukan.' });
      return;
    }
    res.json({ ok: true, ...listTtsCache() });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal menghapus cache TTS.',
    });
  }
});

app.delete('/api/tts/cache', (_req, res) => {
  try {
    const deleted = clearTtsCache();
    res.json({ ok: true, deleted, ...listTtsCache() });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal membersihkan cache TTS.',
    });
  }
});

// Buat musik latar ambient otomatis sesuai suasana/gaya video menggunakan FFmpeg
app.post('/api/audio/auto-bgm', async (req, res) => {
  try {
    const { projectId, style, atmosphere } = req.body as {
      projectId: string;
      style?: string;
      atmosphere?: string;
    };
    const safeProjectId = sanitizeId(projectId || 'default');
    const dir = getProjectMediaDir(safeProjectId);
    const moodText = `${style || ''} ${atmosphere || ''}`.toLowerCase();

    let moodKey: 'investigative' | 'dramatic' | 'uplifting' = 'dramatic';
    let moodLabel = 'Sinematik Hangat';
    let expr =
      '0.16*sin(2*PI*110*t)+0.12*sin(2*PI*164.81*t)+0.10*sin(2*PI*220*t)+0.08*sin(2*PI*261.63*t)*(0.55+0.45*sin(2*PI*0.18*t))+0.06*sin(2*PI*329.63*t)*(0.5+0.5*cos(2*PI*0.12*t))';

    if (/investig|kronologi|kriminal|misteri|nocturne|noir|gelap|kasus|fakta|data/.test(moodText)) {
      moodKey = 'investigative';
      moodLabel = 'Investigatif & Kronologi';
      expr =
        '0.18*sin(2*PI*73.42*t)*(0.7+0.3*sin(2*PI*0.25*t))+0.13*sin(2*PI*146.83*t)+0.09*sin(2*PI*174.61*t)*(0.5+0.5*sin(2*PI*0.33*t))+0.07*sin(2*PI*220*t)+0.05*sin(2*PI*293.66*t)*(0.45+0.55*cos(2*PI*0.5*t))';
    } else if (/edukasi|explainer|santai|cerah|pagi|anak|modern|tutorial/.test(moodText)) {
      moodKey = 'uplifting';
      moodLabel = 'Edukasi & Jernih';
      expr =
        '0.16*sin(2*PI*130.81*t)+0.12*sin(2*PI*196.00*t)+0.10*sin(2*PI*246.94*t)*(0.6+0.4*sin(2*PI*0.2*t))+0.08*sin(2*PI*329.63*t)*(0.55+0.45*cos(2*PI*0.16*t))+0.05*sin(2*PI*392.00*t)*(0.5+0.5*sin(2*PI*0.28*t))';
    }

    const filename = `bgm-auto-${moodKey}-${Date.now()}.mp3`;
    const outPath = path.join(dir, filename);
    const loopDurationSec = 24;

    await new Promise<void>((resolve, reject) => {
      const ff = spawnProcess(
        'ffmpeg',
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          `aevalsrc=${expr}:s=44100:d=${loopDurationSec}`,
          '-af',
          'lowpass=f=720,aresample=44100,afade=t=in:st=0:d=1.2,afade=t=out:st=22.5:d=1.5,volume=0.85',
          '-c:a',
          'libmp3lame',
          '-b:a',
          '128k',
          outPath,
        ],
        { shell: false }
      );
      let stderr = '';
      ff.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });
      ff.on('error', reject);
      ff.on('close', (code) => {
        if (code === 0 && fs.existsSync(outPath)) resolve();
        else reject(new Error(stderr.trim() || `FFmpeg keluar dengan kode ${code}`));
      });
    });

    const audioUrl = `/api/media/${encodeURIComponent(safeProjectId)}/${encodeURIComponent(filename)}`;
    res.json({
      audioUrl,
      filename: `Musik Latar Otomatis (${moodLabel})`,
      moodKey,
      moodLabel,
      durationSec: loopDurationSec,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal membuat musik latar otomatis.',
    });
  }
});

// Cari gambar/foto nyata gratis multi-sumber (Wikipedia, Wikimedia, Openverse, NASA, Art Institute, Cleveland, V&A, Archive, iNaturalist, Wallhaven, Pexels, Unsplash, Pixabay, dll.)
app.post('/api/ai/search-free-image', async (req, res) => {
  try {
    const {
      query,
      keywords,
      provider,
      projectId,
      sceneId,
      excludeUrls,
      aspectRatio,
      limit,
      previewOnly,
    } = req.body as {
      query?: string;
      keywords?: string;
      provider?: FreeImageProviderId;
      projectId?: string;
      sceneId?: string;
      excludeUrls?: string[];
      aspectRatio?: string;
      limit?: number;
      previewOnly?: boolean;
    };
    const q = (query || keywords || '').trim();
    if (!q) {
      res.status(400).json({ error: 'Query pencarian gambar tidak boleh kosong.' });
      return;
    }

    const richCandidates = await searchFreeImages({
      query,
      keywords,
      provider: provider || 'auto',
      excludeUrls,
      aspectRatio,
      limit,
    });

    if (richCandidates.length === 0) {
      res.status(404).json({ error: 'Tidak ditemukan foto/gambar gratis yang sesuai.' });
      return;
    }

    const urls = richCandidates.map((c) => c.url);
    let finalUrl = richCandidates[0].url;
    let matchedSourceUrl = richCandidates[0].url;
    const matchedProvider = richCandidates[0].source;

    if (projectId && !previewOnly) {
      let downloaded = false;
      for (const candidate of richCandidates.slice(0, 6)) {
        try {
          finalUrl = await downloadImageToProjectMedia(candidate.url, projectId, sceneId);
          matchedSourceUrl = candidate.url;
          downloaded = true;
          break;
        } catch {
          // Coba kandidat berikutnya
        }
      }
      if (!downloaded) {
        finalUrl = richCandidates[0].url;
      }
    }

    res.json({
      imageUrl: finalUrl,
      sourceUrl: matchedSourceUrl,
      provider: matchedProvider,
      candidates: urls.slice(0, 12),
      richCandidates,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal mencari gambar gratis.';
    const status = /membutuhkan .* gratis/i.test(message) ? 400 : 500;
    res.status(status).json({ error: message });
  }
});

// Unduh salah satu hasil pencarian gambar ke media lokal proyek
app.post('/api/ai/download-free-image', async (req, res) => {
  try {
    const { projectId, sceneId, sourceUrl } = req.body as {
      projectId?: string;
      sceneId?: string;
      sourceUrl?: string;
    };
    if (!projectId || !sourceUrl) {
      res.status(400).json({ error: 'projectId dan sourceUrl wajib diisi.' });
      return;
    }
    const imageUrl = await downloadImageToProjectMedia(sourceUrl, projectId, sceneId);
    res.json({ imageUrl, sourceUrl });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gagal mengunduh gambar ke proyek.',
    });
  }
});

// Katalog sumber berita gratis Indonesia & Dunia
app.get('/api/news/providers', (_req, res) => {
  res.json({ providers: getNewsProviderCatalog() });
});

// Laporan kesehatan sumber berita (--health-report ala news-watch)
app.get('/api/news/health', async (req, res) => {
  try {
    const rawRegion = String(req.query.region || 'all');
    const region: NewsRegion =
      rawRegion === 'id' || rawRegion === 'global' ? rawRegion : 'all';
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const report = await checkNewsProvidersHealth({ region, refresh });
    res.json({ report });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal memeriksa kesehatan sumber berita.',
    });
  }
});

// Cari berita terkini Indonesia & Dunia beserta foto-foto artikel, klaster peristiwa & radar tren
app.post('/api/news/search', async (req, res) => {
  try {
    const { query, region, category, provider, dateFrom, dateTo, limit, enrichImages, sortOrder } = req.body as {
      query?: string;
      region?: NewsRegion;
      category?: NewsCategory;
      provider?: NewsProviderId;
      dateFrom?: string;
      dateTo?: string;
      limit?: number;
      enrichImages?: boolean;
      sortOrder?: 'latest' | 'oldest';
    };
    const { articles, radar } = await searchNewsWithAnalytics({
      query,
      region,
      category,
      provider,
      dateFrom,
      dateTo,
      limit,
      enrichImages,
      sortOrder,
    });
    res.json({ articles, total: articles.length, radar });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal mengambil berita terkini.';
    const status = /membutuhkan .* di Secrets/i.test(message) ? 400 : 502;
    res.status(status).json({ error: message });
  }
});

// Ekstrak isi artikel berita lengkap (penulis, tanggal, paragraf isi, dan semua foto HD)
app.post('/api/news/article', async (req, res) => {
  try {
    const { url } = req.body as { url?: string };
    if (!url || typeof url !== 'string') {
      res.status(400).json({ error: 'URL artikel berita wajib diisi.' });
      return;
    }
    const article = await extractFullNewsArticle(url);
    res.json({ article });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal membaca isi artikel berita.';
    const status = /tidak valid|tidak diizinkan|bukan dokumen HTML/i.test(message) ? 400 : 502;
    res.status(status).json({ error: message });
  }
});

// Ekstrak seluruh foto dari halaman artikel berita tertentu
app.post('/api/news/photos', async (req, res) => {
  try {
    const { url } = req.body as { url?: string };
    if (!url || typeof url !== 'string') {
      res.status(400).json({ error: 'URL artikel berita wajib diisi.' });
      return;
    }
    const photos = await extractPhotosFromNewsArticle(url);
    res.json({ photos });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal mengambil foto artikel berita.';
    const status = /tidak valid|tidak diizinkan/i.test(message) ? 400 : 502;
    res.status(status).json({ error: message });
  }
});

// Generate AI Comic illustration matching scene narration + full story context
app.post('/api/ai/generate-comic', async (req, res) => {
  try {
    const {
      projectId,
      sceneId,
      narrationText,
      customVisualPrompt,
      stylePrompt,
      aspectRatio,
      provider,
      storyContext,
    } = req.body as {
      projectId: string;
      sceneId: string;
      narrationText: string;
      customVisualPrompt?: string;
      stylePrompt: string;
      aspectRatio: ComicProject['aspectRatio'];
      provider: ComicProject['aiImageProvider'];
      storyContext?: VisualStoryContext;
    };

    const result = await generateComicImage({
      projectId: sanitizeId(projectId),
      sceneId: sanitizeId(sceneId),
      narrationText,
      customVisualPrompt,
      stylePrompt,
      aspectRatio: aspectRatio === '16:9' ? '16:9' : '9:16',
      provider: provider || 'pollinations-flux',
      storyContext,
    });

    res.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal membuat gambar komik AI.';
    const isUpstreamFailure =
      /^(Pollinations|AI Horde|Cloudflare|Hugging Face|Together AI|SiliconFlow|Segmind|NVIDIA|OpenAI Image|Gemini Image|Antrean AI Horde)/i.test(
        message
      );
    res.status(isUpstreamFailure ? 502 : 400).json({ error: message });
  }
});

// Expand / clarify a short subtitle or visual prompt with full story & scene context
app.post('/api/ai/refine-visual-prompt', async (req, res) => {
  try {
    const {
      prompt,
      narrationText,
      stylePrompt,
      aspectRatio,
      storyContext,
    } = req.body as {
      prompt?: string;
      narrationText?: string;
      stylePrompt?: string;
      aspectRatio?: ComicProject['aspectRatio'];
      storyContext?: VisualStoryContext;
    };

    const result = await refineVisualPromptWithContext({
      prompt: String(prompt || ''),
      narrationText: typeof narrationText === 'string' ? narrationText : undefined,
      stylePrompt: String(stylePrompt || ''),
      aspectRatio: aspectRatio === '16:9' ? '16:9' : '9:16',
      storyContext,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal memperjelas prompt visual.',
    });
  }
});

async function resolveStoryboardNewsContext(params: {
  topic: string;
  newsArticles?: NewsStoryboardSource[];
  newsAutoResearch?: boolean;
  newsDateFrom?: string;
  newsDateTo?: string;
  newsMode?: NewsKronikMode;
}): Promise<{
  normalizedNewsMode: NewsKronikMode;
  resolvedNewsSources: NewsStoryboardSource[];
  computedNewsRadar?: NewsTrendRadar;
}> {
  const normalizedNewsMode: NewsKronikMode =
    params.newsMode === 'chronology' ||
    params.newsMode === 'multi-perspective' ||
    params.newsMode === 'daily-digest'
      ? params.newsMode
      : 'auto';

  let resolvedNewsSources: NewsStoryboardSource[] = Array.isArray(params.newsArticles)
    ? params.newsArticles.slice(0, 6)
    : [];
  let computedNewsRadar: NewsTrendRadar | undefined;

  if (resolvedNewsSources.length > 0) {
    const enriched = await Promise.all(
      resolvedNewsSources.map(async (src) => {
        if (src.content && src.content.trim().length >= 350 && (src.images?.length || 0) >= 2) {
          return src;
        }
        try {
          const full = await extractFullNewsArticle(src.url);
          return {
            ...src,
            title: full.title || src.title,
            author: full.author || src.author,
            publishedAt: full.publishedAt || src.publishedAt,
            sourceLabel: full.sourceLabel || src.sourceLabel,
            content:
              full.content && full.content.length > (src.content?.length || 0)
                ? full.content
                : src.content,
            images: Array.from(new Set([...(src.images || []), ...(full.images || [])])),
          };
        } catch {
          return src;
        }
      })
    );
    resolvedNewsSources = enriched;
    const syntheticItems: NewsArticleItem[] = resolvedNewsSources.map((s, idx) => ({
      id: `src-${idx}-${s.url}`,
      title: s.title,
      summary: s.content.slice(0, 260),
      url: s.url,
      imageUrl: s.images?.[0] || null,
      images: s.images || [],
      source: 'kompas',
      sourceLabel: s.sourceLabel,
      region: 'id',
      language: 'id',
      publishedAt: s.publishedAt || null,
      author: s.author || null,
    }));
    computedNewsRadar = buildNewsTrendRadar(syntheticItems).radar;
  } else if (params.newsAutoResearch) {
    try {
      const found = await searchNewsArticles({
        query: params.topic.trim().slice(0, 120),
        region: 'all',
        dateFrom: params.newsDateFrom,
        dateTo: params.newsDateTo,
        limit: 24,
        enrichImages: false,
        sortOrder: normalizedNewsMode === 'chronology' ? 'oldest' : 'latest',
      });

      if (found.length > 0) {
        computedNewsRadar = buildNewsTrendRadar(found).radar;
      }

      let topCandidates = found.slice(0, 6);
      if (normalizedNewsMode === 'multi-perspective' && found.length > 1) {
        const picked: typeof found = [];
        const seenSources = new Set<string>();
        for (const art of found) {
          const key = art.sourceLabel || art.source;
          if (!seenSources.has(key)) {
            seenSources.add(key);
            picked.push(art);
            if (picked.length >= 6) break;
          }
        }
        for (const art of found) {
          if (picked.length >= 6) break;
          if (!picked.some((p) => p.url === art.url)) picked.push(art);
        }
        topCandidates = picked;
      } else if (normalizedNewsMode === 'chronology' && found.length > 6) {
        const step = (found.length - 1) / 5;
        const sampled: typeof found = [];
        const usedIdx = new Set<number>();
        for (let i = 0; i < 6; i += 1) {
          const idx = Math.min(found.length - 1, Math.round(i * step));
          if (!usedIdx.has(idx)) {
            usedIdx.add(idx);
            sampled.push(found[idx]);
          }
        }
        topCandidates = sampled;
      }

      const fetched = await Promise.all(
        topCandidates.map(async (item): Promise<NewsStoryboardSource> => {
          try {
            const full = await extractFullNewsArticle(item.url);
            return {
              title: full.title || item.title,
              sourceLabel: item.sourceLabel || full.sourceLabel,
              publishedAt: item.publishedAt || full.publishedAt,
              author: full.author || item.author,
              url: item.url,
              content: full.content || item.summary || item.title,
              images: Array.from(new Set([...(item.images || []), ...(full.images || [])])),
            };
          } catch {
            return {
              title: item.title,
              sourceLabel: item.sourceLabel,
              publishedAt: item.publishedAt,
              author: item.author,
              url: item.url,
              content: item.summary || item.title,
              images: item.images || (item.imageUrl ? [item.imageUrl] : []),
            };
          }
        })
      );
      resolvedNewsSources = fetched.filter((s) => s.content.length > 20);
    } catch {
      // Fallback halus jika jaringan berita gagal
    }
  }

  if (normalizedNewsMode === 'chronology' && resolvedNewsSources.length > 1) {
    resolvedNewsSources = [...resolvedNewsSources].sort((a, b) => {
      const ta = a.publishedAt ? new Date(a.publishedAt).getTime() : Number.MAX_SAFE_INTEGER;
      const tb = b.publishedAt ? new Date(b.publishedAt).getTime() : Number.MAX_SAFE_INTEGER;
      return (Number.isFinite(ta) ? ta : Number.MAX_SAFE_INTEGER) - (Number.isFinite(tb) ? tb : Number.MAX_SAFE_INTEGER);
    });
  }

  return { normalizedNewsMode, resolvedNewsSources, computedNewsRadar };
}

// Tahap 01 Buat Cepat: Menulis cerita & narasi saja (shot & sisipan dibuat setelah VO & subtitle terbentuk)
app.post('/api/ai/quick-script', async (req, res) => {
  try {
    const {
      topic,
      sceneCount,
      style,
      narrationStyle,
      aspectRatio,
      visualMode,
      ttsVoice,
      ttsProvider,
      newsArticles,
      newsAutoResearch,
      newsDateFrom,
      newsDateTo,
      newsMode,
    } = req.body as {
      topic: string;
      sceneCount?: number;
      style?: string;
      narrationStyle?: NarrationStyleId;
      aspectRatio?: '9:16' | '16:9';
      visualMode?: VisualSourceMode;
      ttsVoice?: string;
      ttsProvider?: TtsProviderId;
      newsArticles?: NewsStoryboardSource[];
      newsAutoResearch?: boolean;
      newsDateFrom?: string;
      newsDateTo?: string;
      newsMode?: NewsKronikMode;
    };
    if (!topic || !topic.trim()) {
      res.status(400).json({ error: 'Topik cerita tidak boleh kosong.' });
      return;
    }

    const promptDirectives = interpretQuickPromptDirectives(topic);
    const effectiveRatio: '9:16' | '16:9' =
      (promptDirectives.aspectRatio ?? aspectRatio) === '16:9' ? '16:9' : '9:16';
    const effectiveSceneCount = promptDirectives.sceneCount ?? sceneCount ?? 4;
    const effectiveStyle =
      (typeof style === 'string' && style.trim() ? style.trim() : undefined) ??
      promptDirectives.style;
    const effectiveNarrationStyle = promptDirectives.narrationStyle ?? narrationStyle;
    const effectiveVisualMode: VisualSourceMode | undefined =
      visualMode && visualMode !== 'auto' ? visualMode : promptDirectives.visualMode;
    const effectiveNewsAutoResearch =
      effectiveVisualMode === 'ai-only' ? false : Boolean(newsAutoResearch);

    const { normalizedNewsMode, resolvedNewsSources, computedNewsRadar } =
      await resolveStoryboardNewsContext({
        topic,
        newsArticles,
        newsAutoResearch: effectiveNewsAutoResearch,
        newsDateFrom,
        newsDateTo,
        newsMode,
      });

    const result = await generateQuickScriptFromTopic({
      topic: topic.trim(),
      sceneCount: effectiveSceneCount,
      style: effectiveStyle,
      narrationStyle: effectiveNarrationStyle,
      aspectRatio: effectiveRatio,
      visualMode: effectiveVisualMode,
      ttsVoice: promptDirectives.ttsVoice ?? ttsVoice,
      ttsProvider: promptDirectives.ttsProvider ?? ttsProvider,
      newsSources: effectiveVisualMode === 'ai-only' ? [] : resolvedNewsSources,
      newsMode: normalizedNewsMode,
    });
    res.json({
      ...result,
      sourceNewsArticles: resolvedNewsSources,
      newsTrendRadar: computedNewsRadar,
    });
  } catch (err) {
    const formatted = formatGeminiRouteError(err, 'Gagal menulis naskah cerita AI.');
    res.status(formatted.status).json({ error: formatted.error, detail: formatted.detail });
  }
});

// Tahap 04 Buat Cepat: AI menentukan titik pergantian shot & objek sisipan mengikuti pecahan subtitle bernomor
app.post('/api/ai/plan-shots-from-cues', async (req, res) => {
  try {
    const { topic, style, aspectRatio, visualMode, scenes } = req.body as {
      topic: string;
      style?: string;
      aspectRatio?: AspectRatioMode;
      visualMode?: VisualSourceMode;
      scenes: CuePlanningSceneInput[];
    };
    if (!Array.isArray(scenes) || scenes.length === 0) {
      res.status(400).json({ error: 'Daftar adegan & pecahan subtitle tidak boleh kosong.' });
      return;
    }
    const result = await planShotsAndInsertsFromCues({
      topic: String(topic || '').trim(),
      style,
      aspectRatio,
      visualMode,
      scenes,
    });
    res.json(result);
  } catch (err) {
    const formatted = formatGeminiRouteError(err, 'Gagal merancang shot dan sisipan berbasis subtitle.');
    res.status(formatted.status).json({ error: formatted.error, detail: formatted.detail });
  }
});

// Generate multi-scene storyboard script using Gemini (opsional: riset berita & artikel lengkap)
app.post('/api/ai/generate-storyboard', async (req, res) => {
  try {
    const {
      topic,
      sceneCount,
      style,
      narrationStyle,
      aspectRatio,
      visualMode,
      ttsVoice,
      ttsProvider,
      newsArticles,
      newsAutoResearch,
      newsDateFrom,
      newsDateTo,
      newsMode,
      newsIncludeTrendCard,
    } = req.body as {
      topic: string;
      sceneCount?: number;
      style?: string;
      narrationStyle?: NarrationStyleId;
      aspectRatio?: '9:16' | '16:9';
      visualMode?: VisualSourceMode;
      ttsVoice?: string;
      ttsProvider?: TtsProviderId;
      newsArticles?: NewsStoryboardSource[];
      newsAutoResearch?: boolean;
      newsDateFrom?: string;
      newsDateTo?: string;
      newsMode?: NewsKronikMode;
      newsIncludeTrendCard?: boolean;
    };
    if (!topic || !topic.trim()) {
      res.status(400).json({ error: 'Topik cerita tidak boleh kosong.' });
      return;
    }

    const promptDirectives = interpretQuickPromptDirectives(topic);
    const effectiveRatio: '9:16' | '16:9' =
      (promptDirectives.aspectRatio ?? aspectRatio) === '16:9' ? '16:9' : '9:16';
    const effectiveSceneCount = promptDirectives.sceneCount ?? sceneCount ?? 4;
    const effectiveStyle =
      (typeof style === 'string' && style.trim() ? style.trim() : undefined) ??
      promptDirectives.style;
    const effectiveNarrationStyle = promptDirectives.narrationStyle ?? narrationStyle;
    const effectiveVisualMode: VisualSourceMode | undefined =
      visualMode && visualMode !== 'auto' ? visualMode : promptDirectives.visualMode;
    const effectiveNewsAutoResearch =
      effectiveVisualMode === 'ai-only' ? false : Boolean(newsAutoResearch);

    const { normalizedNewsMode, resolvedNewsSources, computedNewsRadar } =
      await resolveStoryboardNewsContext({
        topic,
        newsArticles,
        newsAutoResearch: effectiveNewsAutoResearch,
        newsDateFrom,
        newsDateTo,
        newsMode,
      });

    const result = await generateStoryboardFromTopic({
      topic: topic.trim(),
      sceneCount: effectiveSceneCount,
      style: effectiveStyle,
      narrationStyle: effectiveNarrationStyle,
      aspectRatio: effectiveRatio,
      visualMode: effectiveVisualMode,
      ttsVoice: promptDirectives.ttsVoice ?? ttsVoice,
      ttsProvider: promptDirectives.ttsProvider ?? ttsProvider,
      newsSources: effectiveVisualMode === 'ai-only' ? [] : resolvedNewsSources,
      newsMode: normalizedNewsMode,
      newsTrendRadar: computedNewsRadar,
      newsIncludeTrendCard: newsIncludeTrendCard !== false,
    });
    res.json({
      ...result,
      sourceNewsArticles: resolvedNewsSources,
      newsTrendRadar: computedNewsRadar,
    });
  } catch (err) {
    const formatted = formatGeminiRouteError(err, 'Gagal membuat naskah adegan AI.');
    res.status(formatted.status).json({ error: formatted.error, detail: formatted.detail });
  }
});

// Generate concise social media caption & hashtags for a project
app.post('/api/ai/social-caption', async (req, res) => {
  try {
    const body = (req.body ?? {}) as {
      project?: ComicProject;
      projectId?: string;
      platform?: SocialPlatform;
      variantSeed?: number;
    };
    const targetProject = body.project?.scenes
      ? body.project
      : body.projectId
        ? getProjectById(body.projectId)
        : null;
    if (!targetProject) {
      res.status(400).json({ error: 'Data proyek tidak ditemukan untuk membuat caption.' });
      return;
    }
    const result = await generateSocialCaptionForProject({
      project: targetProject,
      platform: body.platform,
      variantSeed: typeof body.variantSeed === 'number' ? body.variantSeed : 0,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal membuat caption media sosial.',
    });
  }
});

// Start Node.js FFmpeg video render job (MP4 or WebM)
app.post('/api/render', (req, res) => {
  try {
    const { project, projectId, format, quality, aspectRatio, sceneIndex, includeAudio, speedMode } = req.body as {
      project?: ComicProject;
      projectId?: string;
      format?: VideoFormat;
      quality?: VideoQuality;
      aspectRatio?: ComicProject['aspectRatio'];
      sceneIndex?: number;
      includeAudio?: boolean;
      speedMode?: RenderSpeedMode;
    };

    const targetProject = project?.scenes
      ? upsertProject(project)
      : projectId
        ? getProjectById(projectId)
        : null;

    if (!targetProject) {
      res.status(404).json({ error: 'Proyek tidak ditemukan untuk dirender.' });
      return;
    }

    const fmt: VideoFormat = format === 'webm' ? 'webm' : 'mp4';
    const qual: VideoQuality =
      quality === 'hd' ? 'hd' : quality === 'preview' ? 'preview' : 'standard';
    const resolvedSpeedMode: RenderSpeedMode =
      speedMode === 'fast' || speedMode === 'quality' ? speedMode : 'balanced';
    const job = startVideoRenderJob(targetProject, fmt, qual, {
      aspectRatio:
        aspectRatio === '16:9' || aspectRatio === '9:16' || aspectRatio === '1:1'
          ? aspectRatio
          : undefined,
      sceneIndex: typeof sceneIndex === 'number' ? sceneIndex : undefined,
      includeAudio: includeAudio !== false,
      speedMode: resolvedSpeedMode,
    });
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal memulai proses render video.',
    });
  }
});

app.get('/api/render/:jobId', (req, res) => {
  const job = getRenderJob(String(req.params.jobId || ''));
  if (!job) {
    res.status(404).json({ error: 'Status render tidak ditemukan.' });
    return;
  }
  res.json({ job });
});

app.get('/api/render/:jobId/log', (req, res) => {
  const file = getRenderLogPath(String(req.params.jobId || ''));
  if (!file) {
    res.status(404).json({ error: 'Log render belum tersedia.' });
    return;
  }
  res.download(file, path.basename(file));
});

// Buka folder hasil render di file manager (aplikasi lokal).
app.post('/api/render/:jobId/reveal', (req, res) => {
  const file = getRenderOutputPath(String(req.params.jobId || ''));
  if (!file) {
    res.status(404).json({ error: 'File hasil render tidak ditemukan.' });
    return;
  }
  const folder = path.dirname(file);
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  try {
    const child = spawnProcess(cmd, [folder], { detached: true, stdio: 'ignore' });
    child.unref();
    res.json({ ok: true, folder });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal membuka folder hasil render.',
    });
  }
});

app.post('/api/render/:jobId/cancel', (req, res) => {
  const job = cancelRenderJob(String(req.params.jobId || ''));
  if (!job) {
    res.status(404).json({ error: 'Job render tidak ditemukan.' });
    return;
  }
  res.json({ job });
});

// ============================================================
// Visual Research & Evidence Engine Routes
// ============================================================
app.get('/api/research/providers', (_req, res) => {
  res.json({ providers: getVisualResearchProviderCatalog() });
});

app.get('/api/research/project/:projectId', (req, res) => {
  try {
    const store = loadProjectVisualResearch(req.params.projectId);
    res.json({ research: store });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal memuat data riset bukti proyek.',
    });
  }
});

app.post('/api/research/scene', async (req, res) => {
  try {
    const { projectId, sceneId, project, customQueries, enabledProviders, autoVisionTopK } =
      (req.body ?? {}) as {
        projectId?: string;
        sceneId?: string;
        project?: ComicProject;
        customQueries?: string[];
        enabledProviders?: VisualResearchProviderId[];
        autoVisionTopK?: number;
      };
    const targetProject = project?.scenes
      ? project
      : projectId
        ? getProjectById(projectId)
        : null;
    if (!targetProject) {
      res.status(404).json({ error: 'Proyek tidak ditemukan.' });
      return;
    }
    const targetScene = targetProject.scenes.find((s) => s.id === sceneId);
    if (!targetScene) {
      res.status(404).json({ error: 'Adegan tidak ditemukan di proyek.' });
      return;
    }
    const result = await runSceneVisualResearch({
      project: targetProject,
      scene: targetScene,
      customQueries,
      enabledProviders,
      autoVisionTopK: typeof autoVisionTopK === 'number' ? autoVisionTopK : 3,
    });
    res.json({ result });
  } catch (err) {
    const formatted = formatGeminiRouteError(err, 'Gagal menjalankan riset bukti adegan.');
    res.status(formatted.status).json({ error: formatted.error, detail: formatted.detail });
  }
});

app.post('/api/research/verify-vision', async (req, res) => {
  try {
    const { projectId, sceneId, assetId } = (req.body ?? {}) as {
      projectId?: string;
      sceneId?: string;
      assetId?: string;
    };
    if (!projectId || !sceneId || !assetId) {
      res.status(400).json({ error: 'projectId, sceneId, dan assetId wajib diisi.' });
      return;
    }
    const candidate = await verifySingleCandidateVision({ projectId, sceneId, assetId });
    res.json({ candidate });
  } catch (err) {
    const formatted = formatGeminiRouteError(err, 'Gagal menjalankan verifikasi visual AI.');
    res.status(formatted.status).json({ error: formatted.error, detail: formatted.detail });
  }
});

app.post('/api/research/approve', async (req, res) => {
  try {
    const { projectId, sceneId, shotId, assetId, action, reason } = (req.body ?? {}) as {
      projectId?: string;
      sceneId?: string;
      shotId?: string | null;
      assetId?: string;
      action?: 'approved_timeline' | 'approved_layer' | 'rejected';
      reason?: string | null;
    };
    if (!projectId || !sceneId || !assetId || !action) {
      res.status(400).json({ error: 'projectId, sceneId, assetId, dan action wajib diisi.' });
      return;
    }
    const outcome = await recordVisualApprovalDecision({
      projectId,
      sceneId,
      shotId,
      assetId,
      action,
      reason,
    });
    res.json(outcome);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Gagal mencatat persetujuan bukti visual.',
    });
  }
});

app.post('/api/research/jobs/start', (req, res) => {
  try {
    const { projectId, project, sceneIds, enabledProviders, autoVisionTopK } =
      (req.body ?? {}) as {
        projectId?: string;
        project?: ComicProject;
        sceneIds?: string[];
        enabledProviders?: VisualResearchProviderId[];
        autoVisionTopK?: number;
      };
    const targetProject = project?.scenes
      ? project
      : projectId
        ? getProjectById(projectId)
        : null;
    if (!targetProject) {
      res.status(404).json({ error: 'Proyek tidak ditemukan.' });
      return;
    }
    const job = startVisualResearchJob({
      project: targetProject,
      sceneIds,
      enabledProviders,
      autoVisionTopK: typeof autoVisionTopK === 'number' ? autoVisionTopK : 3,
    });
    res.status(202).json({ job });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Gagal memulai job riset bukti.',
    });
  }
});

app.get('/api/research/jobs/:jobId', (req, res) => {
  const job = getVisualResearchJob(String(req.params.jobId || ''));
  if (!job) {
    res.status(404).json({ error: 'Job riset bukti tidak ditemukan.' });
    return;
  }
  res.json({ job });
});

app.post('/api/research/jobs/:jobId/cancel', (req, res) => {
  const job = cancelVisualResearchJob(String(req.params.jobId || ''));
  if (!job) {
    res.status(404).json({ error: 'Job riset bukti tidak ditemukan.' });
    return;
  }
  res.json({ job });
});

// Multer & JSON error handler
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    const message =
      err instanceof Error ? err.message : 'Terjadi kesalahan pada server.';
    res.status(400).json({ error: message });
  }
);

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use('/src/assets', express.static(path.resolve(distDir, 'src', 'assets')));
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Kronik Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
