import type { ComicProject } from '../shared/comicTypes';
import { buildProjectTimeline } from './gaplessAudioScheduler';

/** Format detik ke timestamp SRT: HH:MM:SS,mmm */
function formatSrtTime(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

/**
 * Membuat isi file SRT dari seluruh adegan project.
 * Cue manual dipakai bila ada; jika tidak, satu cue per adegan memakai
 * teks subtitle (fallback ke narasi).
 */
export function buildSrt(project: ComicProject): string {
  return buildCueBlocks(project)
    .map(
      (cue, i) =>
        `${i + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.text}\n`
    )
    .join('\n');
}

/** Format detik ke timestamp WebVTT: HH:MM:SS.mmm */
function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(',', '.');
}

/** Membuat isi file WebVTT dengan cue yang sama seperti SRT. */
export function buildVtt(project: ComicProject): string {
  const header = 'WEBVTT\n\n';
  return (
    header +
    buildCueBlocks(project)
      .map((cue, i) => `${i + 1}\n${formatVttTime(cue.start)} --> ${formatVttTime(cue.end)}\n${cue.text}\n`)
      .join('\n')
  );
}

interface RawCue {
  start: number;
  end: number;
  text: string;
}

function buildCueBlocks(project: ComicProject): RawCue[] {
  const { spans } = buildProjectTimeline(project);
  const cues: RawCue[] = [];

  spans.forEach((span, idx) => {
    const scene = project.scenes[idx];
    if (!scene) return;

    const manualCues =
      scene.subtitle?.timelineMode === 'manual' ? scene.subtitle.cues : undefined;
    if (manualCues && manualCues.length > 0) {
      manualCues.forEach((cue) => {
        const text = (cue.text || '').trim();
        if (!text) return;
        cues.push({
          start: span.startSec + Math.max(0, cue.start),
          end: span.startSec + Math.max(cue.start + 0.1, cue.end),
          text,
        });
      });
      return;
    }

    const text =
      (scene.subtitle?.enabled ? scene.subtitle.text : '') ||
      scene.narrationText ||
      '';
    const clean = text.trim();
    if (!clean) return;
    cues.push({ start: span.startSec, end: span.endSec, text: clean });
  });

  return cues;
}

/** Nama file VTT yang aman dari judul project. */
export function vttFileName(title: string): string {
  const base = (title || 'kronik')
    .trim()
    .replace(/[^\w\-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'kronik'}.vtt`;
}

/** Nama file SRT yang aman dari judul project. */
export function srtFileName(title: string): string {
  const base = (title || 'kronik')
    .trim()
    .replace(/[^\w\-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${base || 'kronik'}.srt`;
}
