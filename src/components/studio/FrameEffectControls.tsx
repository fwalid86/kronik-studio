import { Sparkles } from 'lucide-react';
import type { ObjectFrameEffectConfig, ObjectFrameEffectPreset } from '../../shared/comicTypes';
import {
  FRAME_EFFECT_PRESETS,
  getFrameEffectPresetMeta,
  resolveObjectFrameEffect,
} from '../../shared/frameEffects';
import { InspectorSection, PropertySliderField } from './InspectorControls';

interface FrameEffectControlsProps {
  value?: ObjectFrameEffectConfig;
  onChange: (next: ObjectFrameEffectConfig | undefined) => void;
}

export function FrameEffectControls({ value, onChange }: FrameEffectControlsProps) {
  const activePreset: ObjectFrameEffectPreset = value?.preset ?? 'none';
  const resolved = resolveObjectFrameEffect(value);
  const isActive = activePreset !== 'none';

  const handleSelectPreset = (preset: ObjectFrameEffectPreset) => {
    if (preset === 'none') {
      onChange(undefined);
      return;
    }
    const meta = getFrameEffectPresetMeta(preset);
    onChange({
      preset,
      intensity: value?.preset && value.preset !== 'none' ? resolved.intensity : 1,
      speed: meta.defaultSpeed,
      color: meta.defaultColor,
      secondaryColor: meta.defaultSecondaryColor,
      thickness: meta.defaultThickness,
    });
  };

  return (
    <InspectorSection
      title="Efek Frame Animasi"
      description={
        isActive
          ? getFrameEffectPresetMeta(activePreset).description
          : 'Tambahkan animasi api, cahaya, ombak, neon, listrik, atau aurora di tepi bingkai.'
      }
      action={
        <span className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300">
          <Sparkles className="h-3 w-3" />
          <span>{isActive ? 'Aktif' : 'Opsional'}</span>
        </span>
      }
    >
      <div className="grid grid-cols-2 gap-1.5">
        {FRAME_EFFECT_PRESETS.map((preset) => {
          const selected = activePreset === preset.preset;
          return (
            <button
              key={preset.preset}
              type="button"
              onClick={() => handleSelectPreset(preset.preset)}
              title={preset.description}
              className={`flex items-center gap-1.5 rounded border px-2 py-1.5 text-left text-[10px] font-medium transition-colors ${
                selected
                  ? 'border-[#6366F1] bg-[#6366F1]/20 text-indigo-100'
                  : 'border-[#242938] bg-[#090B10] text-slate-300 hover:border-slate-600 hover:text-white'
              }`}
            >
              <span
                aria-hidden="true"
                className="h-3 w-3 shrink-0 rounded-full border border-white/20"
                style={{
                  background:
                    preset.preset === 'none'
                      ? 'transparent'
                      : `linear-gradient(135deg, ${preset.defaultColor}, ${preset.defaultSecondaryColor})`,
                }}
              />
              <span className="min-w-0 truncate">{preset.label}</span>
            </button>
          );
        })}
      </div>

      {isActive && (
        <div className="space-y-2.5 border-t border-[#242938] pt-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Warna Utama</label>
              <input
                type="color"
                aria-label="Warna utama efek frame"
                value={resolved.color}
                onChange={(e) => onChange({ ...resolved, color: e.target.value })}
                className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#090B10]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Warna Sekunder</label>
              <input
                type="color"
                aria-label="Warna sekunder efek frame"
                value={resolved.secondaryColor}
                onChange={(e) => onChange({ ...resolved, secondaryColor: e.target.value })}
                className="h-8 w-full cursor-pointer rounded border border-[#242938] bg-[#090B10]"
              />
            </div>
          </div>

          <PropertySliderField
            label="Intensitas Efek"
            value={Math.round(resolved.intensity * 100)}
            min={20}
            max={200}
            step={5}
            unit="%"
            defaultValue={100}
            onChange={(v) => onChange({ ...resolved, intensity: v / 100 })}
          />
          <PropertySliderField
            label="Kecepatan Animasi"
            value={resolved.speed}
            min={0.2}
            max={3}
            step={0.1}
            decimals={1}
            unit="x"
            defaultValue={getFrameEffectPresetMeta(activePreset).defaultSpeed}
            onChange={(v) => onChange({ ...resolved, speed: v })}
          />
          <PropertySliderField
            label="Ketebalan Bingkai"
            value={resolved.thickness}
            min={2}
            max={36}
            step={1}
            unit="px"
            defaultValue={getFrameEffectPresetMeta(activePreset).defaultThickness}
            onChange={(v) => onChange({ ...resolved, thickness: v })}
          />
        </div>
      )}
    </InspectorSection>
  );
}
