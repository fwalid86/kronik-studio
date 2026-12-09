import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ApprovalHistoryRecord,
  ProjectVisualResearchStore,
  ResearchCandidateBundle,
  SceneResearchResult,
} from '../src/shared/visualResearchTypes.ts';
import { DATA_DIR, ensureDataDirs, sanitizeId } from './storage.ts';

export const RESEARCH_DIR = path.resolve(DATA_DIR, 'research');
export const RESEARCH_CACHE_DIR = path.resolve(RESEARCH_DIR, 'cache');

const QUERY_CACHE_TTL_MS = 1000 * 60 * 30; // 30 minutes

export function ensureResearchDirs(): void {
  ensureDataDirs();
  fs.mkdirSync(RESEARCH_DIR, { recursive: true });
  fs.mkdirSync(RESEARCH_CACHE_DIR, { recursive: true });
}

function getProjectResearchFilePath(projectId: string): string {
  ensureResearchDirs();
  const safeId = sanitizeId(projectId);
  const filePath = path.resolve(RESEARCH_DIR, `${safeId}.json`);
  if (!filePath.startsWith(RESEARCH_DIR + path.sep)) {
    throw new Error('Akses file riset proyek ditolak.');
  }
  return filePath;
}

export function createEmptyResearchStore(projectId: string): ProjectVisualResearchStore {
  return {
    projectId: sanitizeId(projectId),
    eventsByScene: {},
    candidatesByScene: {},
    providerReportsByScene: {},
    gapsByScene: {},
    approvals: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadProjectVisualResearch(projectId: string): ProjectVisualResearchStore {
  const safeId = sanitizeId(projectId);
  const filePath = getProjectResearchFilePath(safeId);
  if (!fs.existsSync(filePath)) {
    return createEmptyResearchStore(safeId);
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ProjectVisualResearchStore>;
    return {
      projectId: safeId,
      eventsByScene:
        parsed?.eventsByScene && typeof parsed.eventsByScene === 'object'
          ? parsed.eventsByScene
          : {},
      candidatesByScene:
        parsed?.candidatesByScene && typeof parsed.candidatesByScene === 'object'
          ? parsed.candidatesByScene
          : {},
      providerReportsByScene:
        parsed?.providerReportsByScene && typeof parsed.providerReportsByScene === 'object'
          ? parsed.providerReportsByScene
          : {},
      gapsByScene:
        parsed?.gapsByScene && typeof parsed.gapsByScene === 'object'
          ? parsed.gapsByScene
          : {},
      approvals: Array.isArray(parsed?.approvals) ? parsed.approvals : [],
      updatedAt:
        typeof parsed?.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch {
    return createEmptyResearchStore(safeId);
  }
}

export function saveProjectVisualResearch(
  store: ProjectVisualResearchStore
): ProjectVisualResearchStore {
  const safeId = sanitizeId(store.projectId);
  const filePath = getProjectResearchFilePath(safeId);
  const next: ProjectVisualResearchStore = {
    ...store,
    projectId: safeId,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export function saveSceneResearchResult(
  result: SceneResearchResult
): ProjectVisualResearchStore {
  const safeProjectId = sanitizeId(result.projectId);
  const safeSceneId = sanitizeId(result.sceneId);
  const store = loadProjectVisualResearch(safeProjectId);
  store.eventsByScene[safeSceneId] = result.event;
  store.candidatesByScene[safeSceneId] = result.candidates;
  store.providerReportsByScene[safeSceneId] = result.providerReports;
  store.gapsByScene[safeSceneId] = result.gap;
  return saveProjectVisualResearch(store);
}

export function updateCandidateInStore(
  projectId: string,
  sceneId: string,
  assetId: string,
  updater: (bundle: ResearchCandidateBundle) => ResearchCandidateBundle
): ResearchCandidateBundle | null {
  const safeProjectId = sanitizeId(projectId);
  const safeSceneId = sanitizeId(sceneId);
  const store = loadProjectVisualResearch(safeProjectId);
  const list = store.candidatesByScene[safeSceneId] ?? [];
  const idx = list.findIndex((c) => c.asset.id === assetId);
  if (idx < 0) return null;
  const updated = updater(list[idx]);
  list[idx] = updated;
  store.candidatesByScene[safeSceneId] = list;
  saveProjectVisualResearch(store);
  return updated;
}

export function appendApprovalHistory(
  record: ApprovalHistoryRecord
): ProjectVisualResearchStore {
  const safeProjectId = sanitizeId(record.projectId);
  const store = loadProjectVisualResearch(safeProjectId);
  store.approvals = [record, ...store.approvals].slice(0, 500);
  return saveProjectVisualResearch(store);
}

export function getSceneResearchResult(
  projectId: string,
  sceneId: string
): SceneResearchResult | null {
  const safeProjectId = sanitizeId(projectId);
  const safeSceneId = sanitizeId(sceneId);
  const store = loadProjectVisualResearch(safeProjectId);
  const event = store.eventsByScene[safeSceneId];
  if (!event) return null;
  return {
    projectId: safeProjectId,
    sceneId: safeSceneId,
    event,
    candidates: store.candidatesByScene[safeSceneId] ?? [],
    providerReports: store.providerReportsByScene[safeSceneId] ?? [],
    gap: store.gapsByScene[safeSceneId] ?? null,
    approvals: store.approvals.filter((a) => a.sceneId === safeSceneId),
    updatedAt: event.updatedAt,
  };
}

function getQueryCachePath(cacheKey: string): string {
  ensureResearchDirs();
  const hash = crypto.createHash('sha256').update(cacheKey).digest('hex');
  const filePath = path.resolve(RESEARCH_CACHE_DIR, `${hash}.json`);
  if (!filePath.startsWith(RESEARCH_CACHE_DIR + path.sep)) {
    throw new Error('Akses cache riset ditolak.');
  }
  return filePath;
}

export function readResearchQueryCache<T>(cacheKey: string): T | null {
  try {
    const filePath = getQueryCachePath(cacheKey);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as { savedAt?: number; data?: T };
    if (
      typeof parsed?.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > QUERY_CACHE_TTL_MS
    ) {
      return null;
    }
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

export function writeResearchQueryCache<T>(cacheKey: string, data: T): void {
  try {
    const filePath = getQueryCachePath(cacheKey);
    fs.writeFileSync(
      filePath,
      JSON.stringify({ savedAt: Date.now(), data }),
      'utf8'
    );
  } catch {
    // Non-fatal cache write failure
  }
}
