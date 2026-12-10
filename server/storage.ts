import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type {
  ComicProject,
  ObjectTransitionConfig,
  SceneTextOverlay,
  SubtitleConfig,
  TitleConfig,
} from '../src/shared/comicTypes.ts';
import { createLeningradSeedProject } from '../src/shared/defaultProject.ts';
import { ensureShotPlaceholders, normalizeAtmosphere } from '../src/shared/storyBlueprint.ts';
import { normalizeAtmosphereIntensity } from '../src/shared/atmosphere.ts';
import { resolveObjectTransition } from '../src/shared/sceneTransitions.ts';
import { normalizeOptionalObjectShadow } from '../src/shared/objectShadow.ts';
import { normalizeObjectBorderStyle } from '../src/shared/objectBorder.ts';
import { normalizeOptionalFrameEffect } from '../src/shared/frameEffects.ts';
import { PRESENTATION_SHAPE_PRESETS } from '../src/shared/presentationShapes.ts';

const VALID_SHAPE_KINDS = new Set(PRESENTATION_SHAPE_PRESETS.map((p) => p.kind));

export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.resolve(ROOT_DIR, 'data');
export const MEDIA_DIR = path.resolve(DATA_DIR, 'media');
export const RENDERS_DIR = path.resolve(DATA_DIR, 'renders');
export const ASSET_DIR = path.resolve(DATA_DIR, 'asset-library');
export const PROJECTS_FILE = path.resolve(DATA_DIR, 'projects.json');
export const TEMPLATES_FILE = path.resolve(DATA_DIR, 'templates.json');
export const ASSET_META_FILE = path.resolve(DATA_DIR, 'asset-meta.json');
export const BUILTIN_IMAGES_DIR = path.resolve(ROOT_DIR, 'src', 'assets', 'images');

export function ensureDataDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.mkdirSync(RENDERS_DIR, { recursive: true });
  fs.mkdirSync(ASSET_DIR, { recursive: true });
}

export function sanitizeId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned || cleaned.length > 80) {
    throw new Error('ID tidak valid.');
  }
  return cleaned;
}

export function sanitizeFilename(raw: string): string {
  const base = path.basename(String(raw || 'file'));
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!cleaned) {
    throw new Error('Nama berkas tidak valid.');
  }
  return cleaned;
}

