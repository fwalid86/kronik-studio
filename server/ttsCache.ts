import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { TtsProviderId } from '../src/shared/comicTypes.ts';
import {
  DATA_DIR,
  getProjectMediaDir,
  probeAudioDurationSec,
  sanitizeFilename,
} from './storage.ts';

export const TTS_CACHE_DIR = path.resolve(DATA_DIR, 'tts-cache');
const INDEX_FILE = path.resolve(TTS_CACHE_DIR, 'index.json');
const CACHE_KEY_PATTERN = /^[a-f0-9]{16,64}$/;

export interface TtsCacheIdentity {
  provider: TtsProviderId;
  voice: string;
  text: string;
  stylePrompt?: string;
}

export interface TtsBatchSegmentMeta {
  sceneId: string;
  title?: string;
  text: string;
  startSec: number;
  endSec: number;
}

export interface TtsCacheEntry {
  key: string;
  file: string;
  audioUrl?: string;
  provider: TtsProviderId;
  voice: string;
  text: string;
  stylePrompt: string;
  durationSec: number;
  bytes: number;
  createdAt: string;
  lastUsedAt: string;
  projectId: string;
  sceneId: string;
  wordTimings?: Array<{ word: string; start: number; end: number }>;
  isBatch?: boolean;
  sceneCount?: number;
  batchSegments?: TtsBatchSegmentMeta[];
}

export interface TtsCacheSummary {
  count: number;
  bytes: number;
}

function ensureCacheDir() {
  fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
}

function cacheFilePath(file: string): string {
  return path.resolve(TTS_CACHE_DIR, path.basename(file));
}

function buildCacheAudioUrl(key: string): string {
  return `/api/tts/cache/${encodeURIComponent(key)}/audio`;
}

function readEntries(): TtsCacheEntry[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8')) as
      | { entries?: TtsCacheEntry[] }
      | TtsCacheEntry[];
    const raw = Array.isArray(parsed) ? parsed : parsed?.entries ?? [];
    return raw.filter(
      (entry) =>
        entry &&
        typeof entry.key === 'string' &&
        CACHE_KEY_PATTERN.test(entry.key) &&
        typeof entry.file === 'string' &&
        fs.existsSync(cacheFilePath(entry.file))
    );
  } catch {
    return [];
  }
}

