import crypto from 'node:crypto';
import type {
  ImageClassification,
  ResearchCandidateBundle,
  ResearchEventRecord,
  VisualGapRecord,
  VisualGapType,
} from '../../src/shared/visualResearchTypes.ts';

export function detectSceneVisualGap(params: {
  event: ResearchEventRecord;
  candidates: ResearchCandidateBundle[];
}): VisualGapRecord | null {
  const { event, candidates } = params;
  const primary = candidates.filter(
    (c) => c.verification.verificationStatus === 'VERIFIED_PRIMARY'
  );
  const supporting = candidates.filter(
    (c) => c.verification.verificationStatus === 'VERIFIED_SUPPORTING'
  );
  const needsReview = candidates.filter(
    (c) => c.verification.verificationStatus === 'UNVERIFIED_NEEDS_REVIEW'
  );
  const rejected = candidates.filter(
    (c) => c.verification.verificationStatus === 'REJECTED'
  );

  if (primary.length > 0) {
    return null;
  }

  let gapType: VisualGapType;
  let reason: string;

  if (candidates.length === 0) {
    gapType = 'NO_CANDIDATES';
    reason =
      'Tidak ditemukan kandidat gambar dari seluruh sumber arsip dan berita untuk kueri adegan ini.';
  } else if (supporting.length === 0 && needsReview.length === 0 && rejected.length > 0) {
    gapType = 'ALL_REJECTED';
    reason = `Seluruh ${rejected.length} kandidat yang ditemukan ditolak oleh pemeriksaan integritas/temporal/geografis (${rejected[0]?.verification.hardRejectionReasons[0] || 'tidak memenuhi syarat'}).`;
  } else if (supporting.length > 0) {
    gapType = 'NO_PRIMARY_PHOTO_FOUND';
    reason = `Belum ditemukan foto peristiwa primer yang terverifikasi penuh, namun tersedia ${supporting.length} visual pendukung terverifikasi (peta sejarah, dokumen arsip, atau foto sezaman).`;
  } else {
    gapType = 'ONLY_LOW_CONFIDENCE';
    reason = `Hanya ditemukan ${needsReview.length} kandidat dengan tingkat keyakinan rendah yang memerlukan tinjauan manual atau perbaikan kueri.`;
  }

  const suggestedVisualTypes: ImageClassification[] = Array.from(
    new Set([
      ...event.requiredVisualType,
      ...(event.allowSupportingVisuals
        ? (['HISTORICAL_MAP', 'ARCHIVAL_DOCUMENT', 'CONTEMPORARY_ARCHIVE_PHOTO'] as ImageClassification[])
        : []),
    ])
  ).slice(0, 4);

  const recommendedQueries = Array.from(
    new Set([
      ...event.searchQueries.map((q) => q.query),
      ...(event.historicalPlaceAliases || []).map((a) =>
        [a, event.historicalPeriod || '', 'archive'].filter(Boolean).join(' ')
      ),
    ])
  ).slice(0, 4);

  return {
    id: `gap-${crypto
      .createHash('sha1')
      .update(`${event.projectId}:${event.sceneId}`)
      .digest('hex')
      .slice(0, 12)}`,
    projectId: event.projectId,
    sceneId: event.sceneId,
    sceneTitle: event.sceneTitle,
    eventName: event.eventName,
    gapType,
    reason,
    suggestedVisualTypes,
    recommendedQueries,
    supportingCandidatesCount: supporting.length,
    detectedAt: new Date().toISOString(),
  };
}
