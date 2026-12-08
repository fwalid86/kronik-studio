import type { ComicProject } from '../shared/comicTypes';

export interface ProjectReviewIssue {
  id: string;
  severity: 'blocking' | 'warning';
  sceneIndex: number | null;
  targetTab: 'scene' | 'narration' | 'subtitle' | 'audio' | 'layers';
  message: string;
}

/**
 * Audit kesiapan render seluruh proyek: mendeteksi audio kosong, narasi kosong,
 * cue subtitle manual kosong, layer visual kosong, durasi 0 detik, dan BGM mute.
 */
export function analyzeProjectReadiness(project: ComicProject): ProjectReviewIssue[] {
  const issues: ProjectReviewIssue[] = [];

  if (project.scenes.length === 0) {
    issues.push({
      id: 'no-scenes',
      severity: 'blocking',
      sceneIndex: null,
      targetTab: 'scene',
      message: 'Proyek belum memiliki adegan.',
    });
  }

  const hasAnyAudio =
    project.audioSettings.narrationMode === 'master-vo'
      ? Boolean(project.audioSettings.masterVoSrc)
      : project.scenes.some((sc) => Boolean(sc.audio?.src)) ||
        Boolean(project.audioSettings.bgmSrc);

  if (!hasAnyAudio) {
    issues.push({
      id: 'no-project-audio',
      severity: 'blocking',
      sceneIndex: project.scenes.length > 0 ? 0 : null,
      targetTab: 'audio',
      message:
        'Belum ada audio. Hasil render wajib memiliki suara (buat TTS, unggah VO, atau BGM).',
    });
  }

  project.scenes.forEach((sc, idx) => {
    if (!sc.narrationText?.trim()) {
      issues.push({
        id: `scene-${idx}-narration`,
        severity: 'blocking',
        sceneIndex: idx,
        targetTab: 'narration',
        message: `Adegan ${idx + 1}: narasi kosong.`,
      });
    }
    if (!sc.audio?.src) {
      issues.push({
        id: `scene-${idx}-audio`,
        severity: 'blocking',
        sceneIndex: idx,
        targetTab: 'audio',
        message: `Adegan ${idx + 1}: audio/TTS belum dibuat.`,
      });
    }
    if (sc.subtitle?.enabled && sc.subtitle.text?.trim()) {
      if (
        sc.subtitle.timelineMode === 'manual' &&
        (!sc.subtitle.cues || sc.subtitle.cues.length === 0)
      ) {
        issues.push({
          id: `scene-${idx}-sub-cues`,
          severity: 'warning',
          sceneIndex: idx,
          targetTab: 'subtitle',
          message: `Adegan ${idx + 1}: mode subtitle manual tetapi cue kosong.`,
        });
      }
    }
    if (!sc.layers.some((layer) => layer.visible && layer.imageSrc)) {
      issues.push({
        id: `scene-${idx}-layers`,
        severity: 'warning',
        sceneIndex: idx,
        targetTab: 'layers',
        message: `Adegan ${idx + 1}: belum ada gambar/layer yang terlihat.`,
      });
    }
    if (sc.durationSec <= 0) {
      issues.push({
        id: `scene-${idx}-duration`,
        severity: 'blocking',
        sceneIndex: idx,
        targetTab: 'scene',
        message: `Adegan ${idx + 1}: durasi 0 detik.`,
      });
    }
  });

  if (project.audioSettings.bgmSrc && (project.audioSettings.bgmVolume ?? 1) <= 0) {
    issues.push({
      id: 'bgm-muted',
      severity: 'warning',
      sceneIndex: null,
      targetTab: 'audio',
      message: 'Volume BGM diset 0 (tidak akan terdengar).',
    });
  }

  return issues;
}

export function hasBlockingReadinessIssues(issues: ProjectReviewIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'blocking');
}
