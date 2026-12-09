import crypto from 'node:crypto';
import type { ComicProject, ComicScene } from '../../src/shared/comicTypes.ts';
import type {
  ApprovalHistoryRecord,
  ResearchCandidateBundle,
  SceneResearchResult,
  VisualResearchJob,
  VisualResearchProviderId,
} from '../../src/shared/visualResearchTypes.ts';
import { downloadImageToProjectMedia } from '../freeImageProviders.ts';
import { sanitizeId } from '../storage.ts';
import {
  appendApprovalHistory,
  getSceneResearchResult,
  loadProjectVisualResearch,
  saveSceneResearchResult,
  updateCandidateInStore,
} from '../visualResearchStore.ts';
import { detectSceneVisualGap } from './gapDetector.ts';
import { generateVisualRequirements } from './requirementGenerator.ts';
import { analyzeScriptSegment } from './scriptAnalyzer.ts';
import { searchMultiSourceVisualEvidence } from './searchAdapters.ts';
import {
  evaluateMetadataAndScoreCandidate,
  runStage5VisionCheck,
  sortVerifiedCandidates,
  verifyAndRankSceneCandidates,
} from './verificationEngine.ts';

const researchJobs = new Map<string, VisualResearchJob>();
const jobAbortControllers = new Map<string, AbortController>();

export async function runSceneVisualResearch(params: {
  project: ComicProject;
  scene: ComicScene;
  customQueries?: string[];
  enabledProviders?: VisualResearchProviderId[];
  autoVisionTopK?: number;
  signal?: AbortSignal;
}): Promise<SceneResearchResult> {
  const {
    project,
    scene,
    customQueries,
    enabledProviders,
    autoVisionTopK = 3,
    signal,
  } = params;

  const safeProjectId = sanitizeId(project.id);
  const safeSceneId = sanitizeId(scene.id);

  const existing = getSceneResearchResult(safeProjectId, safeSceneId);
  const targetNarration = scene.narrationText || scene.title;
  let event =
    existing && existing.event.narrationText === targetNarration
      ? existing.event
      : await analyzeScriptSegment({
          projectId: safeProjectId,
          sceneId: safeSceneId,
          sceneTitle: scene.title,
          yearLocation: scene.yearLocation || '',
          narrationText: targetNarration,
          projectTitle: project.title,
        });

  if (signal?.aborted) throw new Error('Riset adegan dibatalkan.');

  event = await generateVisualRequirements(event, {
    customQueries,
  });

  if (signal?.aborted) throw new Error('Riset adegan dibatalkan.');

  const { assets, providerReports } = await searchMultiSourceVisualEvidence({
    projectId: safeProjectId,
    sceneId: safeSceneId,
    event,
    enabledProviders,
    signal,
  });

  if (signal?.aborted) throw new Error('Riset adegan dibatalkan.');

  const candidates = await verifyAndRankSceneCandidates({
    event,
    assets,
    autoVisionTopK,
    signal,
  });

  const gap = detectSceneVisualGap({
    event,
    candidates,
  });

  const storeBefore = loadProjectVisualResearch(safeProjectId);
  const result: SceneResearchResult = {
    projectId: safeProjectId,
    sceneId: safeSceneId,
    event,
    candidates,
    providerReports,
    gap,
    approvals: storeBefore.approvals.filter((a) => a.sceneId === safeSceneId),
    updatedAt: new Date().toISOString(),
  };

  saveSceneResearchResult(result);
  return result;
}

export async function verifySingleCandidateVision(params: {
  projectId: string;
  sceneId: string;
  assetId: string;
}): Promise<ResearchCandidateBundle> {
  const safeProjectId = sanitizeId(params.projectId);
  const safeSceneId = sanitizeId(params.sceneId);
  const sceneRes = getSceneResearchResult(safeProjectId, safeSceneId);
  if (!sceneRes) {
    throw new Error('Data riset untuk adegan ini belum ditemukan.');
  }
  const target = sceneRes.candidates.find((c) => c.asset.id === params.assetId);
  if (!target) {
    throw new Error('Kandidat gambar tidak ditemukan dalam hasil riset adegan.');
  }

  const vision = await runStage5VisionCheck({
    event: sceneRes.event,
    asset: target.asset,
  });

  const updated = updateCandidateInStore(
    safeProjectId,
    safeSceneId,
    params.assetId,
    (bundle) => ({
      asset: bundle.asset,
      verification: evaluateMetadataAndScoreCandidate({
        event: sceneRes.event,
        asset: bundle.asset,
        visionAnalysis: vision,
      }),
    })
  );

  if (!updated) {
    throw new Error('Gagal memperbarui hasil verifikasi visual kandidat.');
  }

  // Re-sort candidates and refresh gap report
  const refreshed = getSceneResearchResult(safeProjectId, safeSceneId);
  if (refreshed) {
    const sorted = sortVerifiedCandidates(refreshed.candidates);
    const gap = detectSceneVisualGap({
      event: refreshed.event,
      candidates: sorted,
    });
    saveSceneResearchResult({
      ...refreshed,
      candidates: sorted,
      gap,
      updatedAt: new Date().toISOString(),
    });
  }

  return updated;
}

