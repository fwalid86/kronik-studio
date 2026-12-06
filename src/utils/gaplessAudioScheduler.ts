import type { ComicProject } from '../shared/comicTypes';
import { getEffectiveSceneDuration } from '../shared/motionEngine';

export interface SceneTimelineSpan {
  sceneIndex: number;
  sceneId: string;
  startSec: number;
  durationSec: number;
  endSec: number;
}

export function buildProjectTimeline(project: ComicProject): {
  spans: SceneTimelineSpan[];
  totalDurationSec: number;
} {
  const autoFit = project.audioSettings?.autoFitSceneDuration ?? true;
  const spans: SceneTimelineSpan[] = [];
  let cursor = 0;

  project.scenes.forEach((scene, idx) => {
    const dur = getEffectiveSceneDuration(scene, autoFit);
    spans.push({
      sceneIndex: idx,
      sceneId: scene.id,
      startSec: cursor,
      durationSec: dur,
      endSec: cursor + dur,
    });
    cursor += dur;
  });

  let total = cursor;
  if (project.audioSettings?.narrationMode === 'master-vo') {
    if (project.audioSettings.masterVoDurationSec > total) {
      total = project.audioSettings.masterVoDurationSec + 0.5;
    }
  } else {
    for (const s of spans) {
      const sc = project.scenes[s.sceneIndex];
      if (sc?.audio?.src && sc.audio.durationSec > 0) {
        const audioEnd = s.startSec + sc.audio.durationSec + 0.35;
        if (audioEnd > total) total = audioEnd;
      }
    }
  }

  return { spans, totalDurationSec: Math.max(2, total) };
}

export class GaplessAudioScheduler {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private activeNodes: AudioBufferSourceNode[] = [];
  /** Penanda urutan seek: panggilan lama tidak boleh menimpa seek terbaru. */
  private startToken = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private async loadBuffer(url: string): Promise<AudioBuffer | null> {
    if (!url) return null;
    const cached = this.bufferCache.get(url);
    if (cached) return cached;

    try {
      const ctx = this.ensureContext();
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      this.bufferCache.set(url, decoded);
      return decoded;
    } catch {
      return null;
    }
  }

  async preloadProjectAudio(project: ComicProject): Promise<void> {
    const urls = new Set<string>();
    if (project.audioSettings?.bgmSrc) urls.add(project.audioSettings.bgmSrc);
    if (project.audioSettings?.masterVoSrc) urls.add(project.audioSettings.masterVoSrc);
    for (const sc of project.scenes) {
      if (sc.audio?.src) urls.add(sc.audio.src);
    }
    await Promise.all(Array.from(urls).map((u) => this.loadBuffer(u)));
  }

  invalidateUrl(url: string) {
    this.bufferCache.delete(url);
  }

  stopAll() {
    // Naikkan token supaya pemutaran async yang masih berjalan dibatalkan.
    this.startToken += 1;
    for (const node of this.activeNodes) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // ignore stopped nodes
      }
    }
    this.activeNodes = [];
  }

  async startFromTimelinePosition(
    project: ComicProject,
    fromGlobalSec: number,
    playbackRate = 1
  ): Promise<void> {
    this.stopAll();
    const token = this.startToken;
    const isStale = () => token !== this.startToken;
    const rate = Math.max(0.25, Math.min(4, playbackRate || 1));
    const ctx = this.ensureContext();
    await this.preloadProjectAudio(project);
    if (isStale()) return;

    const { spans, totalDurationSec } = buildProjectTimeline(project);
    const baseTime = ctx.currentTime + 0.04;

    // 1. Continuous Narration (Master VO OR Gapless Per-Scene Audio)
    if (project.audioSettings?.narrationMode === 'master-vo') {
      const voUrl = project.audioSettings.masterVoSrc;
      if (voUrl) {
        const buf = await this.loadBuffer(voUrl);
        if (isStale()) return;
        // Offset selalu dalam detik buffer audio, bukan detik timeline.
        const offset = Math.max(0, fromGlobalSec);
        if (buf && offset < buf.duration) {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.playbackRate.value = rate;
          const gain = ctx.createGain();
          gain.gain.value = project.audioSettings.masterVoVolume ?? 1;
          src.connect(gain);
          gain.connect(ctx.destination);
          src.start(baseTime, offset);
          this.activeNodes.push(src);
        }
      }
    } else {
      for (const span of spans) {
        const scene = project.scenes[span.sceneIndex];
        const voUrl = scene?.audio?.src;
        if (!voUrl) continue;
        const buf = await this.loadBuffer(voUrl);
        if (isStale()) return;
        if (!buf) continue;

        const clipEndSec = span.startSec + buf.duration;
        if (clipEndSec <= fromGlobalSec) continue;

        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = rate;
        const gain = ctx.createGain();
        gain.gain.value = scene.audio.volume ?? 1;
        src.connect(gain);
        gain.connect(ctx.destination);

        if (fromGlobalSec <= span.startSec) {
          const delay = (span.startSec - fromGlobalSec) / rate;
          src.start(baseTime + delay, 0);
        } else {
          // Posisi di dalam file audio; playbackRate hanya mengubah kecepatan,
          // bukan titik mulai, jadi offset tidak boleh dikalikan rate.
          const offset = fromGlobalSec - span.startSec;
          if (offset >= buf.duration) continue;
          src.start(baseTime, offset);
        }
        // Notice: no forced stop() at scene boundary -> narration never cuts off mid-sentence
        this.activeNodes.push(src);
      }
    }

    // 2. Background Music (looped, faded smoothly)
    const bgmUrl = project.audioSettings?.bgmSrc;
    if (bgmUrl) {
      const bgmBuf = await this.loadBuffer(bgmUrl);
      if (isStale()) return;
      if (bgmBuf && fromGlobalSec < totalDurationSec) {
        const src = ctx.createBufferSource();
        src.buffer = bgmBuf;
        src.loop = project.audioSettings?.bgmLoop ?? true;
        src.playbackRate.value = rate;
        const gain = ctx.createGain();
        const targetVol = project.audioSettings?.bgmVolume ?? 0.22;
        const fadeIn = Math.max(0.05, project.audioSettings?.bgmFadeInSec ?? 1.5);
        const remainingTimeline = Math.max(0.1, totalDurationSec - fromGlobalSec);
        const remainingWall = remainingTimeline / rate;
        const fadeOut = Math.min(
          remainingTimeline * 0.4,
          project.audioSettings?.bgmFadeOutSec ?? 2
        );

        if (fromGlobalSec < fadeIn) {
          gain.gain.setValueAtTime(0.001, baseTime);
          gain.gain.linearRampToValueAtTime(
            targetVol,
            baseTime + (fadeIn - fromGlobalSec) / rate
          );
        } else {
          gain.gain.setValueAtTime(targetVol, baseTime);
        }

        if (fadeOut > 0.1) {
          gain.gain.setValueAtTime(
            targetVol,
            baseTime + Math.max(0, remainingTimeline - fadeOut) / rate
          );
          gain.gain.linearRampToValueAtTime(0.0001, baseTime + remainingWall);
        }

        src.connect(gain);
        gain.connect(ctx.destination);
        const bgmOffset = src.loop
          ? fromGlobalSec % Math.max(0.1, bgmBuf.duration)
          : Math.min(Math.max(0, bgmBuf.duration - 0.05), fromGlobalSec);
        src.start(
          baseTime,
          Math.max(0, bgmOffset),
          Math.max(0.05, remainingTimeline * rate)
        );
        this.activeNodes.push(src);
      }
    }
  }
}

export const gaplessAudio = new GaplessAudioScheduler();
