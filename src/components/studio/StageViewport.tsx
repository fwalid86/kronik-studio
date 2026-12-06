import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Image as ImageIcon, Move } from 'lucide-react';
import type { AspectRatioMode, ComicScene } from '../../shared/comicTypes';
import { resolveLayerMediaType } from '../../shared/layerMedia';
import { evaluateLayerAtTime } from '../../shared/motionEngine';
import {
  computeTransitionFrame,
  resolveSceneTransition,
  type TransitionFrameStyle,
} from '../../shared/sceneTransitions';
import {
  layoutSubtitle,
  getSubtitleDisplayDurationSec,
  SUBTITLE_TITLE_TAG_COLOR,
  type SubtitleLayout,
} from '../../shared/subtitleLayout';
import { layoutTitleCard, type TitleLayout } from '../../shared/titleLayout';
import { coverLayerOverscan, resolveFrameCamera } from '../../shared/cameraFrame';
import { measureTextBrowser } from '../../utils/canvasTextMeasure';
import { AtmosphereCanvas } from '../AtmosphereCanvas';

interface StageViewportProps {
  scene: ComicScene;
  previousScene: ComicScene | null;
  previousSceneLocalTimeSec: number;
  aspectRatio: AspectRatioMode;
  localTimeSec: number;
  isPlaying: boolean;
  playbackRate: number;
  globalTimeRef?: React.RefObject<number>;
  sceneStartSec?: number;
  sceneDurationSec?: number;
  selectedLayerId: string | null;
  activeTab: 'layers' | 'scene' | 'narration' | 'subtitle' | 'audio';
  onSelectLayer: (layerId: string) => void;
  onDragLayerPosition: (layerId: string, xPct: number, yPct: number) => void;
  onDragSubtitlePosition: (xPct: number, yPct: number) => void;
  onDragTitlePosition: (xPct: number, yPct: number) => void;
}

