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
import { generateTtsAudio, getProviderCatalog } from './server/ttsProviders.ts';
import {
  clearTtsCache,
  deleteTtsCacheEntry,
  listTtsCache,
} from './server/ttsCache.ts';
import {
  generateComicImage,
  generateStoryboardFromTopic,
  runStudioAssistant,
} from './server/aiProviders.ts';
import {
  cancelRenderJob,
  getRenderJob,
  getRenderLogPath,
  getRenderOutputPath,
  startVideoRenderJob,
  type VideoFormat,
  type VideoQuality,
} from './server/renderVideo.ts';
import { spawn as spawnProcess } from 'node:child_process';
import type { ComicProject } from './src/shared/comicTypes.ts';
import { createBlankProject } from './src/shared/defaultProject.ts';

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
    const { projectId, sceneId, text, provider, voice, stylePrompt } = req.body as {
      projectId: string;
      sceneId: string;
      text: string;
      provider: ComicProject['ttsProvider'];
      voice: string;
      stylePrompt?: string;
    };

    const result = await generateTtsAudio({
      projectId: sanitizeId(projectId),
      sceneId: sanitizeId(sceneId),
      text,
      provider: provider || 'edge-tts',
      voice: voice || 'id-ID-GadisNeural',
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

// Cache suara TTS: daftar, hapus satu entri, atau bersihkan semuanya.
app.get('/api/tts/cache', (_req, res) => {
  try {
    res.json(listTtsCache());
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal membaca cache TTS.',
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

const FREE_IMAGE_STOPWORDS = new Set([
  'close', 'closeup', 'close-up', 'wide', 'medium', 'shot', 'angle', 'view', 'bird', 'aerial',
  'dramatic', 'cinematic', 'lighting', 'shadow', 'shadows', 'dark', 'moody', 'vibrant', 'color',
  'hyperrealistic', 'photorealistic', 'realistic', 'archival', 'documentary', 'photograph',
  'photography', 'photo', 'picture', 'image', 'illustration', 'painting', 'vintage', 'retro',
  'historic', 'historical', 'scene', 'depiction', 'showing', 'background', 'foreground',
  'portrait', 'vertical', 'horizontal', 'landscape', 'widescreen', 'framing', 'detailed',
  'high', 'resolution', '4k', '8k', 'text', 'watermark', 'watermarks', 'bubbles', 'speech',
  'with', 'and', 'the', 'for', 'from', 'into', 'onto', 'over', 'under', 'near', 'about',
  'ilustrasi', 'foto', 'nyata', 'gambar', 'suasana', 'adegan', 'latar', 'tampak', 'sudut',
  'kamera', 'dengan', 'yang', 'dari', 'pada', 'atau', 'dan', 'tanpa', 'teks', 'dramatis',
  'sinematik', 'arsip', 'dokumenter', 'rekonstruksi', 'secara', 'sedang', 'dalam', 'untuk',
]);

function extractCleanSearchQueries(keywords?: string, query?: string): string[] {
  const cleanTokens = (text: string): string[] => {
    const normalized = text
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!normalized) return [];
    const tokens = normalized
      .split(' ')
      .map((t) => t.replace(/^-+|-+$/g, ''))
      .filter((t) => t.length >= 3 && !FREE_IMAGE_STOPWORDS.has(t.toLowerCase()));
    return Array.from(new Set(tokens));
  };

  const kwRaw = String(keywords || '').trim();
  const qRaw = String(query || '').trim();
  const kwTokens = cleanTokens(kwRaw);
  const qTokens = cleanTokens(qRaw);

  // Prioritaskan kata kunci yang memiliki huruf kapital / angka (tokoh, lokasi, tahun)
  const rankTokens = (arr: string[]) =>
    [...arr].sort((a, b) => {
      const aProper = /^[A-Z0-9]/.test(a) ? 1 : 0;
      const bProper = /^[A-Z0-9]/.test(b) ? 1 : 0;
      if (aProper !== bProper) return bProper - aProper;
      return b.length - a.length;
    });

  const rankedQ = rankTokens(qTokens);
  const out: string[] = [];
  const pushQ = (s: string) => {
    const trimmed = s.replace(/\s+/g, ' ').trim();
    if (trimmed.length >= 2 && !out.includes(trimmed)) out.push(trimmed);
  };

  if (kwRaw && kwRaw.split(/\s+/).length <= 5) {
    pushQ(kwRaw);
  }
  if (kwTokens.length > 0) {
    pushQ(kwTokens.slice(0, 4).join(' '));
    pushQ(kwTokens.slice(0, 2).join(' '));
  }
  if (qTokens.length > 0) {
    pushQ(qTokens.slice(0, 4).join(' '));
    pushQ(rankedQ.slice(0, 3).join(' '));
    pushQ(rankedQ.slice(0, 2).join(' '));
    if (rankedQ[0]) pushQ(rankedQ[0]);
  }
  if (out.length === 0 && qRaw) {
    pushQ(qRaw.split(/\s+/).slice(0, 3).join(' '));
  }
  return out.slice(0, 6);
}

interface ImageCandidate {
  url: string;
  width: number;
  height: number;
  score: number;
}

function isBadImageUrl(url: string, queryText: string): boolean {
  const lower = url.toLowerCase();
  if (!lower.startsWith('http')) return true;
  if (/\.(svg|djvu|tiff?|pdf|ogv|webm|mp4)(\?|$)/i.test(lower)) return true;
  if (/logo|icon|emblem|coat_of_arms|flag_of_|nuvola|commons-logo|wiki-logo|ambox|padlock/i.test(lower)) {
    return true;
  }
  const wantsMap = /\b(map|peta|atlas|chart|globe)\b/i.test(queryText);
  if (!wantsMap && /blank_map|location_map|locator_map/i.test(lower)) return true;
  return false;
}

function scoreImageCandidate(
  url: string,
  width: number,
  height: number,
  baseBoost: number,
  aspectRatio?: string
): number {
  let score = baseBoost;
  if (/\.(jpe?g|webp)(\?|$)/i.test(url)) score += 12;
  else if (/\.png(\?|$)/i.test(url)) score += 6;
  if (width >= 600 && height >= 400) score += 8;
  if (width > 0 && height > 0) {
    const isPortraitImg = height >= width;
    if (aspectRatio === '9:16' && isPortraitImg) score += 10;
    else if (aspectRatio === '16:9' && !isPortraitImg) score += 10;
  }
  return score;
}

async function searchWikipediaImages(
  host: string,
  q: string,
  aspectRatio?: string
): Promise<ImageCandidate[]> {
  const url = `https://${host}/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    q
  )}&gsrlimit=6&prop=pageimages&piprop=original|thumbnail&pithumbsize=1280&format=json&origin=*`;
  const r = await fetch(url, {
    headers: { 'User-Agent': 'KronikStudio/1.0 (https://kronik.studio)' },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  if (json?.error) return [];
  const pages = Object.values(json?.query?.pages || {}) as any[];
  const out: ImageCandidate[] = [];
  for (const p of pages) {
    const thumb = p?.thumbnail;
    const orig = p?.original;
    const chosen = thumb?.source
      ? { url: String(thumb.source), w: Number(thumb.width || 0), h: Number(thumb.height || 0) }
      : orig?.source
        ? { url: String(orig.source), w: Number(orig.width || 0), h: Number(orig.height || 0) }
        : null;
    if (!chosen || !chosen.url) continue;
    if (isBadImageUrl(chosen.url, q)) continue;
    if (chosen.w > 0 && chosen.w < 320) continue;
    if (chosen.h > 0 && chosen.h < 220) continue;
    out.push({
      url: chosen.url,
      width: chosen.w,
      height: chosen.h,
      score: scoreImageCandidate(chosen.url, chosen.w, chosen.h, 30, aspectRatio),
    });
  }
  return out;
}

async function searchWikimediaCommonsImages(
  q: string,
  aspectRatio?: string
): Promise<ImageCandidate[]> {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    q
  )}&gsrnamespace=6&gsrlimit=10&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1280&format=json&origin=*`;
  const r = await fetch(url, {
    headers: { 'User-Agent': 'KronikStudio/1.0 (https://kronik.studio)' },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  if (json?.error) return [];
  const pages = Object.values(json?.query?.pages || {}) as any[];
  const out: ImageCandidate[] = [];
  for (const p of pages) {
    const info = p?.imageinfo?.[0];
    if (!info) continue;
    const mime = String(info?.mime || '').toLowerCase();
    const isRasterMime = mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
    const rawUrl = String(info?.thumburl || info?.url || '');
    if (!rawUrl || (!isRasterMime && !/\.(jpe?g|png|webp)(\?|$)/i.test(rawUrl))) continue;
    if (isBadImageUrl(rawUrl, q)) continue;
    const w = Number(info?.thumbwidth || info?.width || 0);
    const h = Number(info?.thumbheight || info?.height || 0);
    if (w > 0 && w < 320) continue;
    if (h > 0 && h < 220) continue;
    out.push({
      url: rawUrl,
      width: w,
      height: h,
      score: scoreImageCandidate(rawUrl, w, h, 22, aspectRatio),
    });
  }
  return out;
}

async function searchOpenverseImages(
  q: string,
  aspectRatio?: string
): Promise<ImageCandidate[]> {
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=10&format=json`;
  const r = await fetch(url, {
    headers: { 'User-Agent': 'KronikStudio/1.0 (https://kronik.studio)' },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) return [];
  const json = (await r.json()) as any;
  const results = Array.isArray(json?.results) ? json.results : [];
  const out: ImageCandidate[] = [];
  for (const item of results) {
    const u = String(item?.url || '');
    if (!u || isBadImageUrl(u, q)) continue;
    const w = Number(item?.width || 0);
    const h = Number(item?.height || 0);
    if (w > 0 && w < 320) continue;
    if (h > 0 && h < 220) continue;
    out.push({
      url: u,
      width: w,
      height: h,
      score: scoreImageCandidate(u, w, h, 26, aspectRatio),
    });
  }
  return out;
}

// Cari gambar/foto nyata gratis multi-sumber (Wikipedia PageImages + Wikimedia Commons + Openverse)
app.post('/api/ai/search-free-image', async (req, res) => {
  try {
    const { query, keywords, projectId, sceneId, excludeUrls, aspectRatio } = req.body as {
      query?: string;
      keywords?: string;
      projectId?: string;
      sceneId?: string;
      excludeUrls?: string[];
      aspectRatio?: string;
    };
    const q = (query || keywords || '').trim();
    if (!q) {
      res.status(400).json({ error: 'Query pencarian gambar tidak boleh kosong.' });
      return;
    }

    const excluded = new Set(
      (Array.isArray(excludeUrls) ? excludeUrls : [])
        .map((u) => String(u || '').trim().split('?')[0])
        .filter(Boolean)
    );
    const searchQueries = extractCleanSearchQueries(keywords, query);
    const collected = new Map<string, ImageCandidate>();

    for (const cq of searchQueries) {
      const [enWiki, idWiki, commons, openverse] = await Promise.allSettled([
        searchWikipediaImages('en.wikipedia.org', cq, aspectRatio),
        searchWikipediaImages('id.wikipedia.org', cq, aspectRatio),
        searchWikimediaCommonsImages(cq, aspectRatio),
        searchOpenverseImages(cq, aspectRatio),
      ]);
      for (const settled of [enWiki, openverse, idWiki, commons]) {
        if (settled.status !== 'fulfilled') continue;
        for (const cand of settled.value) {
          const norm = cand.url.split('?')[0];
          if (excluded.has(norm) || excluded.has(cand.url)) continue;
          const prev = collected.get(norm);
          if (!prev || cand.score > prev.score) {
            collected.set(norm, cand);
          }
        }
      }
      if (collected.size >= 4) break;
    }

    const sortedCandidates = Array.from(collected.values()).sort((a, b) => b.score - a.score);
    const urls = sortedCandidates.map((c) => c.url);
    if (urls.length === 0) {
      res.status(404).json({ error: 'Tidak ditemukan foto/gambar gratis yang sesuai.' });
      return;
    }

    let finalUrl = urls[0];
    let matchedSourceUrl = urls[0];
    if (projectId) {
      const safeProject = sanitizeId(projectId);
      const mediaDir = getProjectMediaDir(safeProject);
      const safeScene = String(sceneId || 'free').replace(/[^a-zA-Z0-9_-]/g, '') || 'free';
      let downloaded = false;
      for (const candidate of urls.slice(0, 6)) {
        try {
          const imgRes = await fetch(candidate, {
            headers: { 'User-Agent': 'KronikStudio/1.0 (https://kronik.studio)' },
            signal: AbortSignal.timeout(12000),
          });
          if (!imgRes.ok) continue;
          const contentType = String(imgRes.headers.get('content-type') || '').toLowerCase();
          if (!contentType.startsWith('image/') || contentType.includes('svg')) continue;
          const buf = Buffer.from(await imgRes.arrayBuffer());
          if (buf.length < 3000) continue;
          const ext = contentType.includes('png')
            ? '.png'
            : contentType.includes('webp')
              ? '.webp'
              : '.jpg';
          const filename = `free-${safeScene}-${Date.now()}${ext}`;
          const filePath = path.resolve(mediaDir, filename);
          fs.writeFileSync(filePath, buf);
          finalUrl = `/api/media/${encodeURIComponent(safeProject)}/${encodeURIComponent(filename)}`;
          matchedSourceUrl = candidate;
          downloaded = true;
          break;
        } catch {
          // Coba kandidat berikutnya
        }
      }
      if (!downloaded) {
        // Kembalikan URL kandidat langsung jika pengunduhan lokal tidak bisa
        finalUrl = urls[0];
      }
    }

    res.json({ imageUrl: finalUrl, sourceUrl: matchedSourceUrl, candidates: urls.slice(0, 8) });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal mencari gambar gratis.',
    });
  }
});

// Generate AI Comic illustration matching scene narration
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
    } = req.body as {
      projectId: string;
      sceneId: string;
      narrationText: string;
      customVisualPrompt?: string;
      stylePrompt: string;
      aspectRatio: ComicProject['aspectRatio'];
      provider: ComicProject['aiImageProvider'];
    };

    const result = await generateComicImage({
      projectId: sanitizeId(projectId),
      sceneId: sanitizeId(sceneId),
      narrationText,
      customVisualPrompt,
      stylePrompt,
      aspectRatio: aspectRatio === '16:9' ? '16:9' : '9:16',
      provider: provider || 'pollinations-flux',
    });

    res.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal membuat gambar komik AI.';
    const isUpstreamFailure = /^Pollinations AI|^OpenAI Image|^Gemini Image/i.test(message);
    res.status(isUpstreamFailure ? 502 : 400).json({ error: message });
  }
});