export function getProjectMediaDir(projectId: string): string {
  const safeId = sanitizeId(projectId);
  const dir = path.resolve(MEDIA_DIR, safeId);
  if (!dir.startsWith(MEDIA_DIR + path.sep)) {
    throw new Error('Akses direktori media ditolak.');
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function resolveLocalAssetPath(urlPath: string | null | undefined): string | null {
  if (!urlPath || typeof urlPath !== 'string') return null;

  if (urlPath.startsWith('/src/assets/images/')) {
    const rel = urlPath.slice('/src/assets/images/'.length);
    const resolved = path.resolve(BUILTIN_IMAGES_DIR, rel);
    if (
      resolved.startsWith(BUILTIN_IMAGES_DIR + path.sep) &&
      fs.existsSync(resolved)
    ) {
      return resolved;
    }
    return null;
  }

  if (urlPath.startsWith('/api/media/')) {
    const rest = urlPath.slice('/api/media/'.length);
    const parts = rest.split('/').filter(Boolean);
    if (parts.length !== 2) return null;
    const safeProject = sanitizeId(parts[0]);
    const safeFile = sanitizeFilename(parts[1]);
    const resolved = path.resolve(MEDIA_DIR, safeProject, safeFile);
    if (resolved.startsWith(MEDIA_DIR + path.sep) && fs.existsSync(resolved)) {
      return resolved;
    }
    return null;
  }

  return null;
}

function asNum(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeSubtitle(raw: any, sceneIndex: number): SubtitleConfig {
  const base: SubtitleConfig = {
    enabled: true,
    text: '',
    titleTag: `ADEGAN ${String(sceneIndex + 1).padStart(2, '0')}`,
    showTitleTag: false,
    xPct: 50,
    yPct: 83,
    widthPct: 0,
    heightPct: 0,
    fontSize: 22,
    titleFontSize: 18,
    fontFamily: 'sans',
    textAlign: 'left',
    textColor: '#F7F4EE',
    bgColor: '#141210',
    bgOpacity: 0.78,
    borderColor: '#F7F4EE',
    borderWidth: 1,
    borderOpacity: 0.16,
    borderRadius: 6,
  };
  const s = raw && typeof raw === 'object' ? raw : {};
  const legacyPos = String(s.position || '').toLowerCase();
  const posY =
    legacyPos === 'top' ? 14 : legacyPos === 'center' ? 50 : legacyPos === 'bottom' ? 83 : base.yPct;
  const posX = legacyPos ? 50 : base.xPct;
  return {
    ...base,
    ...s,
    enabled: typeof s.enabled === 'boolean' ? s.enabled : base.enabled,
    text: typeof s.text === 'string' ? s.text : base.text,
    titleTag: typeof s.titleTag === 'string' ? s.titleTag : base.titleTag,
    showTitleTag: typeof s.showTitleTag === 'boolean' ? s.showTitleTag : base.showTitleTag,
    xPct: asNum(s.xPct, posX),
    yPct: asNum(s.yPct, posY),
    widthPct: asNum(s.widthPct, base.widthPct),
    heightPct: asNum(s.heightPct, 0),
    fontSize: asNum(s.fontSize, base.fontSize),
    titleFontSize: asNum(s.titleFontSize, 18),
    titleFontFamily:
      s.titleFontFamily === 'serif' || s.titleFontFamily === 'mono' || s.titleFontFamily === 'sans'
        ? s.titleFontFamily
        : base.titleFontFamily,
    fontFamily:
      s.fontFamily === 'serif' || s.fontFamily === 'mono' || s.fontFamily === 'sans'
        ? s.fontFamily
        : base.fontFamily,
    textAlign:
      s.textAlign === 'center' || s.textAlign === 'right' || s.textAlign === 'left'
        ? s.textAlign
        : base.textAlign,
    textColor:
      typeof s.textColor === 'string'
        ? s.textColor
        : typeof s.color === 'string'
          ? s.color
          : base.textColor,
    bgColor:
      typeof s.bgColor === 'string'
        ? s.bgColor
        : typeof s.backgroundColor === 'string'
          ? s.backgroundColor
          : base.bgColor,
    bgOpacity: asNum(s.bgOpacity ?? s.backgroundOpacity, base.bgOpacity),
    bgStyle: s.bgStyle === 'line' ? 'line' : 'box',
    borderColor: typeof s.borderColor === 'string' ? s.borderColor : base.borderColor,
    borderWidth: asNum(s.borderWidth, 1),
    borderStyle: normalizeObjectBorderStyle(s.borderStyle, 'solid'),
    borderEnabled: typeof s.borderEnabled === 'boolean' ? s.borderEnabled : undefined,
    borderOpacity: asNum(s.borderOpacity, 0.16),
    borderRadius: asNum(s.borderRadius, 6),
    padding: s.padding == null ? base.padding : clamp(asNum(s.padding, 12), 0, 160),
    wordByWord: typeof s.wordByWord === 'boolean' ? s.wordByWord : false,
    maxWordsPerLine: asNum(s.maxWordsPerLine, 0),
    activeWordColor: typeof s.activeWordColor === 'string' ? s.activeWordColor : '#FACC15',
  };
}

function normalizeTitleCard(raw: any, fallbackTitle: string, sceneIndex: number): TitleConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      enabled: false,
      kicker: `ADEGAN ${String(sceneIndex + 1).padStart(2, '0')}`,
      text: fallbackTitle,
      xPct: 50,
      yPct: 19,
      widthPct: 86,
      fontSize: 38,
      fontFamily: 'serif',
      textAlign: 'left',
      textColor: '#F7F4EE',
      accentColor: '#E9A23B',
      bgColor: '#141210',
      bgOpacity: 0,
      borderColor: '#E9A23B',
      borderWidth: 0,
      borderOpacity: 0.35,
      borderRadius: 12,
      keyframes: [],
    };
  }
  const base: TitleConfig = {
    enabled: Boolean(raw.enabled),
    kicker:
      typeof raw.kicker === 'string'
        ? raw.kicker
        : typeof raw.subtitle === 'string'
          ? raw.subtitle
          : `ADEGAN ${String(sceneIndex + 1).padStart(2, '0')}`,
    text: typeof raw.text === 'string' ? raw.text : fallbackTitle,
    visibleFromSec: typeof raw.visibleFromSec === 'number' ? raw.visibleFromSec : 0,
    visibleToSec: typeof raw.visibleToSec === 'number' ? raw.visibleToSec : null,
    xPct: 50,
    yPct: 19,
    widthPct: 86,
    fontSize: 38,
    fontFamily: 'serif',
    textAlign: 'left',
    textColor: '#F7F4EE',
    accentColor: '#E9A23B',
    bgColor: '#141210',
    bgOpacity: 0,
    borderColor: '#E9A23B',
    borderWidth: 0,
    borderOpacity: 0.35,
    borderRadius: 12,
  };
  const legacyPos = String(raw.position || '').toLowerCase();
  const posY =
    legacyPos === 'top' ? 14 : legacyPos === 'center' ? 50 : legacyPos === 'bottom' ? 78 : base.yPct;
  const posX = legacyPos ? 50 : base.xPct;
  return {
    ...base,
    ...raw,
    enabled: Boolean(raw.enabled),
    kicker:
      typeof raw.kicker === 'string'
        ? raw.kicker
        : typeof raw.subtitle === 'string'
          ? raw.subtitle
          : base.kicker,
    text: typeof raw.text === 'string' ? raw.text : base.text,
    visibleFromSec: typeof raw.visibleFromSec === 'number' ? raw.visibleFromSec : base.visibleFromSec,
    visibleToSec: typeof raw.visibleToSec === 'number' ? raw.visibleToSec : base.visibleToSec,
    ...(raw.transitionIn && typeof raw.transitionIn === 'object'
      ? { transitionIn: resolveObjectTransition(raw.transitionIn as ObjectTransitionConfig) }
      : {}),
    ...(raw.transitionOut && typeof raw.transitionOut === 'object'
      ? { transitionOut: resolveObjectTransition(raw.transitionOut as ObjectTransitionConfig) }
      : {}),
    xPct: asNum(raw.xPct, posX),
    yPct: asNum(raw.yPct, posY),
    widthPct: asNum(raw.widthPct, base.widthPct),
    fontSize: asNum(raw.fontSize, base.fontSize),
    kickerFontSize: raw.kickerFontSize == null ? base.kickerFontSize : asNum(raw.kickerFontSize, base.kickerFontSize ?? 12),
    kickerFontFamily:
      raw.kickerFontFamily === 'serif' || raw.kickerFontFamily === 'sans' || raw.kickerFontFamily === 'mono'
        ? raw.kickerFontFamily
        : base.kickerFontFamily,
    fontFamily:
      raw.fontFamily === 'serif' || raw.fontFamily === 'sans' || raw.fontFamily === 'mono'
        ? raw.fontFamily
        : base.fontFamily,
    textAlign:
      raw.textAlign === 'center' || raw.textAlign === 'right' || raw.textAlign === 'left'
        ? raw.textAlign
        : base.textAlign,
    textColor: typeof raw.textColor === 'string' ? raw.textColor : base.textColor,
    accentColor: typeof raw.accentColor === 'string' ? raw.accentColor : base.accentColor,
    bgColor: typeof raw.bgColor === 'string' ? raw.bgColor : base.bgColor,
    bgOpacity: asNum(raw.bgOpacity, 0),
    borderColor: typeof raw.borderColor === 'string' ? raw.borderColor : base.borderColor,
    borderWidth: asNum(raw.borderWidth, 0),
    borderStyle: normalizeObjectBorderStyle(raw.borderStyle, 'solid'),
    borderEnabled: typeof raw.borderEnabled === 'boolean' ? raw.borderEnabled : undefined,
    borderOpacity: asNum(raw.borderOpacity, 0.35),
    borderRadius: asNum(raw.borderRadius, 12),
    ...(raw.padding == null ? {} : { padding: clamp(asNum(raw.padding, 16), 0, 160) }),
    ...(typeof raw.minHeightPct === 'number' && Number.isFinite(raw.minHeightPct)
      ? { minHeightPct: clamp(raw.minHeightPct, 0, 100) }
      : {}),
    ...(typeof raw.cueIndex === 'number' && Number.isFinite(raw.cueIndex)
      ? { cueIndex: Math.max(0, Math.floor(raw.cueIndex)) }
      : {}),
    ...(typeof raw.endCueIndex === 'number' && Number.isFinite(raw.endCueIndex)
      ? { endCueIndex: Math.max(0, Math.floor(raw.endCueIndex)) }
      : {}),
    ...(typeof raw.anchorPhrase === 'string' ? { anchorPhrase: raw.anchorPhrase } : {}),
    ...(normalizeOptionalObjectShadow(raw.shadow)
      ? { shadow: normalizeOptionalObjectShadow(raw.shadow) }
      : {}),
    ...(normalizeOptionalFrameEffect(raw.frameEffect)
      ? { frameEffect: normalizeOptionalFrameEffect(raw.frameEffect) }
      : {}),
    keyframes: Array.isArray(raw.keyframes) && raw.keyframes.length > 0
      ? raw.keyframes.map((k: any, i: number) => ({
          id: typeof k?.id === 'string' && k.id.trim() ? k.id : `kf-${i}`,
          time: asNum(k?.time, 0),
          x: asNum(k?.x, asNum(raw.xPct, 50)),
          y: asNum(k?.y, asNum(raw.yPct, 19)),
          scale: asNum(k?.scale, 1),
          rotation: asNum(k?.rotation, 0),
          opacity: asNum(k?.opacity, 1),
          easing:
            k?.easing === 'linear' || k?.easing === 'easeIn' || k?.easing === 'easeOut' ||
            k?.easing === 'easeInOut' || k?.easing === 'bezier'
              ? k.easing
              : 'easeInOut',
          bezierCp: Array.isArray(k?.bezierCp) ? k.bezierCp : [0.42, 0, 0.58, 1],
        }))
      : [
          {
            id: 'kf-0',
            time: 0,
            x: asNum(raw.xPct, 50),
            y: asNum(raw.yPct, 19),
            scale: 1,
            rotation: 0,
            opacity: 1,
            easing: 'easeInOut',
            bezierCp: [0.42, 0, 0.58, 1],
          },
        ],
  };
}

