import type {
  ApprovalHistoryRecord,
  ProjectVisualResearchStore,
  ResearchCandidateBundle,
  ResearchProviderReport,
  SceneResearchResult,
  VisualResearchJob,
  VisualResearchProviderId,
} from '../shared/visualResearchTypes';
import type { ComicProject } from '../shared/comicTypes';

async function researchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const raw = await res.text().catch(() => '');
  let parsed: (T & { error?: string }) | null = null;
  if (raw) {
    try {
      parsed = JSON.parse(raw) as T & { error?: string };
    } catch {
      parsed = null;
    }
  }
  if (!res.ok) {
    throw new Error(parsed?.error || `Permintaan riset bukti gagal (${res.status}).`);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Respons server riset bukti tidak valid.');
  }
  return parsed;
}

export async function fetchResearchProviders(): Promise<ResearchProviderReport[]> {
  const res = await researchJson<{ providers: ResearchProviderReport[] }>(
    '/api/research/providers'
  );
  return res.providers;
}

export async function fetchProjectVisualResearch(
  projectId: string
): Promise<ProjectVisualResearchStore> {
  const res = await researchJson<{ research: ProjectVisualResearchStore }>(
    `/api/research/project/${encodeURIComponent(projectId)}`
  );
  return res.research;
}

export async function runSceneVisualResearchOnServer(params: {
  projectId: string;
  sceneId: string;
  project?: ComicProject;
  customQueries?: string[];
  enabledProviders?: VisualResearchProviderId[];
  autoVisionTopK?: number;
}): Promise<SceneResearchResult> {
  const res = await researchJson<{ result: SceneResearchResult }>('/api/research/scene', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return res.result;
}

export async function verifyCandidateVisionOnServer(params: {
  projectId: string;
  sceneId: string;
  assetId: string;
}): Promise<ResearchCandidateBundle> {
  const res = await researchJson<{ candidate: ResearchCandidateBundle }>(
    '/api/research/verify-vision',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }
  );
  return res.candidate;
}

export async function approveVisualCandidateOnServer(params: {
  projectId: string;
  sceneId: string;
  shotId?: string | null;
  assetId: string;
  action: 'approved_timeline' | 'approved_layer' | 'rejected';
  reason?: string | null;
}): Promise<{
  approval: ApprovalHistoryRecord;
  appliedLocalUrl: string | null;
  candidate: ResearchCandidateBundle;
}> {
  return researchJson('/api/research/approve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function startVisualResearchJobOnServer(params: {
  projectId: string;
  project?: ComicProject;
  sceneIds?: string[];
  enabledProviders?: VisualResearchProviderId[];
  autoVisionTopK?: number;
}): Promise<VisualResearchJob> {
  const res = await researchJson<{ job: VisualResearchJob }>('/api/research/jobs/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return res.job;
}

export async function pollVisualResearchJob(jobId: string): Promise<VisualResearchJob> {
  const res = await researchJson<{ job: VisualResearchJob }>(
    `/api/research/jobs/${encodeURIComponent(jobId)}`
  );
  return res.job;
}

export async function cancelVisualResearchJobOnServer(
  jobId: string
): Promise<VisualResearchJob> {
  const res = await researchJson<{ job: VisualResearchJob }>(
    `/api/research/jobs/${encodeURIComponent(jobId)}/cancel`,
    { method: 'POST' }
  );
  return res.job;
}