export async function recordVisualApprovalDecision(params: {
  projectId: string;
  sceneId: string;
  shotId?: string | null;
  assetId: string;
  action: 'approved_timeline' | 'approved_layer' | 'rejected';
  reason?: string | null;
  selectedBy?: string;
}): Promise<{
  approval: ApprovalHistoryRecord;
  appliedLocalUrl: string | null;
  candidate: ResearchCandidateBundle;
}> {
  const safeProjectId = sanitizeId(params.projectId);
  const safeSceneId = sanitizeId(params.sceneId);
  const sceneRes = getSceneResearchResult(safeProjectId, safeSceneId);
  if (!sceneRes) {
    throw new Error('Data riset adegan belum tersedia. Jalankan riset bukti terlebih dahulu.');
  }
  const candidate = sceneRes.candidates.find((c) => c.asset.id === params.assetId);
  if (!candidate) {
    throw new Error('Kandidat gambar bukti tidak ditemukan.');
  }

  let appliedLocalUrl: string | null = null;
  if (params.action === 'approved_timeline' || params.action === 'approved_layer') {
    appliedLocalUrl = await downloadImageToProjectMedia(
      candidate.asset.imageUrl,
      safeProjectId,
      safeSceneId
    );
  }

  const approval: ApprovalHistoryRecord = {
    id: `apr-${crypto.randomUUID().slice(0, 12)}`,
    projectId: safeProjectId,
    sceneId: safeSceneId,
    shotId: params.shotId || null,
    assetId: candidate.asset.id,
    verificationId: candidate.verification.id,
    action: params.action,
    appliedLocalUrl,
    selectedBy: params.selectedBy || 'studio-user',
    reason: params.reason ? String(params.reason).trim().slice(0, 300) : null,
    createdAt: new Date().toISOString(),
  };

  appendApprovalHistory(approval);

  return {
    approval,
    appliedLocalUrl,
    candidate,
  };
}

export function startVisualResearchJob(params: {
  project: ComicProject;
  sceneIds?: string[];
  enabledProviders?: VisualResearchProviderId[];
  autoVisionTopK?: number;
}): VisualResearchJob {
  const { project, sceneIds, enabledProviders, autoVisionTopK = 3 } = params;
  const safeProjectId = sanitizeId(project.id);
  const targetScenes =
    Array.isArray(sceneIds) && sceneIds.length > 0
      ? project.scenes.filter((s) => sceneIds.includes(s.id))
      : project.scenes;

  if (targetScenes.length === 0) {
    throw new Error('Tidak ada adegan yang dipilih untuk diriset.');
  }

  const jobId = `vrj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const controller = new AbortController();
  jobAbortControllers.set(jobId, controller);

  const job: VisualResearchJob = {
    id: jobId,
    projectId: safeProjectId,
    scope: targetScenes.length === 1 && sceneIds?.length === 1 ? 'scene' : 'project',
    status: 'running',
    stage: 'prepare',
    message: `Menyiapkan riset bukti untuk ${targetScenes.length} adegan...`,
    totalScenes: targetScenes.length,
    completedScenes: 0,
    currentSceneId: targetScenes[0]?.id ?? null,
    currentSceneTitle: targetScenes[0]?.title ?? null,
    progress: 2,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
  };
  researchJobs.set(jobId, job);

  void (async () => {
    try {
      for (let i = 0; i < targetScenes.length; i += 1) {
        if (controller.signal.aborted) {
          job.status = 'cancelled';
          job.stage = 'cancelled';
          job.message = 'Riset bukti dibatalkan oleh pengguna.';
          job.finishedAt = new Date().toISOString();
          return;
        }
        const sc = targetScenes[i];
        job.currentSceneId = sc.id;
        job.currentSceneTitle = sc.title;
        job.stage = 'analyzing_and_verifying';
        job.message = `Meriset & memverifikasi adegan ${i + 1}/${targetScenes.length}: ${sc.title}`;
        job.progress = Math.max(
          5,
          Math.min(95, Math.round((i / targetScenes.length) * 100))
        );

        await runSceneVisualResearch({
          project,
          scene: sc,
          enabledProviders,
          autoVisionTopK,
          signal: controller.signal,
        });

        job.completedScenes = i + 1;
        job.progress = Math.min(
          98,
          Math.round(((i + 1) / targetScenes.length) * 100)
        );
      }

      if (controller.signal.aborted) {
        job.status = 'cancelled';
        job.stage = 'cancelled';
        job.message = 'Riset bukti dibatalkan oleh pengguna.';
      } else {
        job.status = 'completed';
        job.stage = 'done';
        job.progress = 100;
        job.message = `Riset bukti selesai untuk ${targetScenes.length} adegan.`;
      }
      job.finishedAt = new Date().toISOString();
    } catch (err) {
      if (controller.signal.aborted) {
        job.status = 'cancelled';
        job.stage = 'cancelled';
        job.message = 'Riset bukti dibatalkan oleh pengguna.';
      } else {
        job.status = 'failed';
        job.stage = 'failed';
        job.error = err instanceof Error ? err.message : String(err);
        job.message = job.error;
      }
      job.finishedAt = new Date().toISOString();
    } finally {
      jobAbortControllers.delete(jobId);
    }
  })();

  return job;
}

export function getVisualResearchJob(jobId: string): VisualResearchJob | null {
  return researchJobs.get(jobId) ?? null;
}

export function cancelVisualResearchJob(jobId: string): VisualResearchJob | null {
  const job = researchJobs.get(jobId);
  if (!job) return null;
  if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
    return job;
  }
  const ctrl = jobAbortControllers.get(jobId);
  ctrl?.abort();
  job.status = 'cancelled';
  job.stage = 'cancelled';
  job.message = 'Riset bukti dibatalkan oleh pengguna.';
  job.finishedAt = new Date().toISOString();
  return job;
}
