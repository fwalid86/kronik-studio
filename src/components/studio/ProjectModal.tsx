import { useEffect, useState } from 'react';
import { Bookmark, Copy, FileText, FolderOpen, Loader2, Plus, Save, Search, Sparkles, Trash2, X } from 'lucide-react';
import type { AspectRatioMode, ComicProject, NarrationStyleId, ProviderStatus } from '../../shared/comicTypes';
import { NARRATION_STYLES } from '../../shared/narrationStyles';
import {
  deleteTemplateOnServer,
  fetchTemplateProject,
  fetchTemplates,
  saveProjectAsTemplate,
} from '../../utils/studioApi';

interface SavedTemplate {
  id: string;
  name: string;
  createdAt: string;
  aspectRatio: AspectRatioMode;
  sceneCount: number;
}

interface ProjectModalProps {
  isOpen: boolean;
  projects: ComicProject[];
  activeProjectId: string;
  providers: ProviderStatus | null;
  /** Bagian yang langsung disorot saat dialog dibuka. */
  initialSection?: 'list' | 'create';
  onClose: () => void;
  onSelectProject: (id: string) => Promise<void> | void;
  onCreateBlankProject: (title: string, aspectRatio: AspectRatioMode) => Promise<void>;
  onCreateTemplateProject: (
    templateId: string,
    title: string,
    aspectRatio: AspectRatioMode
  ) => Promise<void>;
  onCreateAiProject: (
    topic: string,
    sceneCount: number,
    aspectRatio: AspectRatioMode,
    style?: string,
    narrationStyle?: NarrationStyleId
  ) => Promise<void>;
  onCreateFromPlainNarration?: (opts: {
    title: string;
    rawText: string;
    aspectRatio: AspectRatioMode;
    autoGenerateTts?: boolean;
    narrationStyle?: NarrationStyleId;
  }) => Promise<void>;
  onDuplicateProject: (project: ComicProject) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  activeProject?: ComicProject;
  onApplyTemplateProject?: (project: ComicProject) => Promise<void>;
}

