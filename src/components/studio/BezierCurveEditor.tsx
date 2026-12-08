import { useCallback, useEffect, useRef, useState } from 'react';

interface BezierCurveEditorProps {
  value?: [number, number, number, number];
  onChange: (cp: [number, number, number, number]) => void;
}

const DEFAULT_CP: [number, number, number, number] = [0.42, 0, 0.58, 1];

const BEZIER_PRESETS: Array<{
  label: string;
  cp: [number, number, number, number];
}> = [
  { label: 'Smooth', cp: [0.42, 0, 0.58, 1] },
  { label: 'Snap', cp: [0.16, 1, 0.3, 1] },
  { label: 'Dramatis', cp: [0.76, 0, 0.24, 1] },
  { label: 'Overshoot', cp: [0.34, 1.35, 0.64, 1] },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function BezierCurveEditor({ value, onChange }: BezierCurveEditorProps) {
  const cp = value ?? DEFAULT_CP;
  const [x1, y1, x2, y2] = cp;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState<'p1' | 'p2' | null>(null);

  const updatePointFromClient = useCallback(
    (which: 'p1' | 'p2', clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      // viewBox is "-10 -25 120 150": x [0..100] maps to [10/120 .. 110/120],
      // y [0..100] maps to [25/150 .. 125/150] (inverted: y=0 at bottom 100, y=1 at top 0)
      const vbX = ((clientX - rect.left) / rect.width) * 120 - 10;
      const vbY = ((clientY - rect.top) / rect.height) * 150 - 25;

      const nx = Math.round(clamp(vbX / 100, 0, 1) * 100) / 100;
      const ny = Math.round(clamp(1 - vbY / 100, -0.25, 1.35) * 100) / 100;

      if (which === 'p1') {
        onChange([nx, ny, x2, y2]);
      } else {
        onChange([x1, y1, nx, ny]);
      }
    },
    [onChange, x1, y1, x2, y2]
  );

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (e: PointerEvent) => {
      updatePointFromClient(dragging, e.clientX, e.clientY);
    };
    const handleUp = () => setDragging(null);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [dragging, updatePointFromClient]);

  const p1x = clamp(x1, 0, 1) * 100;
  const p1y = (1 - clamp(y1, -0.25, 1.35)) * 100;
  const p2x = clamp(x2, 0, 1) * 100;
  const p2y = (1 - clamp(y2, -0.25, 1.35)) * 100;

  return (
    <div className="space-y-2 rounded border border-[#242938] bg-[#090B10] p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold text-slate-300">Kurva Bezier</span>
        <span className="font-mono text-[9px] tabular-nums text-sky-300">
          ({x1.toFixed(2)}, {y1.toFixed(2)}, {x2.toFixed(2)}, {y2.toFixed(2)})
        </span>
      </div>

      <div className="flex items-start gap-2.5">
        <svg
          ref={svgRef}
          viewBox="-10 -25 120 150"
          className="h-28 w-28 shrink-0 touch-none select-none rounded border border-[#242938] bg-[#11141C]"
        >
          {/* Reference box [0..100, 0..100] */}
          <rect
            x={0}
            y={0}
            width={100}
            height={100}
            fill="none"
            stroke="rgba(148,163,184,0.22)"
            strokeWidth={0.8}
          />
          <line
            x1={50}
            y1={0}
            x2={50}
            y2={100}
            stroke="rgba(148,163,184,0.12)"
            strokeWidth={0.7}
          />
          <line
            x1={0}
            y1={50}
            x2={100}
            y2={50}
            stroke="rgba(148,163,184,0.12)"
            strokeWidth={0.7}
          />
          {/* Linear guide */}
          <line
            x1={0}
            y1={100}
            x2={100}
            y2={0}
            stroke="rgba(148,163,184,0.25)"
            strokeDasharray="3 3"
            strokeWidth={1}
          />
          {/* Handle tangent lines */}
          <line
            x1={0}
            y1={100}
            x2={p1x}
            y2={p1y}
            stroke="#38BDF8"
            strokeOpacity={0.7}
            strokeWidth={1.3}
          />
          <line
            x1={100}
            y1={0}
            x2={p2x}
            y2={p2y}
            stroke="#818CF8"
            strokeOpacity={0.7}
            strokeWidth={1.3}
          />
          {/* Bezier Curve */}
          <path
            d={`M 0 100 C ${p1x} ${p1y}, ${p2x} ${p2y}, 100 0`}
            fill="none"
            stroke="#F8FAFC"
            strokeWidth={2.4}
            strokeLinecap="round"
          />
          {/* Endpoints */}
          <circle cx={0} cy={100} r={2.8} fill="#64748B" />
          <circle cx={100} cy={0} r={2.8} fill="#64748B" />
          {/* Control Handle P1 */}
          <circle
            cx={p1x}
            cy={p1y}
            r={5.5}
            fill="#38BDF8"
            stroke="#090B10"
            strokeWidth={1.5}
            className="cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragging('p1');
            }}
          />
          {/* Control Handle P2 */}
          <circle
            cx={p2x}
            cy={p2y}
            r={5.5}
            fill="#818CF8"
            stroke="#090B10"
            strokeWidth={1.5}
            className="cursor-grab active:cursor-grabbing"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragging('p2');
            }}
          />
        </svg>

        <div className="grid min-w-0 flex-1 grid-cols-1 gap-1">
          {BEZIER_PRESETS.map((preset) => {
            const isMatch =
              Math.abs(preset.cp[0] - x1) < 0.02 &&
              Math.abs(preset.cp[1] - y1) < 0.02 &&
              Math.abs(preset.cp[2] - x2) < 0.02 &&
              Math.abs(preset.cp[3] - y2) < 0.02;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChange(preset.cp)}
                className={`rounded border px-2 py-1 text-left text-[10px] font-medium transition-colors ${
                  isMatch
                    ? 'border-sky-400/60 bg-sky-500/20 text-sky-100'
                    : 'border-[#242938] bg-[#181C27] text-slate-300 hover:border-slate-600'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
