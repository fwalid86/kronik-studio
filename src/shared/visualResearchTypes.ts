export type SegmentCategory =
  | 'DOCUMENTED_EVENT'
  | 'GENERAL_SITUATION'
  | 'GEOGRAPHIC_LOCATION'
  | 'PERSON_OR_ORG'
  | 'CONCEPTUAL_EXPLANATION';

export type DateConfidence =
  | 'exact'
  | 'year'
  | 'decade'
  | 'approximate'
  | 'unknown';

export type SearchPriority = 'high' | 'medium' | 'low';

export type ImageClassification =
  | 'AUTHENTIC_EVENT_PHOTO'
  | 'CONTEMPORARY_ARCHIVE_PHOTO'
  | 'HISTORICAL_PERSON_PORTRAIT'
  | 'ARCHIVAL_DOCUMENT'
  | 'HISTORICAL_MAP'
  | 'HISTORICAL_ILLUSTRATION'
  | 'MODERN_LOCATION_PHOTO'
  | 'NEWS_PHOTO'
  | 'CONTEXTUAL_STOCK'
  | 'UNVERIFIED_IMAGE';

export type VerificationStatus =
  | 'VERIFIED_PRIMARY'
  | 'VERIFIED_SUPPORTING'
  | 'UNVERIFIED_NEEDS_REVIEW'
  | 'REJECTED';

export type VisualResearchProviderId =
  | 'wikimedia-commons'
  | 'loc'
  | 'europeana'
  | 'news-gdelt'
  | 'openverse'
  | 'archive'
  | 'nasa-images'
  | 'smithsonian'
  | 'artic'
  | 'cleveland'
  | 'vam'
  | 'brave-images'
  | 'bing-images'
  | 'ap-images'
  | 'reuters-images'
  | 'getty-images';

export interface StructuredSearchQuery {
  query: string;
  language: 'en' | 'id' | 'original';
  strategy: string;
}

export interface ResearchEventRecord {
  id: string;
  projectId: string;
  sceneId: string;
  sceneTitle: string;
  yearLocation: string;
  narrationText: string;
  factualClaims: string[];
  eventName: string;
  eventDescription: string;
  historicalPeriod: string | null;
  exactDate: string | null;
  approximateDate: string | null;
  dateConfidence: DateConfidence;
  geographicLocation: string | null;
  historicalPlaceAliases: string[];
  peopleInvolved: string[];
  organizationsInvolved: string[];
  historicalContext: string;
  segmentCategory: SegmentCategory;
  requiredVisualSubject: string[];
  requiredVisualType: ImageClassification[];
  excludedVisualContexts: string[];
  searchPriority: SearchPriority;
  allowSupportingVisuals: boolean;
  searchQueries: StructuredSearchQuery[];
  positiveKeywords: string[];
  negativeKeywords: string[];
  updatedAt: string;
}

export interface ImageAssetRecord {
  id: string;
  projectId: string;
  sceneId: string;
  providerId: VisualResearchProviderId;
  imageUrl: string;
  thumbnailUrl: string;
  sourcePageUrl: string | null;
  sourceName: string;
  sourceDomain: string | null;
  title: string | null;
  caption: string | null;
  description: string | null;
  dateTaken: string | null;
  datePublished: string | null;
  authorOrPhotographer: string | null;
  creditLine: string | null;
  licenseType: string | null;
  licenseUrl: string | null;
  usageRestrictions: string | null;
  copyrightStatus: string | null;
  width: number | null;
  height: number | null;
  mimeType: string | null;
  rawMetadataSummary: string | null;
  createdAt: string;
}

export interface VisionVerificationResult {
  checked: boolean;
  checkedAt: string | null;
  visualDescription: string | null;
  detectedObjects: string[];
  eraConsistency: 'consistent' | 'anachronistic' | 'uncertain';
  eraReasoning: string | null;
  visibleTextOrWatermarks: string[];
  hasWatermark: boolean;
  isIllustrationOrAi: boolean;
  matchesRequiredSubject: boolean | null;
  visualMatchScore: number | null;
  modelUsed: string | null;
  error: string | null;
}

export interface VerificationStageSummary {
  formatOk: boolean;
  dedupOk: boolean;
  contextMatched: boolean;
  temporalStatus: 'match' | 'uncertain' | 'mismatch';
  geographicStatus: 'match' | 'uncertain' | 'mismatch';
  visionChecked: boolean;
  classificationReason: string;
  licenseStatus: 'open' | 'editorial_review' | 'restricted' | 'unknown';
}