export function ProjectModal({
  isOpen,
  projects,
  activeProjectId,
  providers,
  initialSection = 'list',
  onClose,
  onSelectProject,
  onCreateBlankProject,
  onCreateTemplateProject,
  onCreateAiProject,
  onCreateFromPlainNarration,
  onDuplicateProject,
  onDeleteProject,
  activeProject,
  onApplyTemplateProject,
}: ProjectModalProps) {
  const [newTitle, setNewTitle] = useState('');
  const [query, setQuery] = useState('');
  const [newRatio, setNewRatio] = useState<AspectRatioMode>('9:16');
  const [aiTopic, setAiTopic] = useState('');
  const [aiSceneCount, setAiSceneCount] = useState(4);
  const [aiStyle, setAiStyle] = useState('');
  const [aiNarrationStyle, setAiNarrationStyle] = useState<NarrationStyleId>('serius');
  const [narrationText, setNarrationText] = useState('');
  const [narrationStyle, setNarrationStyle] = useState<NarrationStyleId>('serius');
  const [narrationAutoTts, setNarrationAutoTts] = useState(true);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [busyPercent, setBusyPercent] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [templates, setTemplates] = useState<SavedTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateBusy, setTemplateBusy] = useState(false);

  // Pencarian selalu dimulai dari daftar penuh setiap dialog dibuka.
  useEffect(() => {
    if (isOpen) setQuery('');
  }, [isOpen]);

  const refreshTemplates = async () => {
    setTemplatesLoading(true);
    try {
      setTemplates(await fetchTemplates());
    } catch {
      // daftar template bersifat opsional
    } finally {
      setTemplatesLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) void refreshTemplates();
  }, [isOpen]);

  const handleSaveTemplate = async () => {
    if (!activeProject) return;
    setTemplateBusy(true);
    setBusyMsg('Menyimpan proyek aktif sebagai template...');
    setBusyPercent(40);
    setErrorMsg(null);
    try {
      await saveProjectAsTemplate(
        templateName.trim() || activeProject.title,
        activeProject
      );
      setTemplateName('');
      setBusyPercent(85);
      await refreshTemplates();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan template.');
    } finally {
      setTemplateBusy(false);
      setBusyMsg(null);
      setBusyPercent(null);
    }
  };

  const handleUseTemplate = async (templateId: string) => {
    if (!onApplyTemplateProject) return;
    setTemplateBusy(true);
    setBusyMsg('Memuat & menerapkan template proyek...');
    setBusyPercent(40);
    setErrorMsg(null);
    try {
      const project = await fetchTemplateProject(templateId);
      setBusyPercent(75);
      await onApplyTemplateProject(project);
      setBusyPercent(100);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memakai template.');
    } finally {
      setTemplateBusy(false);
      setBusyMsg(null);
      setBusyPercent(null);
    }
  };

  const handleDeleteTemplate = async (templateId: string) => {
    setTemplateBusy(true);
    setBusyMsg('Menghapus template...');
    setBusyPercent(null);
    setErrorMsg(null);
    try {
      await deleteTemplateOnServer(templateId);
      await refreshTemplates();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus template.');
    } finally {
      setTemplateBusy(false);
      setBusyMsg(null);
    }
  };

  if (!isOpen) return null;

  const keyword = query.trim().toLowerCase();
  const visibleProjects = keyword
    ? projects.filter(
        (p) =>
          p.title.toLowerCase().includes(keyword) ||
          (p.subtitle ?? '').toLowerCase().includes(keyword)
      )
    : projects;

  const handleCreateBlank = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusyMsg('Membuat proyek baru...');
    try {
      await onCreateBlankProject(newTitle || 'Proyek Komik Baru', newRatio);
      setNewTitle('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat proyek.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleCreateAi = async () => {
    if (!aiTopic.trim()) {
      setErrorMsg('Tuliskan topik cerita terlebih dahulu.');
      return;
    }
    setErrorMsg(null);
    setBusyMsg('Menulis naskah adegan & membuat proyek...');
    try {
      await onCreateAiProject(aiTopic.trim(), aiSceneCount, newRatio, aiStyle || undefined, aiNarrationStyle);
      setAiTopic('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat proyek AI.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleCreateFromNarration = async () => {
    if (!onCreateFromPlainNarration) return;
    if (!narrationText.trim()) {
      setErrorMsg('Tempel naskah narasi polos terlebih dahulu.');
      return;
    }
    setErrorMsg(null);
    setBusyMsg(
      narrationAutoTts
        ? 'Menyusun adegan, shot, subtitle & membuat suara TTS...'
        : 'Menyusun adegan, shot & subtitle dari narasi...'
    );
    try {
      await onCreateFromPlainNarration({
        title: newTitle.trim() || 'Proyek Narasi Cepat',
        rawText: narrationText.trim(),
        aspectRatio: newRatio,
        autoGenerateTts: narrationAutoTts,
        narrationStyle,
      });
      setNarrationText('');
      setNewTitle('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat proyek dari narasi.');
    } finally {
      setBusyMsg(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Manajer Proyek Komik"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="relative max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-[#242938] bg-[#11141C] p-6 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-6 flex items-center justify-between border-b border-[#242938] pb-4">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-slate-100">
              Manajer Multi-Proyek
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Muat proyek tersimpan, buat proyek baru, atau gandakan proyek yang ada.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela proyek"
            className="inline-flex h-9 w-9 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {busyMsg && (
          <div className="mb-4 rounded-md border border-indigo-700/50 bg-indigo-950/60 px-4 py-2.5 text-xs text-indigo-200">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-300" />
                <span className="truncate">{busyMsg}</span>
              </div>
              {typeof busyPercent === 'number' && (
                <span className="shrink-0 font-mono text-[11px] text-indigo-300 tabular-nums">
                  {Math.round(busyPercent)}%
                </span>
              )}
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-indigo-950/90">
              {typeof busyPercent === 'number' ? (
                <div
                  className="h-full w-full origin-left rounded-full bg-[#6366F1] transition-transform duration-200 will-change-transform"
                  style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, busyPercent / 100))})` }}
                />
              ) : (
                <div className="h-full w-2/5 animate-pulse rounded-full bg-[#6366F1]" />
              )}
            </div>
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-2 rounded border border-red-700/50 bg-red-950/60 px-4 py-2.5 text-xs text-red-200"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Tutup pesan error"
              className="shrink-0 rounded px-1.5 py-0.5 hover:bg-red-900/60"
            >
              ×
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
          {/* Existing Projects List */}
          <div className="space-y-3 md:col-span-6">
            <h3 className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">
              Proyek Tersimpan ({projects.length})
            </h3>
            <label className="relative block">
              <span className="sr-only">Cari proyek tersimpan</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari judul proyek…"
                className="w-full rounded border border-slate-800 bg-slate-900 py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </label>
            <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
              {visibleProjects.length === 0 && (
                <p className="rounded border border-dashed border-slate-800 px-3 py-6 text-center text-xs text-slate-500">
                  Tidak ada proyek yang cocok dengan pencarian.
                </p>
              )}
              {visibleProjects.map((p) => {
                const isCurrent = p.id === activeProjectId;
                return (
                  <div
                    key={p.id}
                    className={`rounded border p-3 ${
                      isCurrent
                        ? 'border-[#4F46E5] bg-slate-800/90'
                        : 'border-slate-800 bg-slate-900/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        disabled={Boolean(busyMsg)}
                        onClick={async () => {
                          setErrorMsg(null);
                          setBusyMsg(`Memuat proyek "${p.title}"...`);
                          setBusyPercent(45);
                          try {
                            await onSelectProject(p.id);
                            setBusyPercent(100);
                            onClose();
                          } catch (err) {
                            setErrorMsg(
                              err instanceof Error ? err.message : 'Gagal memuat proyek.'
                            );
                          } finally {
                            setBusyMsg(null);
                            setBusyPercent(null);
                          }
                        }}
                        className="min-w-0 flex-1 text-left disabled:opacity-60"
                      >
                        <p className="truncate font-serif text-lg font-semibold text-slate-100">
                          {p.title}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                          {p.aspectRatio} · {p.scenes.length} adegan
                        </p>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={Boolean(busyMsg)}
                          onClick={async () => {
                            setErrorMsg(null);
                            setBusyMsg(`Memuat proyek "${p.title}"...`);
                            setBusyPercent(45);
                            try {
                              await onSelectProject(p.id);
                              setBusyPercent(100);
                              onClose();
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error ? err.message : 'Gagal memuat proyek.'
                              );
                            } finally {
                              setBusyMsg(null);
                              setBusyPercent(null);
                            }
                          }}
                          title="Buka proyek"
                          className="rounded border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyMsg)}
                          onClick={async () => {
                            setErrorMsg(null);
                            setBusyMsg(`Menggandakan proyek "${p.title}"...`);
                            setBusyPercent(50);
                            try {
                              await onDuplicateProject(p);
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error ? err.message : 'Gagal menggandakan proyek.'
                              );
                            } finally {
                              setBusyMsg(null);
                              setBusyPercent(null);
                            }
                          }}
                          title="Duplikat proyek"
                          className="rounded border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-700 disabled:opacity-40"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={projects.length <= 1 || Boolean(busyMsg)}
                          onClick={async () => {
                            setErrorMsg(null);
                            setBusyMsg(`Menghapus proyek "${p.title}"...`);
                            setBusyPercent(50);
                            try {
                              await onDeleteProject(p.id);
                            } catch (err) {
                              setErrorMsg(
                                err instanceof Error ? err.message : 'Gagal menghapus proyek.'
                              );
                            } finally {
                              setBusyMsg(null);
                              setBusyPercent(null);
                            }
                          }}
                          title="Hapus proyek"
                          className="rounded border border-slate-700 p-1.5 text-slate-400 hover:border-red-600 hover:text-red-400 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Create New Project */}
          <div className="space-y-5 border-t border-slate-800 pt-5 md:col-span-6 md:border-t-0 md:border-l md:pt-0 md:pl-6">
            <form onSubmit={handleCreateBlank} className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">
                Buat Proyek Baru
              </h3>

              <div>
                <label className="mb-1 block text-xs text-slate-300">Judul Proyek</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  autoFocus={initialSection === 'create'}
                  placeholder="Misal: Misteri Kota Bawah Tanah Derinkuyu"
                  className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-300">Format Video</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['9:16', '16:9'] as AspectRatioMode[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setNewRatio(r)}
                      className={`rounded border px-3 py-2 text-xs font-semibold ${
                        newRatio === r
                          ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                          : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {r === '9:16' ? '9:16 Vertikal' : '16:9 Lanskap'}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={Boolean(busyMsg)}
                className="flex w-full min-h-[38px] items-center justify-center gap-2 rounded bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-slate-200 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Buat Proyek Kosong</span>
              </button>
            </form>

            {/* Template cepat */}
            <div className="space-y-2 border-t border-slate-800 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">
                Template Cepat
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'short', label: 'Kronik Singkat (3 adegan)' },
                  { id: 'mystery', label: 'Misteri (4 adegan)' },
                  { id: 'docu', label: 'Dokumenter (4 adegan)' },
                  { id: 'history', label: 'Dokumenter Sejarah (4 adegan, grading)' },
                ].map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    disabled={Boolean(busyMsg)}
                    onClick={async () => {
                      setErrorMsg(null);
                      setBusyMsg('Membuat proyek dari template...');
                      try {
                        await onCreateTemplateProject(
                          tpl.id,
                          newTitle || `Proyek ${tpl.label}`,
                          newRatio
                        );
                        setNewTitle('');
                        onClose();
                      } catch (err) {
                        setErrorMsg(
                          err instanceof Error ? err.message : 'Gagal membuat template.'
                        );
                      } finally {
                        setBusyMsg(null);
                      }
                    }}
                    className="rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Template pribadi */}
            <div className="space-y-2 border-t border-slate-800 pt-4">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">
                <Bookmark className="h-3.5 w-3.5" />
                Template Saya ({templates.length})
              </h3>
              {activeProject && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    placeholder={`Nama template (default: ${activeProject.title})`}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={templateBusy}
                    onClick={() => void handleSaveTemplate()}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Save className="h-3 w-3" />
                    Simpan
                  </button>
                </div>
              )}
              <p className="text-[10px] text-slate-500">
                Menyimpan struktur adegan, grading, transisi, dan gaya subtitle proyek aktif.
              </p>
              {templatesLoading ? (
                <div className="flex items-center justify-center gap-2 rounded border border-slate-800 bg-slate-900/40 px-3 py-3 text-[11px] text-slate-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
                  <span>Memuat daftar template...</span>
                </div>
              ) : templates.length === 0 ? (
                <p className="rounded border border-dashed border-slate-800 px-3 py-3 text-center text-[11px] text-slate-500">
                  Belum ada template pribadi.
                </p>
              ) : (
                <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                  {templates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/60 px-2.5 py-1.5"
                    >
                      <button
                        type="button"
                        disabled={templateBusy || !onApplyTemplateProject}
                        onClick={() => void handleUseTemplate(tpl.id)}
                        className="min-w-0 flex-1 text-left disabled:opacity-50"
                      >
                        <span className="block truncate text-[11px] font-medium text-slate-100">
                          {tpl.name}
                        </span>
                        <span className="block font-mono text-[10px] text-slate-500 tabular-nums">
                          {tpl.aspectRatio} · {tpl.sceneCount} adegan
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={templateBusy}
                        onClick={() => void handleDeleteTemplate(tpl.id)}
                        aria-label="Hapus template"
                        className="rounded p-1 text-slate-400 hover:text-red-400 disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {onCreateFromPlainNarration && (
              <div className="space-y-2.5 border-t border-slate-800 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-emerald-200">
                    Dari Narasi Polos (1-Klik)
                  </span>
                  <span className="text-[10px] text-slate-400">
                    Otomatis pecah adegan, shot, sub & kamera
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={narrationText}
                  onChange={(e) => setNarrationText(e.target.value)}
                  placeholder="Tempel teks narasi polos di sini (pisahkan paragraf dengan baris kosong untuk tiap adegan)..."
                  className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
                />
                <div className="flex items-center gap-2">
                  <label className="text-[11px] text-slate-400 whitespace-nowrap">
                    Gaya Voiceover:
                  </label>
                  <select
                    value={narrationStyle}
                    onChange={(e) => setNarrationStyle(e.target.value as NarrationStyleId)}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                    aria-label="Gaya Voiceover Narasi Polos"
                  >
                    {NARRATION_STYLES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label} ({st.badge})
                      </option>
                    ))}
                  </select>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={narrationAutoTts}
                    onChange={(e) => setNarrationAutoTts(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-500"
                  />
                  <span>Langsung generate suara TTS & sinkron timing subtitle/shot</span>
                </label>
                <button
                  type="button"
                  disabled={Boolean(busyMsg) || !narrationText.trim()}
                  onClick={() => void handleCreateFromNarration()}
                  className="flex w-full min-h-[38px] items-center justify-center gap-2 rounded bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Buat Proyek dari Narasi (1-Klik)</span>
                </button>
              </div>
            )}

            {/* Optional AI Storyboard Wizard */}
            <div className="space-y-3 border-t border-slate-800 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-indigo-200">
                  Penulis Naskah Adegan AI (Opsional)
                </span>
                {providers?.aiWriterConfigured ? (
                  <span className="text-[10px] text-emerald-400">
                    {providers.geminiKeyCount} kunci Gemini aktif (rotasi otomatis)
                  </span>
                ) : (
                  <span className="text-[10px] text-slate-400">Butuh GEMINI_API_KEY</span>
                )}
              </div>

              <textarea
                rows={2}
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                placeholder="Topik/brief: misal 'Investigasi kasus kronologi ...' atau 'Ekspedisi Balon Kutub Utara 1897'..."
                className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100"
              />

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="flex items-center gap-2">
                  <label className="text-xs text-slate-400 whitespace-nowrap">
                    Adegan:
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={aiSceneCount}
                    onChange={(e) => setAiSceneCount(parseInt(e.target.value, 10) || 4)}
                    className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs tabular-nums text-slate-100"
                  />
                </div>
                <select
                  value={aiStyle}
                  onChange={(e) => setAiStyle(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                  aria-label="Gaya video AI"
                >
                  <option value="">Gaya: Otomatis dari Topik</option>
                  <option value="investigative_documentary">Investigasi & Kronologi (Foto Nyata + Data)</option>
                  <option value="historical_epic">Dokumenter Sejarah Sinematik</option>
                  <option value="explainer_data">Edukasi & Infografik Data</option>
                  <option value="comic_drama">Komik & Cerita Dramatis</option>
                </select>
                <div className="flex items-center gap-2 sm:col-span-2">
                  <label className="text-xs text-slate-400 whitespace-nowrap">
                    Gaya Narasi / VO:
                  </label>
                  <select
                    value={aiNarrationStyle}
                    onChange={(e) => setAiNarrationStyle(e.target.value as NarrationStyleId)}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
                    aria-label="Gaya Narasi AI"
                  >
                    {NARRATION_STYLES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label} — {st.shortDesc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="button"
                disabled={Boolean(busyMsg)}
                onClick={handleCreateAi}
                className="flex w-full min-h-[38px] items-center justify-center gap-2 rounded bg-[#4F46E5] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3730A3] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Buat Naskah Multi-Adegan AI</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