function writeEntries(entries: TtsCacheEntry[]) {
  ensureCacheDir();
  const temp = `${INDEX_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify({ version: 1, entries }, null, 2));
  fs.renameSync(temp, INDEX_FILE);
}

/** Kunci cache stabil dari provider + suara + teks + gaya, sehingga teks sama tidak di-sintesis ulang. */
export function computeTtsCacheKey(identity: TtsCacheIdentity): string {
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        provider: identity.provider,
        voice: identity.voice,
        text: identity.text.trim(),
        stylePrompt: (identity.stylePrompt ?? '').trim(),
      })
    )
    .digest('hex')
    .slice(0, 40);
}

export function getTtsCacheAudioPathByKey(key: string): string | null {
  if (!CACHE_KEY_PATTERN.test(String(key || ''))) return null;
  const entry = readEntries().find((item) => item.key === key);
  if (!entry) return null;
  const resolved = cacheFilePath(entry.file);
  if (!resolved.startsWith(TTS_CACHE_DIR + path.sep) || !fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}

export function findTtsCacheEntryByKey(key: string): TtsCacheEntry | null {
  if (!CACHE_KEY_PATTERN.test(String(key || ''))) return null;
  const entry = readEntries().find((item) => item.key === key);
  if (!entry) return null;
  try {
    entry.bytes = fs.statSync(cacheFilePath(entry.file)).size;
    entry.audioUrl = buildCacheAudioUrl(entry.key);
    return entry;
  } catch {
    return null;
  }
}

export function findTtsCacheEntry(
  identity: TtsCacheIdentity
): TtsCacheEntry | null {
  return findTtsCacheEntryByKey(computeTtsCacheKey(identity));
}

export function touchTtsCacheEntry(key: string) {
  const entries = readEntries();
  const entry = entries.find((item) => item.key === key);
  if (!entry) return;
  entry.lastUsedAt = new Date().toISOString();
  writeEntries(entries);
}

export function updateTtsCacheBatchSegments(
  key: string,
  batchSegments: TtsBatchSegmentMeta[]
): TtsCacheEntry | null {
  if (!CACHE_KEY_PATTERN.test(String(key || ''))) return null;
  const entries = readEntries();
  const entry = entries.find((item) => item.key === key);
  if (!entry) return null;
  entry.isBatch = true;
  entry.sceneCount = batchSegments.length;
  entry.batchSegments = batchSegments;
  entry.lastUsedAt = new Date().toISOString();
  writeEntries(entries);
  return { ...entry, audioUrl: buildCacheAudioUrl(entry.key) };
}

export function storeTtsCacheEntry(input: {
  identity: TtsCacheIdentity;
  projectId: string;
  sceneId: string;
  sourcePath: string;
  durationSec: number;
  wordTimings?: Array<{ word: string; start: number; end: number }>;
  isBatch?: boolean;
  sceneCount?: number;
  batchSegments?: TtsBatchSegmentMeta[];
}): TtsCacheEntry {
  ensureCacheDir();
  const key = computeTtsCacheKey(input.identity);
  const ext = path.extname(input.sourcePath) || '.mp3';
  const file = `${key}${ext}`;
  const target = cacheFilePath(file);
  const temp = `${target}.part`;
  try {
    fs.copyFileSync(input.sourcePath, temp);
    fs.renameSync(temp, target);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }

  const now = new Date().toISOString();
  const entry: TtsCacheEntry = {
    key,
    file,
    audioUrl: buildCacheAudioUrl(key),
    provider: input.identity.provider,
    voice: input.identity.voice,
    text: input.identity.text.trim(),
    stylePrompt: (input.identity.stylePrompt ?? '').trim(),
    durationSec: input.durationSec,
    bytes: fs.statSync(target).size,
    createdAt: now,
    lastUsedAt: now,
    projectId: input.projectId,
    sceneId: input.sceneId,
    wordTimings: input.wordTimings,
    ...(input.isBatch ? { isBatch: true } : {}),
    ...(typeof input.sceneCount === 'number' ? { sceneCount: input.sceneCount } : {}),
    ...(Array.isArray(input.batchSegments) ? { batchSegments: input.batchSegments } : {}),
  };

  const rest = readEntries().filter((item) => item.key !== key);
  rest.unshift(entry);
  writeEntries(rest);
  return entry;
}

/** Salin audio dari cache ke folder media proyek, jadi menghapus cache tidak memutus audio adegan. */
export async function materializeTtsCacheEntry(
  entry: TtsCacheEntry,
  projectId: string,
  sceneId: string
): Promise<{ audioUrl: string; filePath: string; durationSec: number; filename: string }> {
  const source = cacheFilePath(entry.file);
  const dir = getProjectMediaDir(projectId);
  const safeScene =
    String(sceneId || 'scene').replace(/[^a-zA-Z0-9_-]/g, '') || 'scene';
  const ext = path.extname(entry.file) || '.mp3';
  const filename = `tts-${safeScene}-${Date.now()}${ext}`;
  const target = path.resolve(dir, filename);
  const temp = `${target}.part`;

  try {
    fs.copyFileSync(source, temp);
    fs.renameSync(temp, target);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }

  const durationSec =
    entry.durationSec > 0
      ? entry.durationSec
      : await probeAudioDurationSec(target);

  return {
    audioUrl: `/api/media/${encodeURIComponent(projectId)}/${encodeURIComponent(
      filename
    )}`,
    filePath: target,
    durationSec,
    filename,
  };
}

export function listTtsCache(): {
  entries: TtsCacheEntry[];
  summary: TtsCacheSummary;
} {
  const entries = readEntries()
    .map((entry) => {
      const audioUrl = buildCacheAudioUrl(entry.key);
      try {
        return {
          ...entry,
          audioUrl,
          bytes: fs.statSync(cacheFilePath(entry.file)).size,
        };
      } catch {
        return { ...entry, audioUrl };
      }
    })
    .sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt));

  return {
    entries,
    summary: {
      count: entries.length,
      bytes: entries.reduce((total, entry) => total + (entry.bytes || 0), 0),
    },
  };
}

export function deleteTtsCacheEntry(key: string): boolean {
  if (!CACHE_KEY_PATTERN.test(String(key || ''))) return false;
  const entries = readEntries();
  const entry = entries.find((item) => item.key === key);
  if (!entry) return false;
  fs.rmSync(cacheFilePath(entry.file), { force: true });
  writeEntries(entries.filter((item) => item.key !== key));
  return true;
}

export function clearTtsCache(): number {
  const entries = readEntries();
  for (const entry of entries) {
    fs.rmSync(cacheFilePath(entry.file), { force: true });
  }
  writeEntries([]);
  return entries.length;
}

/** Dipakai saat menyimpan hasil generate agar nama file media tetap aman. */
export function resolveProjectMediaFile(
  projectId: string,
  audioUrl: string
): string {
  const rawName = decodeURIComponent(audioUrl.split('/').pop() || '');
  const dir = getProjectMediaDir(projectId);
  const target = path.resolve(dir, sanitizeFilename(rawName));
  if (!target.startsWith(dir + path.sep)) {
    throw new Error('Berkas audio TTS tidak valid.');
  }
  return target;
}