function normalizeProject(p: ComicProject): ComicProject {
  const normalized: ComicProject = {
    ...p,
    globalSubtitleEnabled: p.globalSubtitleEnabled ?? false,
    scenes: (p.scenes || []).map((sc: any, sceneIndex: number) => {
      const titleCard = normalizeTitleCard(sc.titleCard, sc.title || `Adegan ${sceneIndex + 1}`, sceneIndex);
      let textOverlays = (Array.isArray(sc.textOverlays) ? sc.textOverlays : []).map((t: any, i: number) => ({
        id:
          typeof t?.id === 'string' && t.id.trim()
            ? t.id
            : `text-${sceneIndex + 1}-${i + 1}`,
        ...normalizeTitleCard(t, sc.title || `Adegan ${sceneIndex + 1}`, sceneIndex),
      }));
      // Migrasi: jadikan titleCard sebagai object text agar bisa dikelola seperti objek lain.
      titleCard.enabled = false;
      if (sc.subtitle && typeof sc.subtitle === 'object') sc.subtitle.showTitleTag = false;
      const hasTitleObj = textOverlays.some((t: any) => t.id === '__title_card__' || t.__kind === 'title');
      if (!hasTitleObj) {
        textOverlays = [
          { id: '__title_card__', ...titleCard, __kind: 'title' } as any,
          ...textOverlays,
        ];
      }
      // Migrasi: jadikan tag judul subtitle sebagai object text.
      const subtitleRaw = sc.subtitle && typeof sc.subtitle === 'object' ? sc.subtitle : {};
      const hasTagObj = textOverlays.some((t: any) => t.id === '__title_tag__' || t.__kind === 'tag');
      if (!hasTagObj) {
        const tagText = typeof subtitleRaw.titleTag === 'string' ? subtitleRaw.titleTag : '';
        const tagEnabled = Boolean(subtitleRaw.showTitleTag && tagText.trim());
        const tagOverlay = {
          id: '__title_tag__',
          ...normalizeTitleCard({
            enabled: tagEnabled,
            text: tagText || 'TAG',
            kicker: '',
            xPct: typeof subtitleRaw.xPct === 'number' ? subtitleRaw.xPct : 50,
            yPct: Math.max(5, (typeof subtitleRaw.yPct === 'number' ? subtitleRaw.yPct : 82) - 10),
            widthPct: 40,
            fontSize: 28,
            fontFamily: subtitleRaw.fontFamily ?? 'sans',
            textAlign: 'center',
            textColor: '#F8FAFC',
            accentColor: '#F8FAFC',
            bgColor: '#000000',
            bgOpacity: 0.35,
            borderEnabled: false,
            borderWidth: 0,
            borderOpacity: 0,
            borderRadius: 8,
          } as any, sc.title || `Adegan ${sceneIndex + 1}`, sceneIndex),
          __kind: 'tag',
        } as any;
        textOverlays = [textOverlays[0], tagOverlay, ...textOverlays.slice(1)];
      }
      const migratedAtmosphere = normalizeAtmosphere(
        sc.atmosphere && sc.atmosphere !== 'none'
          ? sc.atmosphere
          : ((sc.layers || []).map((l: any) => l?.particleEffect).find((e: any) => e && e !== 'none') ?? 'none'),
        'none'
      );
      const migratedMotionPreset =
        sc.cameraMotionPreset && sc.cameraMotionPreset !== 'none'
          ? sc.cameraMotionPreset
          : ((sc.layers || []).map((l: any) => l?.motionPreset).find((e: any) => e && e !== 'none') ?? 'none');
      const migratedMotionIntensity =
        typeof sc.cameraMotionIntensity === 'number'
          ? sc.cameraMotionIntensity
          : ((sc.layers || []).map((l: any) => l?.motionIntensity).find((v: any) => typeof v === 'number') ?? 1);
      return {
      ...sc,
      atmosphere: migratedAtmosphere,
      atmosphereIntensity: normalizeAtmosphereIntensity(sc.atmosphereIntensity, 1),
      cameraMotionPreset: migratedMotionPreset,
      cameraMotionIntensity: migratedMotionIntensity,
      titleCard,
      textOverlays,
      audioObjects: (Array.isArray(sc.audioObjects) ? sc.audioObjects : []).map((a: any, i: number) => ({
        id: typeof a?.id === 'string' && a.id.trim() ? a.id : `audio-${sceneIndex + 1}-${i + 1}`,
        name: typeof a?.name === 'string' && a.name.trim() ? a.name : `Audio ${i + 1}`,
        src: typeof a?.src === 'string' ? a.src : '',
        kind: ['narration', 'sfx', 'music', 'ambience'].includes(a?.kind) ? a.kind : 'sfx',
        volume: typeof a?.volume === 'number' ? a.volume : 1,
        startSec: typeof a?.startSec === 'number' ? a.startSec : 0,
        durationSec: typeof a?.durationSec === 'number' ? a.durationSec : null,
        fadeInSec: typeof a?.fadeInSec === 'number' ? a.fadeInSec : 0,
        fadeOutSec: typeof a?.fadeOutSec === 'number' ? a.fadeOutSec : 0,
        loop: Boolean(a?.loop),
        muted: Boolean(a?.muted),
      })),
      markers: (Array.isArray(sc.markers) ? sc.markers : [])
        .filter((m: any) => m && typeof m.timeSec === 'number' && Number.isFinite(m.timeSec))
        .map((m: any, i: number) => {
          const kind = m.kind === 'subtitle' ? 'subtitle' : 'shot';
          return {
            id: typeof m.id === 'string' && m.id.trim() ? m.id : `marker-${sceneIndex + 1}-${i + 1}`,
            timeSec: Math.max(0, m.timeSec),
            label: typeof m.label === 'string' ? m.label.slice(0, 80) : kind === 'subtitle' ? `Patokan Sub ${i + 1}` : `Patokan ${i + 1}`,
            color:
              typeof m.color === 'string' && /^#[0-9a-f]{6}$/i.test(m.color)
                ? m.color
                : kind === 'subtitle'
                  ? '#38BDF8'
                  : '#F59E0B',
            kind,
          };
        })
        .sort((a: any, b: any) => a.timeSec - b.timeSec),
      ...(Array.isArray(sc.shots)
        ? {
            shots: sc.shots
              .filter((s: any) => s && typeof s === 'object')
              .map((s: any, i: number) => {
                const startSec = Math.max(0, asNum(s.startSec, 0));
                return {
                  id: typeof s.id === 'string' && s.id.trim() ? s.id : `shot-${sceneIndex + 1}-${i + 1}`,
                  label: typeof s.label === 'string' && s.label.trim() ? s.label.slice(0, 40) : String(i + 1),
                  startSec,
                  endSec: Math.max(startSec, asNum(s.endSec, startSec)),
                  narration: typeof s.narration === 'string' ? s.narration : '',
                  visualDescription: typeof s.visualDescription === 'string' ? s.visualDescription : '',
                  visualType: typeof s.visualType === 'string' ? s.visualType : undefined,
                  cameraMovement: typeof s.cameraMovement === 'string' ? s.cameraMovement : undefined,
                  transitionOut: typeof s.transitionOut === 'string' ? s.transitionOut : undefined,
                  placeholderLayerId:
                    typeof s.placeholderLayerId === 'string' && s.placeholderLayerId.trim()
                      ? s.placeholderLayerId
                      : undefined,
                  ...(typeof s.startCueIndex === 'number' && Number.isFinite(s.startCueIndex)
                    ? { startCueIndex: Math.max(0, Math.floor(s.startCueIndex)) }
                    : {}),
                  ...(typeof s.endCueIndex === 'number' && Number.isFinite(s.endCueIndex)
                    ? { endCueIndex: Math.max(0, Math.floor(s.endCueIndex)) }
                    : {}),
                };
              }),
          }
        : {}),
      subtitle: normalizeSubtitle(sc.subtitle, sceneIndex),
      colorGrading: sc.colorGrading ?? {
        brightness: 1,
        contrast: 1,
        saturation: 1,
        temperature: 0,
        tint: 0,
      },
      camera: sc.camera ?? { panX: 0, panY: 0, zoom: 1, tilt: 0 },
      ...(Array.isArray(sc.cameraKeyframes)
        ? {
            cameraKeyframes: sc.cameraKeyframes
              .filter((k: any) => k && typeof k.time === 'number' && Number.isFinite(k.time))
              .map((k: any, i: number) => ({
                id: typeof k.id === 'string' && k.id.trim() ? k.id : `cam-kf-${sceneIndex + 1}-${i + 1}`,
                time: Math.max(0, k.time),
                panX: clamp(asNum(k.panX, 0), -100, 100),
                panY: clamp(asNum(k.panY, 0), -100, 100),
                zoom: clamp(asNum(k.zoom, 1), 0.5, 2.5),
                tilt: clamp(asNum(k.tilt, 0), -45, 45),
                easing: ['linear', 'easeInOut', 'easeOut', 'easeIn', 'bezier'].includes(k.easing)
                  ? k.easing
                  : 'easeInOut',
                ...(Array.isArray(k.bezierCp) && k.bezierCp.length === 4
                  ? { bezierCp: k.bezierCp.map((v: any) => asNum(v, 0.5)) }
                  : {}),
              }))
              .sort((a: any, b: any) => a.time - b.time),
          }
        : {}),
      ...(Array.isArray(sc.shapes)
        ? {
            shapes: sc.shapes.map((sh: any) => ({
              ...sh,
              shape: VALID_SHAPE_KINDS.has(sh?.shape) ? sh.shape : 'rectangle',
              ...(sh?.customProps && typeof sh.customProps === 'object'
                ? { customProps: sh.customProps }
                : {}),
              strokeStyle: normalizeObjectBorderStyle(sh?.strokeStyle, 'solid'),
              padding: sh?.padding == null ? 0 : clamp(asNum(sh.padding, 0), 0, 160),
              visibleFromSec: typeof sh?.visibleFromSec === 'number' ? sh.visibleFromSec : 0,
              visibleToSec: typeof sh?.visibleToSec === 'number' ? sh.visibleToSec : null,
              ...(sh?.transitionIn && typeof sh.transitionIn === 'object'
                ? { transitionIn: resolveObjectTransition(sh.transitionIn as ObjectTransitionConfig) }
                : {}),
              ...(sh?.transitionOut && typeof sh.transitionOut === 'object'
                ? { transitionOut: resolveObjectTransition(sh.transitionOut as ObjectTransitionConfig) }
                : {}),
              ...(normalizeOptionalObjectShadow(sh?.shadow)
                ? { shadow: normalizeOptionalObjectShadow(sh.shadow) }
                : {}),
              ...(normalizeOptionalFrameEffect(sh?.frameEffect)
                ? { frameEffect: normalizeOptionalFrameEffect(sh.frameEffect) }
                : {}),
            })),
          }
        : {}),
      layers: (sc.layers || []).map((l: any) => {
        const role =
          l.layerRole ?? (l.fitMode === 'cover' ? 'background' : 'object');
        return {
          ...l,
          layerRole: role,
          mediaType: l.mediaType ?? (/(mp4|webm|mov|m4v|ogv)(\?|#|$)/i.test(l.imageSrc || '') ? 'video' : 'image'),
          visibleFromSec: typeof l.visibleFromSec === 'number' ? l.visibleFromSec : 0,
          visibleToSec: typeof l.visibleToSec === 'number' ? l.visibleToSec : null,
          ...(typeof l.borderEnabled === 'boolean' ? { borderEnabled: l.borderEnabled } : {}),
          ...(typeof l.borderColor === 'string' ? { borderColor: l.borderColor } : {}),
          ...(l.borderWidth == null ? {} : { borderWidth: clamp(asNum(l.borderWidth, 0), 0, 48) }),
          ...(l.borderStyle == null
            ? {}
            : { borderStyle: normalizeObjectBorderStyle(l.borderStyle, 'solid') }),
          ...(l.borderOpacity == null ? {} : { borderOpacity: clamp(asNum(l.borderOpacity, 1), 0, 1) }),
          ...(l.borderRadius == null ? {} : { borderRadius: clamp(asNum(l.borderRadius, 0), 0, 240) }),
          ...(l.padding == null ? {} : { padding: clamp(asNum(l.padding, 0), 0, 160) }),
          ...(typeof l.paddingBgColor === 'string' ? { paddingBgColor: l.paddingBgColor } : {}),
          ...(l.paddingBgOpacity == null
            ? {}
            : { paddingBgOpacity: clamp(asNum(l.paddingBgOpacity, 0), 0, 1) }),
          ...(l.transitionIn && typeof l.transitionIn === 'object'
            ? { transitionIn: resolveObjectTransition(l.transitionIn as ObjectTransitionConfig) }
            : {}),
          ...(l.transitionOut && typeof l.transitionOut === 'object'
            ? { transitionOut: resolveObjectTransition(l.transitionOut as ObjectTransitionConfig) }
            : {}),
          ...(normalizeOptionalObjectShadow(l.shadow)
            ? { shadow: normalizeOptionalObjectShadow(l.shadow) }
            : {}),
          ...(normalizeOptionalFrameEffect(l.frameEffect)
            ? { frameEffect: normalizeOptionalFrameEffect(l.frameEffect) }
            : {}),
          keyframes: (l.keyframes || []).map((k: any) => ({
            ...k,
            bezierCp: k.bezierCp ?? [0.42, 0, 0.58, 1],
          })),
        };
      }),
    };}),
  };
  // Proyek hasil impor naskah lama tetap mendapat satu objek gambar placeholder per shot.
  return ensureShotPlaceholders(normalized);
}

export function loadAllProjects(): ComicProject[] {
  ensureDataDirs();
  if (!fs.existsSync(PROJECTS_FILE)) {
    const seed = [createLeningradSeedProject()];
    fs.writeFileSync(PROJECTS_FILE, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
  try {
    const raw = fs.readFileSync(PROJECTS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as ComicProject[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seed = [createLeningradSeedProject()];
      fs.writeFileSync(PROJECTS_FILE, JSON.stringify(seed, null, 2), 'utf8');
      return seed;
    }
    return parsed.map(normalizeProject);
  } catch {
    const seed = [createLeningradSeedProject()];
    fs.writeFileSync(PROJECTS_FILE, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
}

export function saveAllProjects(projects: ComicProject[]) {
  ensureDataDirs();
  fs.writeFileSync(PROJECTS_FILE, JSON.stringify(projects, null, 2), 'utf8');
}

export function getProjectById(id: string): ComicProject | null {
  const safeId = sanitizeId(id);
  const all = loadAllProjects();
  return all.find((p) => p.id === safeId) ?? null;
}

export function upsertProject(project: ComicProject): ComicProject {
  const safeId = sanitizeId(project.id);
  const all = loadAllProjects();
  const updated: ComicProject = {
    ...project,
    id: safeId,
    updatedAt: new Date().toISOString(),
  };
  const idx = all.findIndex((p) => p.id === safeId);
  if (idx >= 0) {
    all[idx] = updated;
  } else {
    all.unshift(updated);
  }
  saveAllProjects(all);
  return updated;
}

export function deleteProjectById(id: string): boolean {
  const safeId = sanitizeId(id);
  const all = loadAllProjects();
  if (all.length <= 1) {
    throw new Error('Minimal harus ada satu proyek aktif.');
  }
  const filtered = all.filter((p) => p.id !== safeId);
  if (filtered.length === all.length) return false;
  saveAllProjects(filtered);
  return true;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  createdAt: string;
  aspectRatio: ComicProject['aspectRatio'];
  sceneCount: number;
  project: ComicProject;
}

function readTemplates(): ProjectTemplate[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(TEMPLATES_FILE, 'utf8')) as ProjectTemplate[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeTemplates(templates: ProjectTemplate[]) {
  ensureDataDirs();
  fs.writeFileSync(TEMPLATES_FILE, JSON.stringify(templates, null, 2), 'utf8');
}

export function listTemplates(): Omit<ProjectTemplate, 'project'>[] {
  return readTemplates()
    .map(({ project: _project, ...meta }) => meta)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getTemplate(id: string): ProjectTemplate | null {
  const safe = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return readTemplates().find((t) => t.id === safe) ?? null;
}

/** Simpan project aktif sebagai template pribadi (tanpa id project). */
export function saveTemplate(name: string, project: ComicProject): Omit<ProjectTemplate, 'project'> {
  const cleanName = String(name || '').trim().slice(0, 80);
  if (!cleanName) throw new Error('Nama template wajib diisi.');
  const templates = readTemplates();
  const template: ProjectTemplate = {
    id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    createdAt: new Date().toISOString(),
    aspectRatio: project.aspectRatio,
    sceneCount: (project.scenes || []).length,
    project: { ...project, id: `template-${Date.now()}` },
  };
  templates.unshift(template);
  writeTemplates(templates);
  const { project: _project, ...meta } = template;
  return meta;
}

export function deleteTemplate(id: string): boolean {
  const templates = readTemplates();
  const filtered = templates.filter((t) => t.id !== id);
  if (filtered.length === templates.length) return false;
  writeTemplates(filtered);
  return true;
}

export interface AssetMeta {
  folder: string;
  tags: string[];
  favorite: boolean;
  lastUsedAt?: string;
}

const DEFAULT_ASSET_META: AssetMeta = { folder: '', tags: [], favorite: false };

export function loadAssetMeta(): Record<string, AssetMeta> {
  try {
    const parsed = JSON.parse(fs.readFileSync(ASSET_META_FILE, 'utf8')) as Record<string, AssetMeta>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, AssetMeta> = {};
    for (const [file, meta] of Object.entries(parsed)) {
      out[file] = {
        folder: typeof meta?.folder === 'string' ? meta.folder.slice(0, 60) : '',
        tags: Array.isArray(meta?.tags)
          ? meta.tags.filter((t) => typeof t === 'string').slice(0, 12)
          : [],
        favorite: Boolean(meta?.favorite),
        lastUsedAt: typeof meta?.lastUsedAt === 'string' ? meta.lastUsedAt : undefined,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function updateAssetMeta(filename: string, patch: Partial<AssetMeta>): AssetMeta {
  const safe = sanitizeFilename(filename);
  const all = loadAssetMeta();
  const next: AssetMeta = { ...DEFAULT_ASSET_META, ...(all[safe] ?? {}), ...patch };
  next.folder = String(next.folder || '').trim().slice(0, 60);
  next.tags = Array.from(
    new Set((next.tags || []).map((t) => String(t).trim().slice(0, 24)).filter(Boolean))
  ).slice(0, 12);
  all[safe] = next;
  ensureDataDirs();
  fs.writeFileSync(ASSET_META_FILE, JSON.stringify(all, null, 2), 'utf8');
  return next;
}

export function removeAssetMeta(filename: string) {
  const safe = sanitizeFilename(filename);
  const all = loadAssetMeta();
  if (!(safe in all)) return;
  delete all[safe];
  ensureDataDirs();
  fs.writeFileSync(ASSET_META_FILE, JSON.stringify(all, null, 2), 'utf8');
}

export function probeAudioDurationSec(filePath: string): Promise<number> {
  return new Promise((resolve) => {
    const proc = spawn(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { shell: false }
    );
    let out = '';
    proc.stdout.on('data', (chunk) => {
      out += String(chunk);
    });
    proc.on('close', () => {
      const val = parseFloat(out.trim());
      resolve(Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : 0);
    });
    proc.on('error', () => resolve(0));
  });
}
