import type { ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

interface InspectorSectionProps {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}

/** Bagian properti rata (single-elevation) dengan header dan aksi opsional yang konsisten. */
export function InspectorSection({
  title,
  description,
  action,
  children,
}: InspectorSectionProps) {
  return (
    <section className="space-y-3 rounded border border-[#242938] bg-[#141824] p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[11px] font-semibold text-slate-200">{title}</h3>
          {description && (
            <p className="mt-0.5 text-[10px] leading-snug text-slate-500">{description}</p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

interface PropertySliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  decimals?: number;
  defaultValue?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/**
 * Kontrol numerik presisi untuk Inspector: label + input angka langsung + satuan + tombol reset + slider.
 * Memungkinkan pengisian angka presisi tanpa harus berjuang menggeser slider kecil.
 */
export function PropertySliderField({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  decimals = 0,
  defaultValue,
  disabled = false,
  onChange,
}: PropertySliderFieldProps) {
  const safeValue = Number.isFinite(value) ? value : 0;
  const clampedSlider = Math.min(max, Math.max(min, safeValue));
  const formatted = Number(safeValue.toFixed(decimals));
  const showReset =
    defaultValue !== undefined && Math.abs(safeValue - defaultValue) > Math.max(step / 4, 1e-4);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11px] text-slate-300">{label}</span>
        <div className="flex shrink-0 items-center gap-1">
          {showReset && !disabled && (
            <button
              type="button"
              onClick={() => onChange(defaultValue)}
              title={`Reset ke ${defaultValue}${unit}`}
              aria-label={`Reset ${label}`}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-500 transition-colors hover:bg-[#181C27] hover:text-indigo-300"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          )}
          <div className="flex items-center rounded border border-[#242938] bg-[#090B10] px-1.5 focus-within:border-[#6366F1]">
            <input
              type="number"
              min={min}
              max={max}
              step={step}
              disabled={disabled}
              value={formatted}
              onChange={(e) => {
                const parsed = parseFloat(e.target.value);
                if (!Number.isFinite(parsed)) return;
                onChange(Math.min(max, Math.max(min, parsed)));
              }}
              aria-label={label}
              className="h-5 w-12 bg-transparent text-right font-mono text-[11px] text-slate-100 tabular-nums focus:outline-none disabled:opacity-40"
            />
            {unit && (
              <span className="ml-0.5 select-none font-mono text-[10px] text-slate-500">
                {unit}
              </span>
            )}
          </div>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={clampedSlider}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="h-1.5 w-full cursor-pointer accent-[#6366F1] disabled:cursor-not-allowed disabled:opacity-40"
      />
    </div>
  );
}
