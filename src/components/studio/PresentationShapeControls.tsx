import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { SceneShapeKind, SceneShapeOverlay } from '../../shared/comicTypes';
import {
  getShapeCustomPropertySchema,
  PRESENTATION_SHAPE_PRESETS,
  resolveShapeCustomProps,
  SHAPE_PRESET_CATEGORIES,
  type ChartSeriesItem,
  type ChecklistItem,
  type ShapePresetCategoryId,
  type TimelineStepItem,
} from '../../shared/presentationShapes';
import { InspectorSection, PropertySliderField } from './InspectorControls';

interface ShapePresetCatalogProps {
  activeKind?: SceneShapeKind;
  onSelectPreset: (kind: SceneShapeKind) => void;
  title?: string;
  compact?: boolean;
}

export function ShapePresetCatalog({
  activeKind,
  onSelectPreset,
  title = 'Katalog Aset & Preset Presentasi',
  compact = false,
}: ShapePresetCatalogProps) {
  const [category, setCategory] = useState<ShapePresetCategoryId | 'all'>('all');
  const [search, setSearch] = useState('');

  const filtered = PRESENTATION_SHAPE_PRESETS.filter((p) => {
    if (category !== 'all' && p.category !== category) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        p.label.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.kind.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <InspectorSection
      title={title}
      description={`${PRESENTATION_SHAPE_PRESETS.length} aset vektor, diagram, KPI, counter & callout`}
    >
      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Cari preset (mis. counter, chart, venn, funnel)..."
        className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-600 focus:border-[#6366F1] focus:outline-none"
      />
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setCategory('all')}
          className={`shrink-0 rounded border px-2 py-1 text-[10px] font-medium transition-colors whitespace-nowrap ${
            category === 'all'
              ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
              : 'border-[#242938] bg-[#090B10] text-slate-400 hover:text-slate-200'
          }`}
        >
          Semua ({PRESENTATION_SHAPE_PRESETS.length})
        </button>
        {SHAPE_PRESET_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategory(cat.id)}
            className={`shrink-0 rounded border px-2 py-1 text-[10px] font-medium transition-colors whitespace-nowrap ${
              category === cat.id
                ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
                : 'border-[#242938] bg-[#090B10] text-slate-400 hover:text-slate-200'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div
        className={`studio-scroll grid gap-1.5 overflow-y-auto pr-0.5 ${
          compact ? 'max-h-56 grid-cols-2' : 'max-h-72 grid-cols-2'
        }`}
      >
        {filtered.map((preset) => {
          const isSelected = activeKind === preset.kind;
          return (
            <button
              key={preset.kind}
              type="button"
              onClick={() => onSelectPreset(preset.kind)}
              title={preset.description}
              className={`flex flex-col items-start gap-0.5 rounded border p-2 text-left transition-colors ${
                isSelected
                  ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-100'
                  : 'border-[#242938] bg-[#090B10] text-slate-200 hover:border-[#6366F1]/60 hover:bg-[#181C27]'
              }`}
            >
              <div className="flex w-full items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-sm border border-white/20"
                  style={{
                    backgroundColor:
                      preset.defaultCustomProps?.accentColor ||
                      preset.defaultFillColor ||
                      '#6366F1',
                  }}
                />
                <span className="min-w-0 flex-1 truncate text-[10px] font-semibold">
                  {preset.label}
                </span>
              </div>
              <span className="line-clamp-2 text-[9px] leading-tight text-slate-400">
                {preset.description}
              </span>
            </button>
          );
        })}
        {filtered.length === 0 && (
          <p className="col-span-2 py-3 text-center text-[11px] text-slate-500">
            Tidak ada preset yang cocok dengan "{search}".
          </p>
        )}
      </div>
    </InspectorSection>
  );
}

interface ShapeCustomPropertiesEditorProps {
  shape: SceneShapeOverlay;
  onChangeCustomProps: (nextCustomProps: Record<string, any>) => void;
}

const DEFAULT_PALETTE = ['#6366F1', '#10B981', '#F59E0B', '#EC4899', '#38BDF8', '#A855F7'];

export function ShapeCustomPropertiesEditor({
  shape,
  onChangeCustomProps,
}: ShapeCustomPropertiesEditorProps) {
  const schema = getShapeCustomPropertySchema(shape.shape);
  if (schema.length === 0) return null;

  const props = resolveShapeCustomProps(shape);
  const updateField = (key: string, val: any) => {
    onChangeCustomProps({
      ...props,
      [key]: val,
    });
  };

  return (
    <InspectorSection
      title="Properti Khusus Aset"
      description="Sesuaikan data, angka, label, dan warna internal preset ini."
    >
      <div className="space-y-2.5">
        {schema.map((field) => {
          const val = props[field.key];

          if (field.type === 'text') {
            return (
              <div key={field.key}>
                <label className="mb-1 block text-[11px] text-slate-400">{field.label}</label>
                <input
                  type="text"
                  value={String(val ?? '')}
                  placeholder={field.placeholder}
                  onChange={(e) => updateField(field.key, e.target.value)}
                  className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                />
              </div>
            );
          }

          if (field.type === 'textarea') {
            return (
              <div key={field.key}>
                <label className="mb-1 block text-[11px] text-slate-400">{field.label}</label>
                <textarea
                  rows={3}
                  value={String(val ?? '')}
                  placeholder={field.placeholder}
                  onChange={(e) => updateField(field.key, e.target.value)}
                  className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                />
              </div>
            );
          }

          if (field.type === 'number') {
            const min = field.min ?? 0;
            const max = field.max ?? 100;
            const step = field.step ?? 1;
            const numVal = Number.isFinite(Number(val)) ? Number(val) : 0;
            if (max - min <= 500) {
              return (
                <PropertySliderField
                  key={field.key}
                  label={field.label}
                  value={numVal}
                  min={min}
                  max={max}
                  step={step}
                  decimals={step < 1 ? (step < 0.1 ? 2 : 1) : 0}
                  unit={field.unit}
                  defaultValue={numVal}
                  onChange={(v) => updateField(field.key, v)}
                />
              );
            }
            return (
              <div key={field.key}>
                <label className="mb-1 block text-[11px] text-slate-400">{field.label}</label>
                <input
                  type="number"
                  min={min}
                  max={max}
                  step={step}
                  value={numVal}
                  onChange={(e) => {
                    const parsed = parseFloat(e.target.value);
                    updateField(field.key, Number.isFinite(parsed) ? parsed : 0);
                  }}
                  className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-100 focus:border-[#6366F1] focus:outline-none"
                />
              </div>
            );
          }

          if (field.type === 'color') {
            return (
              <div key={field.key} className="grid grid-cols-[1fr_auto] items-center gap-2.5">
                <label className="text-[11px] text-slate-400">{field.label}</label>
                <input
                  type="color"
                  aria-label={field.label}
                  value={String(val || '#6366F1')}
                  onChange={(e) => updateField(field.key, e.target.value)}
                  className="h-7 w-12 cursor-pointer rounded border border-[#242938] bg-[#090B10]"
                />
              </div>
            );
          }

          if (field.type === 'boolean') {
            return (
              <label
                key={field.key}
                className="flex cursor-pointer items-center justify-between gap-2 rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-[11px] text-slate-200"
              >
                <span>{field.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(val)}
                  onChange={(e) => updateField(field.key, e.target.checked)}
                  className="accent-[#6366F1]"
                />
              </label>
            );
          }

          if (field.type === 'select') {
            return (
              <div key={field.key}>
                <label className="mb-1 block text-[11px] text-slate-400">{field.label}</label>
                <select
                  value={String(val ?? field.options[0]?.value ?? '')}
                  onChange={(e) => updateField(field.key, e.target.value)}
                  className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
                >
                  {field.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            );
          }

          if (field.type === 'series') {
            const rows: ChartSeriesItem[] = Array.isArray(val) ? val : [];
            return (
              <div key={field.key} className="space-y-1.5 border-t border-[#242938] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-300">{field.label}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateField(field.key, [
                        ...rows,
                        {
                          label: `Item ${rows.length + 1}`,
                          value: 50,
                          color: DEFAULT_PALETTE[rows.length % DEFAULT_PALETTE.length]!,
                        },
                      ])
                    }
                    className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-indigo-300 hover:border-[#6366F1]/60"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Tambah</span>
                  </button>
                </div>
                <div className="space-y-1.5">
                  {rows.map((item, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[auto_1fr_64px_auto] items-center gap-1.5 rounded border border-[#242938] bg-[#090B10] p-1.5"
                    >
                      {field.withColor !== false ? (
                        <input
                          type="color"
                          aria-label={`Warna data ${idx + 1}`}
                          value={item.color || '#6366F1'}
                          onChange={(e) =>
                            updateField(
                              field.key,
                              rows.map((r, ri) => (ri === idx ? { ...r, color: e.target.value } : r))
                            )
                          }
                          className="h-6 w-6 cursor-pointer rounded border border-[#242938] bg-[#090B10]"
                        />
                      ) : (
                        <span className="px-1 font-mono text-[10px] text-slate-500">
                          {idx + 1}
                        </span>
                      )}
                      <input
                        type="text"
                        value={item.label}
                        placeholder="Label"
                        onChange={(e) =>
                          updateField(
                            field.key,
                            rows.map((r, ri) => (ri === idx ? { ...r, label: e.target.value } : r))
                          )
                        }
                        className="min-w-0 rounded border border-[#242938] bg-[#11141C] px-1.5 py-1 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
                      />
                      <input
                        type="number"
                        step="any"
                        value={item.value}
                        onChange={(e) =>
                          updateField(
                            field.key,
                            rows.map((r, ri) =>
                              ri === idx ? { ...r, value: parseFloat(e.target.value) || 0 } : r
                            )
                          )
                        }
                        className="min-w-0 rounded border border-[#242938] bg-[#11141C] px-1.5 py-1 font-mono text-[11px] tabular-nums text-slate-100 focus:border-[#6366F1] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={rows.length <= 1}
                        onClick={() =>
                          updateField(
                            field.key,
                            rows.filter((_, ri) => ri !== idx)
                          )
                        }
                        aria-label={`Hapus baris ${idx + 1}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-rose-950/60 hover:text-rose-300 disabled:opacity-30"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          }

          if (field.type === 'steps') {
            const rows: TimelineStepItem[] = Array.isArray(val) ? val : [];
            return (
              <div key={field.key} className="space-y-1.5 border-t border-[#242938] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-300">{field.label}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateField(field.key, [
                        ...rows,
                        { tag: `Tahap ${rows.length + 1}`, title: 'Deskripsi' },
                      ])
                    }
                    className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-indigo-300 hover:border-[#6366F1]/60"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Tambah</span>
                  </button>
                </div>
                <div className="space-y-1.5">
                  {rows.map((item, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[72px_1fr_auto] items-center gap-1.5 rounded border border-[#242938] bg-[#090B10] p-1.5"
                    >
                      <input
                        type="text"
                        value={item.tag}
                        placeholder="Tag"
                        onChange={(e) =>
                          updateField(
                            field.key,
                            rows.map((r, ri) => (ri === idx ? { ...r, tag: e.target.value } : r))
                          )
                        }
                        className="min-w-0 rounded border border-[#242938] bg-[#11141C] px-1.5 py-1 font-mono text-[10px] text-indigo-200 focus:border-[#6366F1] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={item.title}
                        placeholder="Judul tahap"
                        onChange={(e) =>
                          updateField(
                            field.key,
                            rows.map((r, ri) => (ri === idx ? { ...r, title: e.target.value } : r))
                          )
                        }
                        className="min-w-0 rounded border border-[#242938] bg-[#11141C] px-1.5 py-1 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={rows.length <= 1}
                        onClick={() =>
                          updateField(
                            field.key,
                            rows.filter((_, ri) => ri !== idx)
                          )
                        }
                        aria-label={`Hapus tahap ${idx + 1}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-rose-950/60 hover:text-rose-300 disabled:opacity-30"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          }

          if (field.type === 'checklist') {
            const rows: ChecklistItem[] = Array.isArray(val) ? val : [];
            return (
              <div key={field.key} className="space-y-1.5 border-t border-[#242938] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-300">{field.label}</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateField(field.key, [
                        ...rows,
                        { text: `Poin ${rows.length + 1}`, checked: true },
                      ])
                    }
                    className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-indigo-300 hover:border-[#6366F1]/60"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Tambah</span>
                  </button>
                </div>
                <div className="space-y-1.5">
                  {rows.map((item, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[auto_1fr_auto] items-center gap-1.5 rounded border border-[#242938] bg-[#090B10] p-1.5"
                    >
                      <input
                        type="checkbox"
                        aria-label={`Centang poin ${idx + 1}`}
                        checked={Boolean(item.checked)}
                        onChange={(e) =>
                          updateField(
                            field.key,
                            rows.map((r, ri) =>
                              ri === idx ? { ...r, checked: e.target.checked } : r
                            )
                          )
                        }
                        className="accent-[#10B981]"
                      />
                      <input
                        type="text"
                        value={item.text}
                        placeholder="Teks poin"
                        onChange={(e) =>
                          updateField(
                            field.key,
                            rows.map((r, ri) => (ri === idx ? { ...r, text: e.target.value } : r))
                          )
                        }
                        className="min-w-0 rounded border border-[#242938] bg-[#11141C] px-1.5 py-1 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={rows.length <= 1}
                        onClick={() =>
                          updateField(
                            field.key,
                            rows.filter((_, ri) => ri !== idx)
                          )
                        }
                        aria-label={`Hapus poin ${idx + 1}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-rose-950/60 hover:text-rose-300 disabled:opacity-30"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          }

          if (field.type === 'string-list') {
            const rows: string[] = Array.isArray(val) ? val : [];
            return (
              <div key={field.key} className="space-y-1.5 border-t border-[#242938] pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-300">{field.label}</span>
                  <button
                    type="button"
                    onClick={() => updateField(field.key, [...rows, `Poin ${rows.length + 1}`])}
                    className="inline-flex h-6 items-center gap-1 rounded border border-[#242938] bg-[#181C27] px-2 text-[10px] font-medium text-indigo-300 hover:border-[#6366F1]/60"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Tambah</span>
                  </button>
                </div>
                <div className="space-y-1">
                  {rows.map((txt, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[1fr_auto] items-center gap-1.5 rounded border border-[#242938] bg-[#090B10] p-1"
                    >
                      <input
                        type="text"
                        value={txt}
                        onChange={(e) =>
                          updateField(
                            field.key,
                            rows.map((r, ri) => (ri === idx ? e.target.value : r))
                          )
                        }
                        className="min-w-0 rounded border border-[#242938] bg-[#11141C] px-1.5 py-1 text-[11px] text-slate-100 focus:border-[#6366F1] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={rows.length <= 1}
                        onClick={() =>
                          updateField(
                            field.key,
                            rows.filter((_, ri) => ri !== idx)
                          )
                        }
                        aria-label={`Hapus item ${idx + 1}`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-rose-950/60 hover:text-rose-300 disabled:opacity-30"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          }

          return null;
        })}
      </div>
    </InspectorSection>
  );
}