// Generate multi-scene storyboard script using Gemini
app.post('/api/ai/generate-storyboard', async (req, res) => {
  try {
    const { topic, sceneCount, style, aspectRatio } = req.body as {
      topic: string;
      sceneCount?: number;
      style?: string;
      aspectRatio?: '9:16' | '16:9';
    };
    if (!topic || !topic.trim()) {
      res.status(400).json({ error: 'Topik cerita tidak boleh kosong.' });
      return;
    }
    const result = await generateStoryboardFromTopic({
      topic: topic.trim(),
      sceneCount: sceneCount ?? 4,
      style: typeof style === 'string' && style.trim() ? style.trim() : undefined,
      aspectRatio: aspectRatio === '16:9' ? '16:9' : '9:16',
    });
    res.json(result);
  } catch (err) {
    const formatted = formatGeminiRouteError(err, 'Gagal membuat naskah adegan AI.');
    res.status(formatted.status).json({ error: formatted.error, detail: formatted.detail });
  }
});

// Start Node.js FFmpeg video render job (MP4 or WebM)
app.post('/api/render', (req, res) => {
  try {
    const { project, projectId, format, quality, aspectRatio, sceneIndex, includeAudio } = req.body as {
      project?: ComicProject;
      projectId?: string;
      format?: VideoFormat;
      quality?: VideoQuality;
      aspectRatio?: ComicProject['aspectRatio'];
      sceneIndex?: number;
      includeAudio?: boolean;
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
    const job = startVideoRenderJob(targetProject, fmt, qual, {
      aspectRatio:
        aspectRatio === '16:9' || aspectRatio === '9:16' || aspectRatio === '1:1'
          ? aspectRatio
          : undefined,
      sceneIndex: typeof sceneIndex === 'number' ? sceneIndex : undefined,
      includeAudio: includeAudio !== false,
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
