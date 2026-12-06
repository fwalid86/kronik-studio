let measureCanvas: HTMLCanvasElement | null = null;
let measureCtx: CanvasRenderingContext2D | null = null;

/** Measures text with the same font string the renderer uses, for subtitle wrapping. */
export function measureTextBrowser(text: string, fontCss: string): number {
  if (typeof document === 'undefined') return text.length * 8;
  if (!measureCanvas) {
    measureCanvas = document.createElement('canvas');
    measureCtx = measureCanvas.getContext('2d');
  }
  if (!measureCtx) return text.length * 8;
  measureCtx.font = fontCss;
  return measureCtx.measureText(text).width;
}