export interface ImageVerificationRecord {
  id: string;
  projectId: string;
  sceneId: string;
  eventId: string;
  assetId: string;
  imageClassification: ImageClassification;
  verificationStatus: VerificationStatus;
  eventMatchScore: number;
  temporalAccuracyScore: number;
  geographicAccuracyScore: number;
  sourceCredibilityScore: number;
  visualMatchScore: number | null;
  overallConfidenceScore: number;
  hardRejectionReasons: string[];
  stageResults: VerificationStageSummary;
  evidenceSummary: string[];
  conflictsOrWarnings: string[];
  visionAnalysis: VisionVerificationResult;
  verifiedAt: string;
}

export interface ResearchCandidateBundle {
  asset: ImageAssetRecord;
  verification: ImageVerificationRecord;
}

export interface ApprovalHistoryRecord {
  id: string;
  projectId: string;
  sceneId: string;
  shotId: string | null;
  assetId: string;
  verificationId: string;
  action: 'approved_timeline' | 'approved_layer' | 'rejected';
  appliedLocalUrl: string | null;
  selectedBy: string;
  reason: string | null;
  createdAt: string;
}

export type VisualGapType =
  | 'NO_CANDIDATES'
  | 'ALL_REJECTED'
  | 'ONLY_LOW_CONFIDENCE'
  | 'NO_PRIMARY_PHOTO_FOUND';

export interface VisualGapRecord {
  id: string;
  projectId: string;
  sceneId: string;
  sceneTitle: string;
  eventName: string;
  gapType: VisualGapType;
  reason: string;
  suggestedVisualTypes: ImageClassification[];
  recommendedQueries: string[];
  supportingCandidatesCount: number;
  detectedAt: string;
}

export interface ResearchProviderReport {
  providerId: VisualResearchProviderId;
  label: string;
  category: 'archive' | 'news' | 'web' | 'agency';
  status: 'ok' | 'empty' | 'not_configured' | 'error';
  configured: boolean;
  requiresKey: boolean;
  envVar?: string;
  resultCount: number;
  message?: string;
}

export interface SceneResearchResult {
  projectId: string;
  sceneId: string;
  event: ResearchEventRecord;
  candidates: ResearchCandidateBundle[];
  providerReports: ResearchProviderReport[];
  gap: VisualGapRecord | null;
  approvals: ApprovalHistoryRecord[];
  updatedAt: string;
}

export interface ProjectVisualResearchStore {
  projectId: string;
  eventsByScene: Record<string, ResearchEventRecord>;
  candidatesByScene: Record<string, ResearchCandidateBundle[]>;
  providerReportsByScene: Record<string, ResearchProviderReport[]>;
  gapsByScene: Record<string, VisualGapRecord | null>;
  approvals: ApprovalHistoryRecord[];
  updatedAt: string;
}

export type ResearchJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface VisualResearchJob {
  id: string;
  projectId: string;
  scope: 'project' | 'scene';
  status: ResearchJobStatus;
  stage: string;
  message: string;
  totalScenes: number;
  completedScenes: number;
  currentSceneId: string | null;
  currentSceneTitle: string | null;
  progress: number;
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
}

export const IMAGE_CLASSIFICATION_LABELS: Record<ImageClassification, string> = {
  AUTHENTIC_EVENT_PHOTO: 'Foto Peristiwa Autentik',
  CONTEMPORARY_ARCHIVE_PHOTO: 'Foto Arsip Sezaman',
  HISTORICAL_PERSON_PORTRAIT: 'Potret Tokoh Sejarah',
  ARCHIVAL_DOCUMENT: 'Dokumen Arsip',
  HISTORICAL_MAP: 'Peta Sejarah',
  HISTORICAL_ILLUSTRATION: 'Ilustrasi / Rekonstruksi',
  MODERN_LOCATION_PHOTO: 'Foto Lokasi Modern',
  NEWS_PHOTO: 'Foto Liputan Berita',
  CONTEXTUAL_STOCK: 'Foto Konteks Umum',
  UNVERIFIED_IMAGE: 'Belum Terverifikasi',
};

export const VERIFICATION_STATUS_LABELS: Record<VerificationStatus, string> = {
  VERIFIED_PRIMARY: 'Terverifikasi Primer',
  VERIFIED_SUPPORTING: 'Pendukung Terverifikasi',
  UNVERIFIED_NEEDS_REVIEW: 'Perlu Tinjauan Manual',
  REJECTED: 'Ditolak Verifikasi',
};