export function StageViewport({
  scene,
  previousScene,
  previousSceneLocalTimeSec,
  aspectRatio,
  localTimeSec: localTimeSecProp,
  isPlaying,
  playbackRate,
  globalTimeRef,
  sceneStartSec = 0,
  sceneDurationSec,
  selectedLayerId,
  activeTab,
  onSelectLayer,
  onDragLayerPosition,
  onDragSubtitlePosition,
  onDragTitlePosition,
}: StageViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const frameWrapRef = useRef<HTMLDivElement | null>(null);
  const layerRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const lastUiSyncRef = useRef<number>(0);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  // Ukuran bingkai dihitung dari ruang yang tersedia agar kanvas selalu pas
  // (responsif, tanpa perlu menggulir).
  const [frameBox, setFrameBox] = useState({ width: 0, height: 0 });
  // Rasio aspek media asli per layer, agar border seleksi bisa mengikuti ukuran objek.
  const [mediaAspectById, setMediaAspectById] = useState<Record<string, number>>({});
  const [dragTarget, setDragTarget] = useState<
    | { type: 'layer'; layerId: string; startX: number; startY: number; origX: number; origY: number }
    | { type: 'subtitle'; startX: number; startY: number; origX: number; origY: number }
    | { type: 'title'; startX: number; startY: number; origX: number; origY: number }
    | null
  >(null);

  const isPortrait = aspectRatio === '9:16';

  // Smooth playback time: update the stage every animation frame without
  // forcing the whole application to re-render.
  const [displayLocalTime, setDisplayLocalTime] = useState(localTimeSecProp);
  const displayTimeRef = useRef(localTimeSecProp);
  // Waktu dari props hanya diperbarui setiap ~100 ms (throttle UI). Simpan di ref
  // agar loop animasi tidak di-restart tiap kali props berubah (penyebab patah-patah).
  const localTimePropRef = useRef(localTimeSecProp);
  localTimePropRef.current = localTimeSecProp;
  // Sync only when paused/scrubbing. During playback, do NOT reset from the
  // throttled prop, otherwise the animation snaps every ~100 ms.
  useEffect(() => {
    if (isPlaying) return;
    const global = globalTimeRef?.current ?? localTimeSecProp + sceneStartSec;
    const dur = sceneDurationSec ?? Math.max(0.1, localTimeSecProp || 1);
    const local = Math.max(0, Math.min(dur, global - sceneStartSec));
    displayTimeRef.current = local;
    setDisplayLocalTime(local);
  }, [isPlaying, localTimeSecProp, globalTimeRef, sceneStartSec, sceneDurationSec]);
  useLayoutEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    let transitionWasAnimating = false;
    let lastUiSync = 0;
    const updateLayers = (local: number) => {
      for (const layer of scene.layers) {
        if (!layer.visible) continue;
        const el = layerRefs.current.get(layer.id);
        if (!el) continue;
        const tr = evaluateLayerAtTime(
          layer,
          scene,
          local,
          sceneDurationSec ?? scene.durationSec
        );
        // Perluasan layer cover dibawa masuk ke transform scale, bukan ke lebar/
        // tinggi, supaya gambar tidak di-re-layout dan di-repaint tiap frame.
        const overscan =
          layer.fitMode === 'cover' ? coverLayerOverscan(tr.xPct, tr.yPct, tr.scale) : 1;
        // Posisi juga ikut ke transform (bukan left/top) agar tiap frame hanya
        // compositing: tanpa layout/paint ulang, gerakan tidak terasa patah.
        // Persen translate mengacu ke ukuran elemen, jadi dikonversi dari skala
        // panggung (100% untuk cover, 78% untuk contain).
        const posK = layer.fitMode === 'cover' ? 1 : 100 / 78;
        el.style.left = '0';
        el.style.top = '0';
        el.style.opacity = `${tr.opacity}`;
        el.style.transform = `translate3d(${(tr.xPct * posK - 50).toFixed(3)}%, ${(
          tr.yPct * posK -
          50
        ).toFixed(3)}%, 0) rotate(${tr.rotationDeg}deg) scale(${(tr.scale * overscan).toFixed(
          5
        )})`;
      }
    };
    const tick = (now: number) => {
      const global = globalTimeRef?.current ?? localTimePropRef.current + sceneStartSec;
      const dur = sceneDurationSec ?? Math.max(0.1, localTimePropRef.current || 1);
      const local = Math.max(0, Math.min(dur, global - sceneStartSec));
      displayTimeRef.current = local;
      updateLayers(local);

      // Transisi harus ikut beranimasi tiap frame. State waktu normalnya hanya
      // diperbarui saat pause, jadi selama jendela transisi kita dorong state
      // agar React menghitung ulang frame transisi dengan mulus.
      const trans = resolveSceneTransition(scene.transition);
      const inTransitionWindow =
        Boolean(previousScene) && trans.mode !== 'none' && local < trans.durationSec;
      if (inTransitionWindow) {
        transitionWasAnimating = true;
        setDisplayLocalTime(local);
        lastUiSync = now;
      } else if (transitionWasAnimating) {
        transitionWasAnimating = false;
        setDisplayLocalTime(local);
        lastUiSync = now;
      } else if (now - lastUiSync >= 100) {
        // Subtitle/cue dirender oleh React dan mengikuti waktu lokal, jadi
        // state waktu tetap disinkronkan berkala saat play (tanpa memengaruhi
        // animasi layer yang sudah digerakkan langsung oleh rAF).
        lastUiSync = now;
        setDisplayLocalTime(local);
      }

      raf = requestAnimationFrame(tick);
    };
    // Apply first frame synchronously to avoid an initial jump.
    const initialGlobal = globalTimeRef?.current ?? localTimePropRef.current + sceneStartSec;
    const initialDur = sceneDurationSec ?? Math.max(0.1, localTimePropRef.current || 1);
    const initialLocal = Math.max(0, Math.min(initialDur, initialGlobal - sceneStartSec));
    displayTimeRef.current = initialLocal;
    updateLayers(initialLocal);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, globalTimeRef, sceneStartSec, sceneDurationSec, scene, previousScene]);
  const localTimeSec = displayLocalTime;

  // Video layer mengikuti kecepatan putar editor.
  useEffect(() => {
    const rate = Math.max(0.25, Math.min(4, playbackRate || 1));
    frameWrapRef.current?.querySelectorAll('video').forEach((video) => {
      video.playbackRate = rate;
    });
  }, [playbackRate, scene]);

  useLayoutEffect(() => {
    const el = frameWrapRef.current;
    if (!el) return;
    const ratio = isPortrait ? 9 / 16 : 16 / 9;
    // Hanya di layar besar kolom editor punya tinggi tetap; di mobile bingkai
    // memakai ukuran CSS bawaan agar tidak mengecil mengikuti dirinya sendiri.
    const desktopQuery = window.matchMedia('(min-width: 1024px)');
    const update = () => {
      if (!desktopQuery.matches) {
        setFrameBox({ width: 0, height: 0 });
        return;
      }
      const cs = window.getComputedStyle(el);
      const availWidth =
        el.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0');
      const availHeight =
        el.clientHeight - parseFloat(cs.paddingTop || '0') - parseFloat(cs.paddingBottom || '0');
      if (availWidth < 80 || availHeight < 80) {
        setFrameBox({ width: 0, height: 0 });
        return;
      }
      const width = Math.floor(Math.min(availWidth, availHeight * ratio));
      setFrameBox({ width, height: Math.floor(width / ratio) });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    desktopQuery.addEventListener('change', update);
    return () => {
      observer.disconnect();
      desktopQuery.removeEventListener('change', update);
    };
  }, [isPortrait]);

  // Measure the stage in CSS pixels so the subtitle can use the same
  // proportional layout as the video renderer.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setStageSize({ width: rect.width, height: rect.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const transition = resolveSceneTransition(scene.transition);
  const transitionActive = Boolean(
    previousScene &&
      transition.mode !== 'none' &&
      transition.durationSec > 0 &&
      localTimeSec < transition.durationSec &&
      // Saat editor diam di awal adegan, tampilkan adegan aktif (bukan adegan
      // sebelumnya) agar pengeditan tidak membingungkan. Transisi tetap tampil
      // saat diputar atau saat playhead digeser ke dalam jendela transisi.
      (isPlaying || localTimeSec > 0.001)
  );
  const transitionProgress = transitionActive
    ? Math.max(0, Math.min(1, localTimeSec / transition.durationSec))
    : 1;
  const transitionFrame = computeTransitionFrame(transition.mode, transitionProgress);

  const colorGradingFilter = (sc: ComicScene) => {
    const cg = sc.colorGrading ?? {
      brightness: 1,
      contrast: 1,
      saturation: 1,
      temperature: 0,
      tint: 0,
    };
    return `brightness(${cg.brightness}) contrast(${cg.contrast}) saturate(${cg.saturation}) hue-rotate(${(
      -cg.temperature * 12 + cg.tint * 8
    ).toFixed(1)}deg)`;
  };

  const cameraTransform = (sc: ComicScene) => {
    // Zoom ikut dinaikkan bila perlu supaya geseran kamera tidak membuka
    // celah latar di tepi kanvas.
    const frameWidth = stageSize.width > 0 ? stageSize.width : isPortrait ? 9 : 16;
    const frameHeight = stageSize.height > 0 ? stageSize.height : isPortrait ? 16 : 9;
    const cam = resolveFrameCamera(sc.camera, frameWidth, frameHeight);
    return `translate(${cam.panX}%, ${cam.panY}%) scale(${cam.zoom}) rotate(${cam.tilt}deg)`;
  };

  const frameStyle = (frame: TransitionFrameStyle, sc: ComicScene): CSSProperties => ({
    opacity: frame.opacity,
    filter: colorGradingFilter(sc),
    transform: `translate3d(${frame.translateX * 100}%, ${frame.translateY * 100}%, 0) scale(${frame.scale}) ${cameraTransform(sc)}`,
  });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    if (dragTarget) {
      const dxPct = ((e.clientX - dragTarget.startX) / rect.width) * 100;
      const dyPct = ((e.clientY - dragTarget.startY) / rect.height) * 100;
      if (dragTarget.type === 'layer') {
        onDragLayerPosition(
          dragTarget.layerId,
          Math.round((dragTarget.origX + dxPct) * 10) / 10,
          Math.round((dragTarget.origY + dyPct) * 10) / 10
        );
      } else if (dragTarget.type === 'title') {
        onDragTitlePosition(
          Math.max(5, Math.min(95, Math.round((dragTarget.origX + dxPct) * 10) / 10)),
          Math.max(5, Math.min(95, Math.round((dragTarget.origY + dyPct) * 10) / 10))
        );
      } else {
        onDragSubtitlePosition(
          Math.max(5, Math.min(95, Math.round((dragTarget.origX + dxPct) * 10) / 10)),
          Math.max(5, Math.min(95, Math.round((dragTarget.origY + dyPct) * 10) / 10))
        );
      }
      return;
    }

  };

  const handlePointerUp = () => {
    setDragTarget(null);
  };

  const handlePointerLeave = () => {
    setDragTarget(null);
  };

  const renderSubtitle = (sc: ComicScene, interactive: boolean, layout: SubtitleLayout) => {
    const sub = sc.subtitle;
    return (
      <div
        onPointerDown={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          setDragTarget({
            type: 'subtitle',
            startX: e.clientX,
            startY: e.clientY,
            origX: sub.xPct,
            origY: sub.yPct,
          });
        }}
        style={{
          left: `${layout.boxX}px`,
          top: `${layout.boxY}px`,
          width: `${layout.boxWidth}px`,
          height: `${layout.boxHeight}px`,
          borderRadius: `${layout.radiusPx}px`,
        }}
        className={`group absolute flex flex-col justify-center ${
          interactive
            ? 'pointer-events-auto cursor-grab active:cursor-grabbing'
            : 'pointer-events-none'
        } ${
          interactive && activeTab === 'subtitle'
            ? 'ring-1 ring-indigo-400'
            : interactive
              ? 'hover:ring-1 hover:ring-slate-300/60'
              : ''
        }`}
      >
        {sub.bgOpacity > 0.01 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundColor: sub.bgColor,
              opacity: sub.bgOpacity,
              borderRadius: `${layout.radiusPx}px`,
              border: layout.borderPx > 0 ? `${layout.borderPx}px solid ${layout.borderColorCss}` : 'none',
            }}
          />
        )}

        <div
          className="relative z-10"
          style={{
            padding: `${layout.padY}px ${layout.padX}px`,
            textAlign: layout.textAlign,
            color: sub.textColor,
            fontFamily: layout.fontFamilyCss,
          }}
        >
          {layout.hasTag && (
            <p
              style={{
                margin: 0,
                marginBottom: `${layout.tagGapPx}px`,
                fontFamily: layout.tagFontFamilyCss,
                fontSize: `${layout.tagFontPx}px`,
                lineHeight: `${layout.tagLineHeightPx}px`,
                letterSpacing: `${layout.tagLetterSpacingPx}px`,
                fontWeight: 600,
                textTransform: 'uppercase',
                color: SUBTITLE_TITLE_TAG_COLOR,
              }}
            >
              {layout.tagText}
            </p>
          )}
          {layout.lines.map((line, index) => (
            <p
              key={`${index}-${line}`}
              style={{
                margin: 0,
                fontSize: `${layout.fontPx}px`,
                lineHeight: `${layout.lineHeightPx}px`,
                whiteSpace: 'nowrap',
              }}
            >
              {line}
            </p>
          ))}
        </div>

        {interactive && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-2.5 -right-2.5 hidden h-5 w-5 items-center justify-center rounded bg-indigo-500 text-slate-950 group-hover:flex"
          >
            <Move className="h-3 w-3" />
          </span>
        )}
      </div>
    );
  };

  // Judul adegan: kotak sendiri, dapat digeser sendiri, tidak ikut rotasi layer.
  const renderTitle = (sc: ComicScene, interactive: boolean, layout: TitleLayout) => {
    const title = sc.titleCard;
    if (!title) return null;
    const alignClass =
      layout.textAlign === 'center'
        ? 'items-center text-center'
        : layout.textAlign === 'right'
          ? 'items-end text-right'
          : 'items-start text-left';
    return (
      <div
        onPointerDown={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          setDragTarget({
            type: 'title',
            startX: e.clientX,
            startY: e.clientY,
            origX: title.xPct,
            origY: title.yPct,
          });
        }}
        style={{
          left: `${layout.boxX}px`,
          top: `${layout.boxY}px`,
          width: `${layout.boxWidth}px`,
          padding: layout.hasFrame ? `${layout.padY}px ${layout.padX}px` : undefined,
          boxSizing: 'border-box',
          backgroundColor:
            (title.bgOpacity ?? 0) > 0.01 ? layout.bgColorCss : undefined,
          border:
            layout.borderPx > 0
              ? `${layout.borderPx}px solid ${layout.borderColorCss}`
              : undefined,
          borderRadius: layout.hasFrame ? `${layout.radiusPx}px` : undefined,
        }}
        className={`group absolute flex flex-col ${alignClass} ${
          interactive
            ? 'pointer-events-auto cursor-grab active:cursor-grabbing'
            : 'pointer-events-none'
        } ${interactive ? 'hover:ring-1 hover:ring-indigo-300/50' : ''}`}
      >
        {layout.hasKicker && (
          <div
            className="flex flex-col"
            style={{
              alignItems:
                layout.textAlign === 'center'
                  ? 'center'
                  : layout.textAlign === 'right'
                    ? 'flex-end'
                    : 'flex-start',
              marginBottom: `${layout.accentGapPx}px`,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: `${layout.accentWidth}px`,
                height: `${layout.accentHeight}px`,
                backgroundColor: title.accentColor,
              }}
            />
            <p
              style={{
                margin: 0,
                marginTop: `${layout.accentGapPx * 0.5}px`,
                fontFamily: layout.kickerFontFamilyCss,
                fontSize: `${layout.kickerFontPx}px`,
                lineHeight: `${layout.kickerLineHeightPx}px`,
                letterSpacing: `${layout.kickerLetterSpacingPx}px`,
                fontWeight: 600,
                textTransform: 'uppercase',
                color: title.accentColor,
                textShadow: '0 1px 6px rgba(8, 7, 6, 0.75)',
              }}
            >
              {layout.kickerText}
            </p>
          </div>
        )}
        {layout.lines.map((line, index) => (
          <p
            key={`${index}-${line}`}
            style={{
              margin: 0,
              fontFamily: layout.fontFamilyCss,
              fontSize: `${layout.fontPx}px`,
              lineHeight: `${layout.lineHeightPx}px`,
              fontWeight: 600,
              color: title.textColor,
              textShadow: '0 2px 14px rgba(8, 7, 6, 0.78)',
              whiteSpace: 'nowrap',
            }}
          >
            {line}
          </p>
        ))}
        {interactive && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-2.5 -right-2.5 hidden h-5 w-5 items-center justify-center rounded bg-indigo-500 text-slate-950 group-hover:flex"
          >
            <Move className="h-3 w-3" />
          </span>
        )}
      </div>
    );
  };

  // Teks ditempatkan di luar transformasi kamera/layer supaya rotasi objek
  // tidak pernah ikut memiringkan judul maupun subtitle.
  const renderTextOverlays = (
    sc: ComicScene,
    tSec: number,
    interactive: boolean,
    opacity: number
  ) => {
    const subtitleLayout = layoutSubtitle(
      sc.subtitle,
      stageSize,
      measureTextBrowser,
      tSec,
      getSubtitleDisplayDurationSec(sc.durationSec, sc.audio?.durationSec),
      sc.narrationText,
      sc.audio?.wordTimings
    );
    const titleLayout = layoutTitleCard(sc.titleCard, stageSize, measureTextBrowser);
    if (!subtitleLayout && !titleLayout) return null;
    return (
      <div
        className="pointer-events-none absolute inset-0"
        style={{ opacity: Math.max(0, Math.min(1, opacity)) }}
      >
        {titleLayout && renderTitle(sc, interactive, titleLayout)}
        {subtitleLayout && renderSubtitle(sc, interactive, subtitleLayout)}
      </div>
    );
  };

  // Renders one scene's stage content (layers, particles, vignette).
  const renderSceneContent = (sc: ComicScene, tSec: number, interactive: boolean) => {
    return (
      <>
        {/* Empty scene state */}
        {sc.layers.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-slate-400">
            <ImageIcon className="mb-3 h-9 w-9 text-slate-600" />
            <p className="font-serif text-xl text-slate-200">{sc.title}</p>
            <p className="mt-2 max-w-xs text-xs leading-relaxed text-slate-400">
              Tambahkan gambar atau objek PNG berlapis di panel Layer, atau buat ilustrasi komik AI
              sesuai narasi.
            </p>
          </div>
        )}

        {/* Multi-layer keyframe stack */}
        {sc.layers.map((layer) => {
          if (!layer.visible) return null;
          const tr = evaluateLayerAtTime(
            layer,
            sc,
            tSec,
            sc.id === scene.id ? (sceneDurationSec ?? sc.durationSec) : undefined
          );
          // Perluasan layer cover ikut ke transform scale (lihat updateLayers),
          // jadi ukuran elemen tetap dan animasi keyframe tetap mulus.
          const layerOverscan =
            layer.fitMode === 'cover' ? coverLayerOverscan(tr.xPct, tr.yPct, tr.scale) : 1;
          const layerSizePct = (layer.fitMode === 'cover' ? 100 : 78).toFixed(2);
          // Sama dengan updateLayers: posisi lewat transform, bukan left/top.
          const layerPosK = layer.fitMode === 'cover' ? 1 : 100 / 78;
          const layerTx = (tr.xPct * layerPosK - 50).toFixed(3);
          const layerTy = (tr.yPct * layerPosK - 50).toFixed(3);
          const isSelected =
            interactive && layer.id === selectedLayerId && activeTab !== 'subtitle';
          const boxAspect = aspectRatio === '9:16' ? 9 / 16 : 16 / 9;
          const mediaAspect = mediaAspectById[layer.id];
          let containW = 100;
          let containH = 100;
          if (layer.fitMode === 'contain' && mediaAspect) {
            if (mediaAspect >= boxAspect) {
              containW = 100;
              containH = (100 / mediaAspect) * boxAspect;
            } else {
              containH = 100;
              containW = mediaAspect * (100 / boxAspect);
            }
          }

          return (
            <div
              key={layer.id}
              ref={(el) => {
                if (el) layerRefs.current.set(layer.id, el);
                else layerRefs.current.delete(layer.id);
              }}
              onPointerDown={(e) => {
                if (!interactive || activeTab === 'subtitle') return;
                e.stopPropagation();
                onSelectLayer(layer.id);
                setDragTarget({
                  type: 'layer',
                  layerId: layer.id,
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: tr.xPct,
                  origY: tr.yPct,
                });
              }}
              style={
                isPlaying
                  ? {
                      left: 0,
                      top: 0,
                      width: `${layerSizePct}%`,
                      height: `${layerSizePct}%`,
                      mixBlendMode: layer.blendMode,
                    }
                  : {
                      left: 0,
                      top: 0,
                      width: `${layerSizePct}%`,
                      height: `${layerSizePct}%`,
                      opacity: tr.opacity,
                      mixBlendMode: layer.blendMode,
                      transform: `translate3d(${layerTx}%, ${layerTy}%, 0) rotate(${tr.rotationDeg}deg) scale(${(
                        tr.scale * layerOverscan
                      ).toFixed(5)})`,
                    }
              }
              className={`absolute cursor-move will-change-transform overflow-hidden ${
                isSelected && (layer.fitMode === 'cover' || !mediaAspect)
                  ? 'ring-1 ring-inset ring-indigo-400/75'
                  : ''
              }`}
            >
              {resolveLayerMediaType(layer) === 'video' ? (
                <video
                  src={layer.imageSrc}
                  muted
                  autoPlay
                  loop
                  playsInline
                  preload="auto"
                  draggable={false}
                  onLoadedMetadata={(e) => {
                    e.currentTarget.playbackRate = Math.max(
                      0.25,
                      Math.min(4, playbackRate || 1)
                    );
                    const v = e.currentTarget;
                    if (v.videoWidth && v.videoHeight) {
                      setMediaAspectById((prev) => ({
                        ...prev,
                        [layer.id]: v.videoWidth / v.videoHeight,
                      }));
                    }
                  }}
                  className={`pointer-events-none block ${
                    layer.fitMode === 'cover' ? 'object-cover' : 'object-contain'
                  }`}
                  style={
                    layer.fitMode === 'cover'
                      ? { width: 'calc(100% + 2px)', height: 'calc(100% + 2px)', margin: '-1px' }
                      : { width: '100%', height: '100%' }
                  }
                />
              ) : (
                <img
                  src={layer.imageSrc}
                  alt={layer.name}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className={`pointer-events-none block ${
                    layer.fitMode === 'cover' ? 'object-cover' : 'object-contain'
                  }`}
                  style={
                    layer.fitMode === 'cover'
                      ? { width: 'calc(100% + 2px)', height: 'calc(100% + 2px)', margin: '-1px' }
                      : { width: '100%', height: '100%' }
                  }
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth && img.naturalHeight) {
                      setMediaAspectById((prev) => ({
                        ...prev,
                        [layer.id]: img.naturalWidth / img.naturalHeight,
                      }));
                    }
                  }}
                />
              )}
              {layer.particleEffect && layer.particleEffect !== 'none' && (
                <AtmosphereCanvas
                  atmosphere={layer.particleEffect}
                  isPaused={!isPlaying || !interactive}
                />
              )}
              {isSelected && layer.fitMode === 'contain' && mediaAspect && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute ring-1 ring-inset ring-indigo-400/75"
                  style={{
                    left: `${(100 - containW) / 2}%`,
                    top: `${(100 - containH) / 2}%`,
                    width: `${containW}%`,
                    height: `${containH}%`,
                  }}
                />
              )}
            </div>
          );
        })}

        {/* Atmospheric particles */}
        <AtmosphereCanvas atmosphere={sc.atmosphere} isPaused={!isPlaying || !interactive} />

        {/* Radial vignette */}
        {sc.vignetteIntensity > 0.01 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(circle, rgba(12,10,9,0) 42%, rgba(12,10,9,${(
                sc.vignetteIntensity * 0.72
              ).toFixed(2)}) 100%)`,
            }}
          />
        )}

      </>
    );
  };

  return (
    <div
      ref={frameWrapRef}
      className="flex min-h-0 w-full items-center justify-center bg-[#020617] p-4 sm:p-6 lg:h-full"
    >
      <div
        ref={containerRef}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        style={frameBox.width > 0 ? { width: frameBox.width, height: frameBox.height } : undefined}
        className={`relative overflow-hidden border border-slate-700 bg-[#0F172A] shadow-2xl select-none ${
          frameBox.width > 0
            ? ''
            :             isPortrait
              ? 'aspect-[9/16] h-[520px] max-h-[68vh] w-auto'
              : 'aspect-[16/9] w-full'
        }`}
      >
        {/* Outgoing scene during the transition into this scene */}
        {transitionActive && previousScene && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 will-change-transform"
            style={frameStyle(transitionFrame.outgoing, previousScene)}
          >
            {renderSceneContent(previousScene, previousSceneLocalTimeSec, false)}
          </div>
        )}

        <div
          className={`absolute inset-0 ${transitionActive ? 'will-change-transform' : ''}`}
          style={
            transitionActive
              ? frameStyle(transitionFrame.incoming, scene)
              : { filter: colorGradingFilter(scene), transform: cameraTransform(scene) }
          }
        >
          {renderSceneContent(scene, localTimeSec, true)}
        </div>

        {/* Judul & subtitle — di luar transformasi kamera, dapat digeser terpisah */}
        {renderTextOverlays(
          scene,
          localTimeSec,
          true,
          transitionActive ? transitionFrame.incoming.opacity : 1
        )}

        {/* Mid-transition veil (used by "Redup ke Hitam") */}
        {transitionActive && transitionFrame.veilOpacity > 0.001 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundColor: transitionFrame.veilColor,
              opacity: transitionFrame.veilOpacity,
            }}
          />
        )}
      </div>
    </div>
  );
}
