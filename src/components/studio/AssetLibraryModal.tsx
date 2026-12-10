import { useEffect, useMemo, useState } from 'react';
import { Image as ImageIcon, Loader2, Search, Star, Trash2, Upload, X } from 'lucide-react';
import {
  deleteAssetFromLibrary,
  fetchAssetLibrary,
  updateAssetMetaOnServer,
  uploadAssetToLibrary,
  type AssetLibraryItem,
} from '../../utils/studioApi';
import { isVideoSrc } from '../../shared/layerMedia';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (asset: AssetLibraryItem) => void;
  targetLabel?: string | null;
  visualOnly?: boolean;
  audioOnly?: boolean;
}

const LAST_FOLDER_KEY = 'kronik-studio:asset-folder';
const NO_FOLDER = '__none__';
const ALL_FOLDERS = '__all__';

export function AssetLibraryModal({
  isOpen,
  onClose,
  onInsert,
  targetLabel,
  visualOnly = false,
  audioOnly = false,
}: Props) {
  const [assets, setAssets] = useState<AssetLibraryItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [busyPercent, setBusyPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState<string>(() => {
    try {
      return window.localStorage.getItem(LAST_FOLDER_KEY) || ALL_FOLDERS;
    } catch {
      return ALL_FOLDERS;
    }
  });
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [newFolder, setNewFolder] = useState('');

  const refresh = async (silent = false) => {
    if (!silent) {
      setBusy(true);
      setBusyLabel('Memuat pustaka aset...');
      setBusyPercent(null);
    }
    setError(null);
    try {
      setAssets(await fetchAssetLibrary());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat pustaka aset.');
    } finally {
      if (!silent) {
        setBusy(false);
        setBusyLabel(null);
      }
    }
  };

  useEffect(() => {
    if (isOpen) void refresh();
  }, [isOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_FOLDER_KEY, folder);
    } catch {
      // localStorage opsional
    }
  }, [folder]);

  const folders = useMemo(() => {
    const set = new Set<string>();
    assets.forEach((a) => {
      if (a.folder?.trim()) set.add(a.folder.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [assets]);

  const visibleAssets = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return assets.filter((a) => {
      if (onlyFavorites && !a.favorite) return false;
      if (folder === NO_FOLDER && a.folder?.trim()) return false;
      if (folder !== ALL_FOLDERS && folder !== NO_FOLDER && a.folder !== folder) return false;
      if (!keyword) return true;
      return (
        a.filename.toLowerCase().includes(keyword) ||
        (a.folder ?? '').toLowerCase().includes(keyword) ||
        (a.tags ?? []).some((t) => t.toLowerCase().includes(keyword))
      );
    });
  }, [assets, query, folder, onlyFavorites]);

  if (!isOpen) return null;

  const handleUpload = async (fileList: File[] | FileList | null) => {
    const selected = fileList ? Array.from(fileList) : [];
    if (selected.length === 0) return;
    setBusy(true);
    setBusyLabel(`Mengunggah ${selected.length} aset...`);
    setBusyPercent(0);
    setError(null);
    try {
      const targetFolder = folder !== ALL_FOLDERS && folder !== NO_FOLDER ? folder : '';
      for (let i = 0; i < selected.length; i++) {
        const file = selected[i];
        setBusyLabel(`Mengunggah (${i + 1}/${selected.length}): ${file.name}`);
        const created = await uploadAssetToLibrary(file, (pct) => {
          const totalPct = Math.round(((i * 100 + pct) / selected.length));
          setBusyPercent(totalPct);
        });
        if (targetFolder && created.filename) {
          await updateAssetMetaOnServer(created.filename, { folder: targetFolder });
        }
      }
      setBusyLabel('Menyegarkan pustaka aset...');
      setBusyPercent(100);
      await refresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah aset.');
    } finally {
      setBusy(false);
      setBusyLabel(null);
      setBusyPercent(null);
    }
  };

  const handleDelete = async (filename: string) => {
    setBusy(true);
    setBusyLabel(`Menghapus ${filename}...`);
    setBusyPercent(null);
    setError(null);
    try {
      await deleteAssetFromLibrary(filename);
      await refresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus aset.');
    } finally {
      setBusy(false);
      setBusyLabel(null);
    }
  };

  const patchMeta = async (
    filename: string,
    patch: { folder?: string; favorite?: boolean; tags?: string[]; touch?: boolean }
  ) => {
    setError(null);
    try {
      await updateAssetMetaOnServer(filename, patch);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan metadata aset.');
    }
  };

  const handleCreateFolder = () => {
    const name = newFolder.trim();
    if (!name) return;
    setFolder(name);
    setNewFolder('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-[#242938] bg-[#11141C] p-6 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b border-[#242938] pb-3">
          <div>
            <h2 className="font-serif text-xl font-semibold">Pustaka Aset</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {targetLabel ? (
                <>
                  Target sisip: <span className="font-medium text-indigo-300">{targetLabel}</span>
                </>
              ) : (
                'Cari, kelompokkan ke folder, dan tandai favorit agar aset mudah dipakai ulang.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 hover:bg-slate-800"
            aria-label="Tutup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800">
            <Upload className="h-3.5 w-3.5" />
            <span>Unggah Aset</span>
            <input
              type="file"
              multiple
              accept={
                visualOnly
                  ? 'image/*,video/*'
                  : audioOnly
                    ? 'audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac'
                    : 'image/*,audio/*,video/*'
              }
              className="hidden"
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []);
                e.target.value = '';
                if (picked.length > 0) void handleUpload(picked);
              }}
            />
          </label>

          <label className="relative min-w-[160px] flex-1">
            <span className="sr-only">Cari aset</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama, folder, atau tag…"
              className="w-full rounded border border-slate-700 bg-slate-900 py-1.5 pl-8 pr-2 text-xs text-slate-100 placeholder:text-slate-500"
            />
          </label>

          <button
            type="button"
            onClick={() => setOnlyFavorites((v) => !v)}
            aria-pressed={onlyFavorites}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded border px-2.5 py-1.5 text-[11px] font-medium ${
              onlyFavorites
                ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Star className="h-3.5 w-3.5" fill={onlyFavorites ? 'currentColor' : 'none'} />
            Favorit
          </button>

        </div>

        {busy && (
          <div className="mb-3 rounded-md border border-indigo-700/50 bg-indigo-950/60 px-3 py-2 text-xs text-indigo-200">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-indigo-300" />
                <span className="truncate">{busyLabel || 'Memproses...'}</span>
              </span>
              {typeof busyPercent === 'number' && (
                <span className="shrink-0 font-mono text-[11px] text-indigo-300 tabular-nums">
                  {busyPercent}%
                </span>
              )}
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-indigo-950/90">
              {typeof busyPercent === 'number' ? (
                <div
                  className="h-full w-full origin-left rounded-full bg-[#6366F1] transition-transform duration-150 will-change-transform"
                  style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, busyPercent / 100))})` }}
                />
              ) : (
                <div className="h-full w-2/5 animate-pulse rounded-full bg-[#6366F1]" />
              )}
            </div>
          </div>
        )}

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <select
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            aria-label="Filter folder aset"
            className="min-h-[30px] rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
          >
            <option value={ALL_FOLDERS}>Semua folder</option>
            <option value={NO_FOLDER}>Tanpa folder</option>
            {folders.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCreateFolder();
                }
              }}
              placeholder="Folder baru…"
              className="w-32 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
            />
            <button
              type="button"
              onClick={handleCreateFolder}
              disabled={!newFolder.trim()}
              className="rounded border border-slate-700 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              + Folder
            </button>
          </div>
          <span className="ml-auto font-mono text-[10px] text-slate-500 tabular-nums">
            {visibleAssets.length}/{assets.length} aset
          </span>
        </div>

        {error && (
          <div role="alert" className="mb-3 flex items-center justify-between gap-2 text-xs text-red-400">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Tutup pesan error"
              className="shrink-0 rounded px-1.5 py-0.5 hover:bg-red-950/60"
            >
              ×
            </button>
          </div>
        )}

        <div className="studio-scroll min-h-0 flex-1 overflow-y-auto">
          {busy && assets.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded border border-slate-800 bg-slate-900/40 px-4 py-10 text-xs text-slate-400">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
              <span>Memuat pustaka aset...</span>
            </div>
          ) : visibleAssets.length === 0 ? (
            <p className="rounded border border-dashed border-slate-800 px-3 py-6 text-center text-xs text-slate-500">
              {assets.length === 0
                ? 'Belum ada aset. Unggah file untuk mulai.'
                : 'Tidak ada aset yang cocok dengan filter.'}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {visibleAssets.map((a) => (
                <div
                  key={a.filename}
                  className="group relative overflow-hidden rounded border border-slate-800 bg-slate-900"
                >
                  <div className="relative aspect-square bg-slate-950">
                    {isVideoSrc(a.url) ? (
                      <video src={a.url} muted className="h-full w-full object-cover" />
                    ) : a.url.match(/\.(mp3|wav|ogg|m4a|aac|flac)$/i) ? (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-500">
                        <ImageIcon className="h-8 w-8" />
                        <span className="text-[10px]">Audio</span>
                      </div>
                    ) : (
                      <img
                        src={a.url}
                        alt={a.filename}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => void patchMeta(a.filename, { favorite: !a.favorite })}
                      aria-label={a.favorite ? 'Hapus dari favorit' : 'Tandai favorit'}
                      className={`absolute left-1.5 top-1.5 rounded-full border p-1 backdrop-blur-sm ${
                        a.favorite
                          ? 'border-indigo-400 bg-indigo-500/30 text-indigo-300'
                          : 'border-slate-700/80 bg-black/40 text-slate-300 opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      <Star className="h-3 w-3" fill={a.favorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <div className="p-2">
                    <p className="truncate text-[11px] text-slate-200" title={a.filename}>
                      {a.filename}
                    </p>
                    <select
                      value={a.folder || ''}
                      onChange={(e) => void patchMeta(a.filename, { folder: e.target.value })}
                      aria-label="Folder aset"
                      className="mt-1 w-full rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-[10px] text-slate-400"
                    >
                      <option value="">Tanpa folder</option>
                      {folders.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      defaultValue={(a.tags ?? []).join(', ')}
                      key={`${a.filename}-${(a.tags ?? []).join('|')}`}
                      onBlur={(e) => {
                        const tags = e.target.value
                          .split(',')
                          .map((t) => t.trim())
                          .filter(Boolean);
                        const current = a.tags ?? [];
                        if (tags.join('|') !== current.join('|')) {
                          void patchMeta(a.filename, { tags });
                        }
                      }}
                      placeholder="tag1, tag2"
                      aria-label="Tag aset"
                      className="mt-1 w-full rounded border border-slate-800 bg-slate-950 px-1 py-0.5 text-[10px] text-slate-400 placeholder:text-slate-600"
                    />
                    <div className="mt-1.5 flex gap-1.5">
                      {(() => {
                        const isAudioFile = /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(a.filename);
                        const blockedAudio = visualOnly && isAudioFile;
                        const blockedVisual = audioOnly && !isAudioFile;
                        const isBlocked = blockedAudio || blockedVisual;
                        return (
                          <button
                            type="button"
                            disabled={isBlocked}
                            onClick={() => onInsert(a)}
                            title={
                              blockedAudio
                                ? 'Slot ini membutuhkan gambar atau video'
                                : blockedVisual
                                  ? 'Slot ini membutuhkan file audio'
                                  : 'Sisipkan aset ini'
                            }
                            className="flex-1 rounded bg-[#4F46E5] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#3730A3] disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                          >
                            {blockedAudio ? 'Hanya Visual' : blockedVisual ? 'Hanya Audio' : 'Sisipkan'}
                          </button>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={() => void handleDelete(a.filename)}
                        className="rounded border border-slate-700 p-1 text-slate-400 hover:border-red-600 hover:text-red-400"
                        aria-label="Hapus aset"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
