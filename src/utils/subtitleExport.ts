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

export interface ParsedSubtitleCue {
  start: number;
  end: number;
  text: string;
}

function parseTimestampToSec(raw: string): number | null {
  const clean = raw.trim().replace(',', '.');
  const match = clean.match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (!match) return null;
  const h = match[1] ? Number(match[1]) : 0;
  const m = Number(match[2]);
  const s = Number(match[3]);
  const msStr = (match[4] || '0').padEnd(3, '0').slice(0, 3);
  const ms = Number(msStr);
  if ([h, m, s, ms].some((n) => !Number.isFinite(n))) return null;
  return h * 3600 + m * 60 + s + ms / 1000;
}

function stripSubtitleTags(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/\{\\[^}]+\}/g, '')
    .trim();
}

/** Mem-parse konten file .srt atau .vtt menjadi daftar cue berurutan. */
export function parseSubtitleFile(content: string): ParsedSubtitleCue[] {
  const normalized = content
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const blocks = normalized.split(/\n{2,}/);
  const cues: ParsedSubtitleCue[] = [];

  for (const rawBlock of blocks) {
    const lines = rawBlock
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;

    const first = lines[0].trim();
    if (
      first.startsWith('WEBVTT') ||
      first.startsWith('NOTE') ||
      first.startsWith('STYLE') ||
      first.startsWith('REGION')
    ) {
      continue;
    }

    const timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx < 0) continue;

    const timingLine = lines[timingIdx];
    const [leftRaw, rightRaw] = timingLine.split('-->');
    if (!leftRaw || !rightRaw) continue;

    const start = parseTimestampToSec(leftRaw.trim().split(/\s+/)[0] || '');
    const end = parseTimestampToSec(rightRaw.trim().split(/\s+/)[0] || '');
    if (start === null || end === null || end <= start) continue;

    const textLines = lines
      .slice(timingIdx + 1)
      .map(stripSubtitleTags)
      .filter(Boolean);
    const text = textLines.join(' ').replace(/\s+/g, ' ').trim();
    if (!text) continue;

    cues.push({
      start: Math.round(start * 1000) / 1000,
      end: Math.round(Math.max(start + 0.1, end) * 1000) / 1000,
      text,
    });
  }

  return cues.sort((a, b) => a.start - b.start);
}

