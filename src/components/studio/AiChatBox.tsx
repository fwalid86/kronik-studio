import { useEffect, useRef, useState } from 'react';
import { Bot, Loader2, MessageCircle, Plus, Send, Trash2, X } from 'lucide-react';
import type { ComicProject } from '../../shared/comicTypes';
import {
  estimateFloatingLayerBox,
  estimateShapeBox,
  estimateSubtitleBox,
  estimateTextOverlayBox,
  isFloatingObjectLayer,
} from '../../shared/sceneLayoutSolver';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  rawResponse?: string;
  showRaw?: boolean;
}

interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  status: string | null;
}

const CHAT_STORAGE_KEY = 'kronik-ai-chat-sessions-v1';


function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const DEFAULT_GREETING: ChatMessage = {
  role: 'assistant',
  content:
    'Halo! Saya asisten Kronik Studio. Tanyakan apa saja atau perintahkan: buat proyek, tambah adegan, ubah narasi/subtitle, hapus, dll.',
};

function createSession(index: number): ChatSession {
  return {
    id: generateSessionId(),
    title: `Sesi ${index}`,
    messages: [DEFAULT_GREETING],
    status: null,
  };
}

interface Props {
  project: ComicProject;
  activeSceneIndex: number;
  objectTemplates?: Array<{ id: string; name: string; objectCount: number }>;
  onSend: (
    message: string,
    context: unknown,
    history: ChatMessage[]
  ) => Promise<{ reply: string; status?: string; rawResponse?: string }>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function AiChatBox({ project, activeSceneIndex, objectTemplates = [], onSend, open: openProp, onOpenChange }: Props) {
  const [openInternal, setOpenInternal] = useState(false);
  const open = openProp ?? openInternal;
  const setOpen = (next: boolean) => {
    onOpenChange?.(next);
    if (openProp === undefined) setOpenInternal(next);
  };
  const [input, setInput] = useState('');
  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    try {
      const raw = localStorage.getItem(CHAT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatSession[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Abaikan error parse.
    }
    return [createSession(1)];
  });
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(CHAT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ChatSession[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed[0].id;
      }
    } catch {
      // Abaikan error parse.
    }
    return '';
  });
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];

  useEffect(() => {
    if (!activeSessionId && sessions.length > 0) {
      setActiveSessionId(sessions[0].id);
    }
  }, [activeSessionId, sessions]);

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(sessions));
    } catch {
      // Abaikan error storage.
    }
  }, [sessions]);
  const messages = activeSession?.messages ?? [DEFAULT_GREETING];
  const statusLine = activeSession?.status ?? null;

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open, activeSessionId]);

  const handleSend = async () => {
    const text = input.trim();
    if (!text || busy || !activeSession) return;
    setInput('');
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSession.id
          ? { ...s, messages: [...s.messages, { role: 'user', content: text }] }
          : s
      )
    );
    setBusy(true);
    try {
      const isPortrait = project.aspectRatio !== '16:9';
      const canvasWidthPx = isPortrait ? 1080 : 1920;
      const canvasHeightPx = isPortrait ? 1920 : 1080;
      const activeSc = project.scenes[activeSceneIndex] ?? project.scenes[0];
      const activeSubtitleBox = activeSc
        ? estimateSubtitleBox(activeSc, project.aspectRatio)
        : null;
      const roundBox = (b: {
        cx: number;
        cy: number;
        w: number;
        h: number;
        left: number;
        top: number;
        right: number;
        bottom: number;
      }) => ({
        cx: Math.round(b.cx * 10) / 10,
        cy: Math.round(b.cy * 10) / 10,
        w: Math.round(b.w * 10) / 10,
        h: Math.round(b.h * 10) / 10,
        left: Math.round(b.left * 10) / 10,
        top: Math.round(b.top * 10) / 10,
        right: Math.round(b.right * 10) / 10,
        bottom: Math.round(b.bottom * 10) / 10,
      });

      const context = {
        app: {
          name: 'Kronik Studio',
          capabilities: [
            'create/rename/delete/select project (with style preset & auto mixed real-photo/AI visuals)',
            'add/duplicate/delete/move/select scene',
            'update scene & update_all_scenes (title, yearLocation, narrationText, durationSec, atmosphere, transition, colorGrading, cameraMotionPreset, vignetteIntensity)',
            'animate camera via set_camera (camera rig + cameraKeyframes + cameraMotionPreset)',
            'update subtitle text/style/position (bgStyle: box|line, wordByWord, activeWordColor, fontFamily, bgColor, bgOpacity, border) & sync cues to TTS wordTimings',
            'split subtitle cues (split_subtitles) & build/group shots from subtitle cues (set_shots_from_cues, set_shots with keyframes & motionPreset)',
            'attach layer/text/shape/object template to a specific subtitle cue (cueIndex/cueId or insert_template)',
            'add/update/delete stylized textOverlays (kicker, bgColor, border, transitionIn/Out, keyframes with scale 0..10)',
            'add/update/delete purposeful shapes ONLY with valid purpose (photo_frame|text_backdrop|timeline_divider|focus_callout)',
            'add/update/delete/move layer (full keyframes[] with scale 0..10 & scaleX/scaleY, visibleFromSec/visibleToSec, transitionIn/transitionOut, fitMode, blendMode, motionPreset)',
            'generate TTS per scene or batch_generate_tts across all scenes',
            'generate AI image, search free real photo, or batch_generate_visuals (auto/ai/free-stock) for all placeholder shots',
            'update project settings (aspectRatio, globalSubtitleEnabled, audioSettings)',
          ],
        },
        canvas: {
          aspectRatio: project.aspectRatio,
          screenDimensionsPx: {
            widthPx: canvasWidthPx,
            heightPx: canvasHeightPx,
            pxPerPctX: Math.round((canvasWidthPx / 100) * 10) / 10,
            pxPerPctY: Math.round((canvasHeightPx / 100) * 10) / 10,
          },
          coordinateSystem:
            'x,y (atau xPct/yPct) adalah TITIK PUSAT objek dalam persen 0-100 dari lebar/tinggi canvas; (0,0)=kiri-atas, (50,50)=tengah, (100,100)=kanan-bawah; tepi kiri=x-w/2, kanan=x+w/2, atas=y-h/2, bawah=y+h/2',
          objectLayerBaseSize:
            'contain = 78% lebar/tinggi kanvas × scale (mis. scale 0.44 di 9:16 = lebar 34.3% & tinggi ~30%); fontSize pada textOverlays dirender 2× di kanvas 1080p',
          recommendedObjectScale:
            '0 untuk efek pop-in awal, 0.34-0.52 untuk objek overlay melayang, 1.0-1.2 untuk background cover, 1.5-4.0 untuk zoom dramatis',
          activeSubtitleBoxPct: activeSubtitleBox ? roundBox(activeSubtitleBox) : null,
          safeZonePct:
            activeSubtitleBox && activeSubtitleBox.cy >= 60
              ? {
                  xMin: 6,
                  xMax: 94,
                  yMin: 7,
                  yMax: Math.round(Math.max(52, activeSubtitleBox.top - 2) * 10) / 10,
                  note: 'Dilarang melewati area subtitle di bawah atau menumpuk teks',
                }
              : {
                  xMin: 6,
                  xMax: 94,
                  yMin: activeSubtitleBox && activeSubtitleBox.cy <= 34 ? Math.round((activeSubtitleBox.bottom + 2.2) * 10) / 10 : 7,
                  yMax: 90,
                  note: 'Hindari area subtitle dan tepi layar',
                },
          overlapAndShapeRules:
            'Gambar/ilustrasi boleh tumpang tindih ringan (<=20% tepi) sebagai kolase estetis, TETAPI TIDAK PERNAH boleh menumpuk tulisan (textOverlays/subtitle). JANGAN membuat shape asal-asalan tanpa purpose jelas (photo_frame|text_backdrop|timeline_divider|focus_callout).',
        },
        activeProject: {
          id: project.id,
          title: project.title,
          aspectRatio: project.aspectRatio,
          globalSubtitleEnabled: project.globalSubtitleEnabled,
          audioSettings: project.audioSettings,
          objectTemplates,
          activeSceneIndex,
          sceneCount: project.scenes.length,
          scenes: project.scenes.map((s, i) => {
            const subBox = estimateSubtitleBox(s, project.aspectRatio);
            return {
              index: i,
              id: s.id,
              title: s.title,
              yearLocation: s.yearLocation,
              narrationText: s.narrationText,
              subtitle: {
                ...s.subtitle,
                ...(subBox ? { boxPct: roundBox(subBox) } : {}),
              },
              titleCard: s.titleCard,
              textOverlays: (s.textOverlays || []).map((tx) => ({
                ...tx,
                boxPct: roundBox(estimateTextOverlayBox(tx, project.aspectRatio)),
              })),
              shapes: (s.shapes || []).map((sh) => ({
                ...sh,
                boxPct: roundBox(estimateShapeBox(sh)),
              })),
              groups: (s.groups || []).map((g) => ({
                id: g.id,
                name: g.name,
                cueId: g.cueId,
              })),
              audioObjects: (s.audioObjects || []).map((a) => ({
                id: a.id,
                name: a.name,
                startSec: a.startSec,
                durationSec: a.durationSec,
                cueId: a.cueId,
              })),
              markers: s.markers,
              shots: s.shots,
              durationSec: s.durationSec,
              atmosphere: s.atmosphere,
              transition: s.transition,
              camera: s.camera,
              cameraKeyframes: s.cameraKeyframes,
              cameraMotionPreset: s.cameraMotionPreset,
              vignetteIntensity: s.vignetteIntensity,
              audio: s.audio,
              layers: s.layers.map((l, li) => ({
                index: li,
                id: l.id,
                name: l.name,
                layerRole: l.layerRole,
                cueId: l.cueId,
                groupId: l.groupId,
                visible: l.visible,
                visibleFromSec: l.visibleFromSec,
                visibleToSec: l.visibleToSec,
                transitionIn: l.transitionIn,
                transitionOut: l.transitionOut,
                fitMode: l.fitMode,
                motionPreset: l.motionPreset,
                blendMode: l.blendMode,
                keyframes: l.keyframes,
                ...(isFloatingObjectLayer(l)
                  ? { boxPct: roundBox(estimateFloatingLayerBox(l, project.aspectRatio)) }
                  : {}),
              })),
            };
          }),
        },
      };
      const res = await onSend(text, context, messages);
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id
            ? {
                ...s,
                messages: [
                  ...s.messages,
                  { role: 'assistant', content: res.reply, rawResponse: res.rawResponse, showRaw: false },
                ],
                status: res.status || null,
              }
            : s
        )
      );
    } catch (err) {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id
            ? {
                ...s,
                messages: [
                  ...s.messages,
                  {
                    role: 'assistant',
                    content: `Gagal: ${err instanceof Error ? err.message : 'Terjadi kesalahan.'}`,
                  },
                ],
              }
            : s
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleNewSession = () => {
    const next = createSession(sessions.length + 1);
    setSessions((prev) => [...prev, next]);
    setActiveSessionId(next.id);
    setInput('');
  };

  const toggleRaw = (index: number) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSession.id
          ? {
              ...s,
              messages: s.messages.map((m, i) =>
                i === index ? { ...m, showRaw: !m.showRaw } : m
              ),
            }
          : s
      )
    );
  };

  const handleDeleteSession = (id: string) => {
    if (sessions.length <= 1) return;
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (activeSessionId === id && remaining.length > 0) {
        setActiveSessionId(remaining[remaining.length - 1].id);
      }
      return remaining;
    });
  };

  return (
    <>
      {openProp === undefined && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-20 right-4 z-40 inline-flex h-11 w-11 items-center justify-center rounded-full border border-indigo-700/60 bg-[#1E293B]/95 text-indigo-300 shadow-lg backdrop-blur hover:bg-slate-800 hover:text-indigo-200"
          aria-label="Buka asisten AI"
          title="Asisten AI"
        >
          <MessageCircle className="h-5 w-5" />
        </button>
      )}
      {open && (
        <div className="fixed top-14 right-4 bottom-4 z-40 flex w-[min(360px,calc(100vw-2rem))] flex-col overflow-hidden rounded-lg border border-[#242938] bg-[#11141C] text-slate-100 shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#242938] bg-[#141824] px-3 py-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Bot className="h-4 w-4 text-indigo-300" />
              Asisten Kronik Studio
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleNewSession}
                className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 hover:bg-slate-800"
                aria-label="Sesi baru"
                title="Sesi baru"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 hover:bg-slate-800"
                aria-label="Tutup chat"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1 border-b border-slate-800 px-2 py-1">
            <select
              value={activeSessionId}
              onChange={(e) => setActiveSessionId(e.target.value)}
              className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleDeleteSession(activeSessionId)}
              disabled={sessions.length <= 1}
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-700 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
              aria-label="Hapus sesi"
              title="Hapus sesi"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
          <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto p-3 text-xs">
            {messages.map((m, i) => (
              <div
                key={i}
                className={`max-w-[85%] rounded px-2.5 py-1.5 ${
                  m.role === 'user'
                    ? 'ml-auto bg-[#4F46E5] text-white'
                    : 'bg-slate-900 text-slate-200'
                }`}
              >
                {m.content}
                {m.role === 'assistant' && m.rawResponse && (
                  <div className="mt-1">
                    <button
                      type="button"
                      onClick={() => toggleRaw(i)}
                      className="text-[10px] text-indigo-300 hover:underline"
                    >
                      {m.showRaw ? 'Sembunyikan raw response' : 'Tampilkan raw response'}
                    </button>
                    {m.showRaw && (
                      <pre className="mt-1 max-h-40 overflow-auto rounded bg-black/40 p-1 text-[10px] text-slate-300 whitespace-pre-wrap break-all">
                        {m.rawResponse}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="max-w-[85%] rounded border border-indigo-700/40 bg-slate-900 px-3 py-2 text-slate-300">
                <div className="flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-400" />
                  <span>Memproses perintah AI...</span>
                </div>
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                  <div className="h-full w-2/5 animate-pulse rounded-full bg-[#6366F1]" />
                </div>
              </div>
            )}
          </div>
          {statusLine && (
            <div className="border-t border-slate-800 bg-slate-950/60 px-3 py-1 text-[10px] text-slate-400">
              {statusLine}
            </div>
          )}
          <div className="border-t border-slate-800 p-2">
            <div className="flex items-center gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="Ketik perintah..."
                className="flex-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
              />
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={busy || !input.trim()}
                className="inline-flex h-8 w-8 items-center justify-center rounded bg-[#4F46E5] text-white disabled:opacity-50"
                aria-label="Kirim"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
