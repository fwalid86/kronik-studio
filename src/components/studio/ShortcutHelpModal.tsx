import { X } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const shortcuts = [
  { keys: 'Ctrl/Cmd + S', desc: 'Simpan proyek' },
  { keys: 'Ctrl/Cmd + O', desc: 'Buka daftar proyek' },
  { keys: 'Ctrl/Cmd + Alt + N', desc: 'Proyek baru' },
  { keys: 'Ctrl/Cmd + B', desc: 'Toggle panel adegan kiri' },
  { keys: 'Ctrl/Cmd + Shift + B', desc: 'Toggle panel inspector kanan' },
  { keys: 'Ctrl/Cmd + Z', desc: 'Undo' },
  { keys: 'Ctrl/Cmd + Y / Shift+Z', desc: 'Redo' },
  { keys: 'Space', desc: 'Play/Pause adegan (saat tidak sedang mengetik)' },
  { keys: 'K', desc: 'Tambah keyframe objek/kamera di posisi playhead' },
  { keys: 'M', desc: 'Tambah patokan shot (atau patokan subtitle di mode Subtitle)' },
  { keys: 'Shift + M', desc: 'Tambah patokan potongan subtitle di playhead' },
  { keys: '[ / ]', desc: 'Geser playhead mundur/maju 0,1 detik (Shift = 1d)' },
  { keys: 'Alt + [ / ]', desc: 'Lompat ke patokan / keyframe sebelumnya atau berikutnya' },
  { keys: 'Panah', desc: 'Geser objek terpilih 0,5% (tanpa snap)' },
  { keys: 'Shift + Panah', desc: 'Geser objek terpilih 2%' },
  { keys: 'Alt + Panah', desc: 'Geser objek sangat halus (0,1%)' },
  { keys: 'Delete/Backspace', desc: 'Hapus objek terpilih' },
  { keys: 'Ctrl/Cmd + klik', desc: 'Pilih beberapa objek di kanvas (Shift juga bisa)' },
  { keys: 'Ctrl/Cmd + G', desc: 'Gabungkan objek terpilih jadi satu grup' },
  { keys: 'Ctrl/Cmd + U', desc: 'Lepaskan objek/grup terpilih dari grup' },
  { keys: 'Ctrl/Cmd + C', desc: 'Salin objek/grup terpilih' },
  { keys: 'Ctrl/Cmd + V', desc: 'Tempel objek yang disalin ke adegan aktif' },
  { keys: 'Ctrl/Cmd + +/- / 0', desc: 'Zoom In / Zoom Out / Fit tampilan kanvas' },
  { keys: 'Ctrl/Cmd + Scroll', desc: 'Zoom kanvas di posisi kursor' },
  { keys: 'Klik Tengah / Pan', desc: 'Geser area kanvas saat diperbesar' },
  { keys: 'Tahan Alt saat Geser/Resize', desc: 'Nonaktifkan snap sementara atau resize dari pusat' },
  { keys: '?', desc: 'Tampilkan bantuan pintasan' },
];

export function ShortcutHelpModal({ isOpen, onClose }: Props) {
  if (!isOpen) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-lg border border-[#242938] bg-[#11141C] p-6 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b border-[#242938] pb-3">
          <h2 className="font-serif text-xl font-semibold">Pintasan Keyboard</h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#242938] bg-[#181C27] text-slate-300 hover:bg-slate-800"
            aria-label="Tutup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <ul className="space-y-2 text-xs">
          {shortcuts.map((s) => (
            <li key={s.keys} className="flex items-center justify-between gap-3">
              <span className="font-mono text-indigo-300">{s.keys}</span>
              <span className="text-right text-slate-300">{s.desc}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
