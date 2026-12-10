import { useState } from 'react';
import type { AtmosphereType } from '../../shared/comicTypes';
import {
  ATMOSPHERE_CATEGORIES,
  ATMOSPHERE_STYLE_OPTIONS,
  getAtmosphereMeta,
  normalizeAtmosphereIntensity,
  type AtmosphereStyleMeta,
} from '../../shared/atmosphere';
import { PropertySliderField } from './InspectorControls';

interface AtmosphereControlsProps {
  atmosphere: AtmosphereType;
  atmosphereIntensity?: number;
  onChangeAtmosphere: (next: AtmosphereType) => void;
  onChangeIntensity: (next: number) => void;
}

export function AtmosphereControls({
  atmosphere,
  atmosphereIntensity,
  onChangeAtmosphere,
  onChangeIntensity,
}: AtmosphereControlsProps) {
  const [category, setCategory] = useState<'all' | AtmosphereStyleMeta['category']>('all');
  const activeMeta = getAtmosphereMeta(atmosphere);
  const intensityPct = Math.round(normalizeAtmosphereIntensity(atmosphereIntensity, 1) * 100);

  const visibleStyles = ATMOSPHERE_STYLE_OPTIONS.filter(
    (item) => category === 'all' || item.category === category
  );

  return (
    <div className="space-y-2.5">
      <div>
        <label className="mb-1 block text-[11px] text-slate-400">
          Gaya Atmosfer Partikel
        </label>
        <select
          aria-label="Gaya Atmosfer Partikel"
          value={atmosphere}
          onChange={(e) => onChangeAtmosphere(e.target.value as AtmosphereType)}
          className="w-full rounded border border-[#242938] bg-[#090B10] px-2.5 py-1.5 text-xs text-slate-100 focus:border-[#6366F1] focus:outline-none"
        >
          <option value="none">Tanpa Partikel</option>
          {ATMOSPHERE_CATEGORIES.map((cat) => (
            <optgroup key={cat.id} label={cat.label}>
              {ATMOSPHERE_STYLE_OPTIONS.filter((opt) => opt.category === cat.id).map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setCategory('all')}
          className={`rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
            category === 'all'
              ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
              : 'border-[#242938] bg-[#090B10] text-slate-400 hover:text-slate-200'
          }`}
        >
          Semua ({ATMOSPHERE_STYLE_OPTIONS.length - 1})
        </button>
        {ATMOSPHERE_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategory(cat.id)}
            className={`rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
              category === cat.id
                ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-200'
                : 'border-[#242938] bg-[#090B10] text-slate-400 hover:text-slate-200'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="studio-scroll grid max-h-52 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
        {visibleStyles.map((item) => {
          const isSelected = atmosphere === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeAtmosphere(item.id)}
              title={item.description}
              className={`flex items-center gap-1.5 rounded border px-2 py-1.5 text-left transition-colors ${
                isSelected
                  ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-100'
                  : 'border-[#242938] bg-[#090B10] text-slate-300 hover:border-[#6366F1]/60 hover:bg-[#181C27]'
              }`}
            >
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-full border border-white/25"
                style={{
                  background: item.secondarySwatch
                    ? `linear-gradient(135deg, ${item.swatch} 50%, ${item.secondarySwatch} 50%)`
                    : item.swatch,
                }}
              />
              <span className="min-w-0 flex-1 truncate text-[10px] font-medium">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {atmosphere !== 'none' && (
        <div className="space-y-2 border-t border-[#242938] pt-2">
          <p className="text-[10px] leading-snug text-slate-400">{activeMeta.description}</p>
          <PropertySliderField
            label="Intensitas Partikel"
            value={intensityPct}
            min={10}
            max={250}
            step={5}
            unit="%"
            defaultValue={100}
            onChange={(v) => onChangeIntensity(Math.round(v) / 100)}
          />
        </div>
      )}
    </div>
  );
}
