import type { SceneShapeKind, SceneShapeOverlay } from './comicTypes.ts';
import { hexToRgba, roundedRectPath } from './subtitleLayout.ts';

export type ShapePresetCategoryId = 'basic' | 'kpi' | 'charts' | 'structure' | 'callout';

export interface ShapePresetCategoryMeta {
  id: ShapePresetCategoryId;
  label: string;
}

export const SHAPE_PRESET_CATEGORIES: ShapePresetCategoryMeta[] = [
  { id: 'kpi', label: 'Angka & KPI' },
  { id: 'charts', label: 'Diagram & Grafik' },
  { id: 'structure', label: 'Alur & Struktur' },
  { id: 'callout', label: 'Callout & Simbol' },
  { id: 'basic', label: 'Bentuk Dasar' },
];

export interface ChartSeriesItem {
  label: string;
  value: number;
  color: string;
}

export interface TimelineStepItem {
  tag: string;
  title: string;
}

export interface ChecklistItem {
  text: string;
  checked: boolean;
}

export type ShapeCustomPropertyField =
  | {
      key: string;
      label: string;
      type: 'text' | 'textarea';
      placeholder?: string;
    }
  | {
      key: string;
      label: string;
      type: 'number';
      min?: number;
      max?: number;
      step?: number;
      unit?: string;
    }
  | {
      key: string;
      label: string;
      type: 'color';
    }
  | {
      key: string;
      label: string;
      type: 'boolean';
    }
  | {
      key: string;
      label: string;
      type: 'select';
      options: Array<{ value: string; label: string }>;
    }
  | {
      key: string;
      label: string;
      type: 'series';
      withColor?: boolean;
    }
  | {
      key: string;
      label: string;
      type: 'steps';
    }
  | {
      key: string;
      label: string;
      type: 'checklist';
    }
  | {
      key: string;
      label: string;
      type: 'string-list';
    };

export interface PresentationShapePresetMeta {
  kind: SceneShapeKind;
  label: string;
  category: ShapePresetCategoryId;
  description: string;
  defaultWidthPct: number;
  defaultHeightPct: number;
  defaultFillColor: string;
  defaultFillOpacity: number;
  defaultStrokeColor: string;
  defaultStrokeWidth: number;
  defaultBorderRadius: number;
  defaultCustomProps: Record<string, any>;
  fields: ShapeCustomPropertyField[];
}

export const PRESENTATION_SHAPE_PRESETS: PresentationShapePresetMeta[] = [
  // ======================== BENTUK DASAR (4) ========================
  {
    kind: 'rectangle',
    label: 'Kotak / Kartu',
    category: 'basic',
    description: 'Kotak serbaguna untuk panel latar dan pembatas.',
    defaultWidthPct: 32,
    defaultHeightPct: 22,
    defaultFillColor: '#4F46E5',
    defaultFillOpacity: 0.9,
    defaultStrokeColor: '#0F172A',
    defaultStrokeWidth: 0,
    defaultBorderRadius: 16,
    defaultCustomProps: {},
    fields: [],
  },
  {
    kind: 'ellipse',
    label: 'Elips / Lingkaran',
    category: 'basic',
    description: 'Lingkaran atau elips dekoratif.',
    defaultWidthPct: 24,
    defaultHeightPct: 24,
    defaultFillColor: '#6366F1',
    defaultFillOpacity: 0.9,
    defaultStrokeColor: '#0F172A',
    defaultStrokeWidth: 0,
    defaultBorderRadius: 0,
    defaultCustomProps: {},
    fields: [],
  },
  {
    kind: 'triangle',
    label: 'Segitiga',
    category: 'basic',
    description: 'Bentuk segitiga vektor tajam.',
    defaultWidthPct: 24,
    defaultHeightPct: 24,
    defaultFillColor: '#F59E0B',
    defaultFillOpacity: 0.9,
    defaultStrokeColor: '#0F172A',
    defaultStrokeWidth: 0,
    defaultBorderRadius: 0,
    defaultCustomProps: {},
    fields: [],
  },
  {
    kind: 'line',
    label: 'Garis',
    category: 'basic',
    description: 'Garis horizontal/miring tipis atau putus-putus.',
    defaultWidthPct: 40,
    defaultHeightPct: 4,
    defaultFillColor: '#E2E8F0',
    defaultFillOpacity: 0,
    defaultStrokeColor: '#E2E8F0',
    defaultStrokeWidth: 4,
    defaultBorderRadius: 0,
    defaultCustomProps: {},
    fields: [],
  },

  // ======================== ANGKA & KPI (5) ========================
  {
    kind: 'counter',
    label: 'Counter Animasi',
    category: 'kpi',
    description: 'Angka menghitung naik otomatis secara mulus.',
    defaultWidthPct: 34,
    defaultHeightPct: 24,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#6366F1',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'TOTAL PENGGUNA',
      startValue: 0,
      endValue: 1250,
      prefix: '',
      suffix: '+',
      decimals: 0,
      subtitle: 'Pertumbuhan Kuartal Ini',
      accentColor: '#38BDF8',
      textColor: '#F8FAFC',
      animateDurationSec: 1.6,
    },
    fields: [
      { key: 'title', label: 'Judul Metrik', type: 'text' },
      { key: 'startValue', label: 'Angka Awal', type: 'number', min: -1000000, max: 10000000, step: 1 },
      { key: 'endValue', label: 'Angka Akhir', type: 'number', min: -1000000, max: 10000000, step: 1 },
      { key: 'prefix', label: 'Awalan (mis. Rp / $)', type: 'text' },
      { key: 'suffix', label: 'Akhiran (mis. % / + / M)', type: 'text' },
      { key: 'decimals', label: 'Digit Desimal', type: 'number', min: 0, max: 4, step: 1 },
      { key: 'subtitle', label: 'Sub-keterangan', type: 'text' },
      { key: 'accentColor', label: 'Warna Aksen', type: 'color' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Hitung', type: 'number', min: 0.2, max: 10, step: 0.1, unit: 's' },
    ],
  },
  {
    kind: 'kpi-card',
    label: 'Kartu KPI / Metrik',
    category: 'kpi',
    description: 'Kartu ringkasan angka bisnis dengan indikator tren naik/turun.',
    defaultWidthPct: 36,
    defaultHeightPct: 26,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'PENDAPATAN BERSIH',
      valueText: 'Rp 4,8 M',
      deltaText: '+28.4%',
      trend: 'up',
      caption: 'Dibanding kuartal sebelumnya',
      accentColor: '#10B981',
      textColor: '#F8FAFC',
      animateDurationSec: 0.8,
    },
    fields: [
      { key: 'title', label: 'Judul Kartu', type: 'text' },
      { key: 'valueText', label: 'Nilai Utama', type: 'text' },
      { key: 'deltaText', label: 'Perubahan / Delta', type: 'text' },
      {
        key: 'trend',
        label: 'Arah Tren',
        type: 'select',
        options: [
          { value: 'up', label: 'Naik (Hijau)' },
          { value: 'down', label: 'Turun (Merah)' },
          { value: 'neutral', label: 'Netral' },
        ],
      },
      { key: 'caption', label: 'Catatan Bawah', type: 'text' },
      { key: 'accentColor', label: 'Warna Aksen', type: 'color' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Animasi', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
    ],
  },
  {
    kind: 'progress-bar',
    label: 'Progress Bar',
    category: 'kpi',
    description: 'Bilah kemajuan horizontal yang terisi secara animasi.',
    defaultWidthPct: 48,
    defaultHeightPct: 16,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.9,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 16,
    defaultCustomProps: {
      label: 'Target Tercapai',
      value: 78,
      maxValue: 100,
      unit: '%',
      showPercentage: true,
      accentColor: '#6366F1',
      trackColor: '#1E293B',
      textColor: '#F8FAFC',
      animateDurationSec: 1.2,
    },
    fields: [
      { key: 'label', label: 'Label Progress', type: 'text' },
      { key: 'value', label: 'Nilai Saat Ini', type: 'number', min: 0, max: 100000, step: 1 },
      { key: 'maxValue', label: 'Nilai Maksimum', type: 'number', min: 1, max: 100000, step: 1 },
      { key: 'unit', label: 'Satuan', type: 'text' },
      { key: 'showPercentage', label: 'Tampilkan Angka', type: 'boolean' },
      { key: 'accentColor', label: 'Warna Isi Bilah', type: 'color' },
      { key: 'trackColor', label: 'Warna Jalur Dasar', type: 'color' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Isi', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
    ],
  },
  {
    kind: 'radial-gauge',
    label: 'Gauge / Speedometer',
    category: 'kpi',
    description: 'Meteran busur melingkar dengan angka target & animasi jarum/busur.',
    defaultWidthPct: 32,
    defaultHeightPct: 36,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 20,
    defaultCustomProps: {
      label: 'Skor Performa',
      value: 84,
      minValue: 0,
      maxValue: 100,
      unit: '%',
      accentColor: '#38BDF8',
      trackColor: '#1E293B',
      textColor: '#F8FAFC',
      animateDurationSec: 1.3,
    },
    fields: [
      { key: 'label', label: 'Label Gauge', type: 'text' },
      { key: 'value', label: 'Nilai', type: 'number', min: 0, max: 10000, step: 1 },
      { key: 'minValue', label: 'Minimum', type: 'number', min: -1000, max: 1000, step: 1 },
      { key: 'maxValue', label: 'Maksimum', type: 'number', min: 1, max: 10000, step: 1 },
      { key: 'unit', label: 'Satuan', type: 'text' },
      { key: 'accentColor', label: 'Warna Busur', type: 'color' },
      { key: 'trackColor', label: 'Warna Trek', type: 'color' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Animasi', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
    ],
  },
  {
    kind: 'stat-pill',
    label: 'Pill Statistik',
    category: 'kpi',
    description: 'Lencana kapsul ringkas untuk angka kunci atau highlight fakta.',
    defaultWidthPct: 38,
    defaultHeightPct: 12,
    defaultFillColor: '#1E1B4B',
    defaultFillOpacity: 0.95,
    defaultStrokeColor: '#6366F1',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 99,
    defaultCustomProps: {
      badgeText: 'FAKTA #1',
      valueText: '3.2x Lebih Cepat',
      accentColor: '#6366F1',
      textColor: '#F8FAFC',
    },
    fields: [
      { key: 'badgeText', label: 'Tag Kiri', type: 'text' },
      { key: 'valueText', label: 'Teks Statistik', type: 'text' },
      { key: 'accentColor', label: 'Warna Tag', type: 'color' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
    ],
  },

  // ======================== DIAGRAM & GRAFIK (9) ========================
  {
    kind: 'bar-chart',
    label: 'Diagram Batang',
    category: 'charts',
    description: 'Grafik batang vertikal dengan warna & label per kategori.',
    defaultWidthPct: 50,
    defaultHeightPct: 44,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Pertumbuhan Tahunan',
      showValues: true,
      showGrid: true,
      textColor: '#F8FAFC',
      animateDurationSec: 1.1,
      items: [
        { label: 'Q1', value: 38, color: '#6366F1' },
        { label: 'Q2', value: 56, color: '#38BDF8' },
        { label: 'Q3', value: 74, color: '#34D399' },
        { label: 'Q4', value: 92, color: '#F59E0B' },
      ],
    },
    fields: [
      { key: 'title', label: 'Judul Grafik', type: 'text' },
      { key: 'showValues', label: 'Tampilkan Angka', type: 'boolean' },
      { key: 'showGrid', label: 'Tampilkan Garis Grid', type: 'boolean' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Animasi', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
      { key: 'items', label: 'Data Batang', type: 'series', withColor: true },
    ],
  },
  {
    kind: 'hbar-chart',
    label: 'Batang Horizontal',
    category: 'charts',
    description: 'Peringkat atau perbandingan kategori ke kanan.',
    defaultWidthPct: 50,
    defaultHeightPct: 42,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Peringkat Pasar',
      showValues: true,
      textColor: '#F8FAFC',
      animateDurationSec: 1.1,
      items: [
        { label: 'Produk A', value: 88, color: '#38BDF8' },
        { label: 'Produk B', value: 64, color: '#6366F1' },
        { label: 'Produk C', value: 49, color: '#A855F7' },
        { label: 'Produk D', value: 31, color: '#F59E0B' },
      ],
    },
    fields: [
      { key: 'title', label: 'Judul Grafik', type: 'text' },
      { key: 'showValues', label: 'Tampilkan Angka', type: 'boolean' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Animasi', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
      { key: 'items', label: 'Data Kategori', type: 'series', withColor: true },
    ],
  },
  {
    kind: 'line-chart',
    label: 'Grafik Garis',
    category: 'charts',
    description: 'Tren kurva garis dari titik ke titik dengan animasi gambar.',
    defaultWidthPct: 52,
    defaultHeightPct: 42,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Tren Kenaikan',
      showPoints: true,
      showGrid: true,
      accentColor: '#38BDF8',
      textColor: '#F8FAFC',
      animateDurationSec: 1.2,
      items: [
        { label: 'Jan', value: 24, color: '#38BDF8' },
        { label: 'Feb', value: 42, color: '#38BDF8' },
        { label: 'Mar', value: 37, color: '#38BDF8' },
        { label: 'Apr', value: 68, color: '#38BDF8' },
        { label: 'Mei', value: 94, color: '#38BDF8' },
      ],
    },
    fields: [
      { key: 'title', label: 'Judul Grafik', type: 'text' },
      { key: 'showPoints', label: 'Tampilkan Titik Data', type: 'boolean' },
      { key: 'showGrid', label: 'Tampilkan Grid', type: 'boolean' },
      { key: 'accentColor', label: 'Warna Garis', type: 'color' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Gambar', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
      { key: 'items', label: 'Titik Data', type: 'series', withColor: false },
    ],
  },
  {
    kind: 'area-chart',
    label: 'Grafik Area',
    category: 'charts',
    description: 'Grafik tren garis dengan arsiran gradien area di bawah kurva.',
    defaultWidthPct: 52,
    defaultHeightPct: 42,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Volume Transaksi',
      showGrid: true,
      accentColor: '#10B981',
      textColor: '#F8FAFC',
      animateDurationSec: 1.2,
      items: [
        { label: '2021', value: 20, color: '#10B981' },
        { label: '2022', value: 46, color: '#10B981' },
        { label: '2023', value: 62, color: '#10B981' },
        { label: '2024', value: 85, color: '#10B981' },
        { label: '2025', value: 112, color: '#10B981' },
      ],
    },
    fields: [
      { key: 'title', label: 'Judul Grafik', type: 'text' },
      { key: 'showGrid', label: 'Tampilkan Grid', type: 'boolean' },
      { key: 'accentColor', label: 'Warna Area', type: 'color' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Gambar', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
      { key: 'items', label: 'Titik Data', type: 'series', withColor: false },
    ],
  },
  {
    kind: 'pie-chart',
    label: 'Diagram Lingkar (Pie)',
    category: 'charts',
    description: 'Diagram lingkaran proporsi segmen dengan legenda persentase.',
    defaultWidthPct: 48,
    defaultHeightPct: 44,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Distribusi Sumber',
      showLegend: true,
      showPercent: true,
      textColor: '#F8FAFC',
      animateDurationSec: 1.1,
      items: [
        { label: 'Organik', value: 45, color: '#6366F1' },
        { label: 'Sosial', value: 28, color: '#38BDF8' },
        { label: 'Referral', value: 17, color: '#34D399' },
        { label: 'Lainnya', value: 10, color: '#F59E0B' },
      ],
    },
    fields: [
      { key: 'title', label: 'Judul Diagram', type: 'text' },
      { key: 'showLegend', label: 'Tampilkan Legenda', type: 'boolean' },
      { key: 'showPercent', label: 'Tampilkan Persen', type: 'boolean' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Putar', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
      { key: 'items', label: 'Irisan Data', type: 'series', withColor: true },
    ],
  },
  {
    kind: 'donut-chart',
    label: 'Diagram Donut',
    category: 'charts',
    description: 'Diagram cincin dengan teks fokus di bagian tengah.',
    defaultWidthPct: 48,
    defaultHeightPct: 44,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Komposisi Anggaran',
      centerValue: '100%',
      centerLabel: 'Total',
      innerRatio: 0.58,
      showLegend: true,
      textColor: '#F8FAFC',
      animateDurationSec: 1.1,
      items: [
        { label: 'Produksi', value: 42, color: '#38BDF8' },
        { label: 'Pemasaran', value: 33, color: '#6366F1' },
        { label: 'Riset', value: 25, color: '#10B981' },
      ],
    },
    fields: [
      { key: 'title', label: 'Judul Diagram', type: 'text' },
      { key: 'centerValue', label: 'Angka Tengah', type: 'text' },
      { key: 'centerLabel', label: 'Label Tengah', type: 'text' },
      { key: 'innerRatio', label: 'Lubang Tengah (0.3–0.78)', type: 'number', min: 0.3, max: 0.78, step: 0.02 },
      { key: 'showLegend', label: 'Tampilkan Legenda', type: 'boolean' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Animasi', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
      { key: 'items', label: 'Irisan Data', type: 'series', withColor: true },
    ],
  },
  {
    kind: 'funnel-chart',
    label: 'Diagram Corong (Funnel)',
    category: 'charts',
    description: 'Corong konversi bertingkat dari atas ke bawah.',
    defaultWidthPct: 46,
    defaultHeightPct: 46,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Corong Konversi',
      textColor: '#F8FAFC',
      animateDurationSec: 1.1,
      items: [
        { label: 'Pengunjung', value: 1000, color: '#6366F1' },
        { label: 'Tertarik', value: 620, color: '#38BDF8' },
        { label: 'Uji Coba', value: 310, color: '#14B8A6' },
        { label: 'Pelanggan', value: 145, color: '#F59E0B' },
      ],
    },
    fields: [
      { key: 'title', label: 'Judul Corong', type: 'text' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Animasi', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
      { key: 'items', label: 'Tahap Corong', type: 'series', withColor: true },
    ],
  },
  {
    kind: 'pyramid-chart',
    label: 'Diagram Piramida',
    category: 'charts',
    description: 'Hierarki piramida bertingkat dari puncak hingga fondasi.',
    defaultWidthPct: 46,
    defaultHeightPct: 46,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Hierarki Strategi',
      textColor: '#F8FAFC',
      animateDurationSec: 1.0,
      items: [
        { label: 'Visi Utama', value: 25, color: '#F59E0B' },
        { label: 'Strategi Inti', value: 50, color: '#6366F1' },
        { label: 'Eksekusi Harian', value: 85, color: '#38BDF8' },
        { label: 'Fondasi Tim', value: 100, color: '#10B981' },
      ],
    },
    fields: [
      { key: 'title', label: 'Judul Piramida', type: 'text' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Animasi', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
      { key: 'items', label: 'Lapisan Piramida', type: 'series', withColor: true },
    ],
  },
  {
    kind: 'comparison-bars',
    label: 'Perbandingan A vs B',
    category: 'charts',
    description: 'Duel visual dua angka saling berhadapan.',
    defaultWidthPct: 50,
    defaultHeightPct: 26,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Perbandingan Skor',
      leftLabel: 'Metode Baru',
      leftValue: 86,
      leftColor: '#38BDF8',
      rightLabel: 'Metode Lama',
      rightValue: 44,
      rightColor: '#F43F5E',
      unit: '%',
      textColor: '#F8FAFC',
      animateDurationSec: 1.0,
    },
    fields: [
      { key: 'title', label: 'Judul Perbandingan', type: 'text' },
      { key: 'leftLabel', label: 'Label Kiri', type: 'text' },
      { key: 'leftValue', label: 'Nilai Kiri', type: 'number', min: 0, max: 100000, step: 1 },
      { key: 'leftColor', label: 'Warna Kiri', type: 'color' },
      { key: 'rightLabel', label: 'Label Kanan', type: 'text' },
      { key: 'rightValue', label: 'Nilai Kanan', type: 'number', min: 0, max: 100000, step: 1 },
      { key: 'rightColor', label: 'Warna Kanan', type: 'color' },
      { key: 'unit', label: 'Satuan', type: 'text' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Animasi', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
    ],
  },

  // ======================== ALUR & STRUKTUR (4) ========================
  {
    kind: 'timeline-steps',
    label: 'Timeline / Alur Proses',
    category: 'structure',
    description: 'Langkah-langkah berurutan dengan simpul bernomor atau tahun.',
    defaultWidthPct: 68,
    defaultHeightPct: 26,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Tahapan Pelaksanaan',
      orientation: 'horizontal',
      accentColor: '#6366F1',
      textColor: '#F8FAFC',
      animateDurationSec: 1.2,
      steps: [
        { tag: '01', title: 'Riset Awal' },
        { tag: '02', title: 'Desain Konsep' },
        { tag: '03', title: 'Produksi' },
        { tag: '04', title: 'Peluncuran' },
      ],
    },
    fields: [
      { key: 'title', label: 'Judul Alur', type: 'text' },
      {
        key: 'orientation',
        label: 'Arah Alur',
        type: 'select',
        options: [
          { value: 'horizontal', label: 'Mendatar (Horizontal)' },
          { value: 'vertical', label: 'Menurun (Vertikal)' },
        ],
      },
      { key: 'accentColor', label: 'Warna Simpul', type: 'color' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Reveal', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
      { key: 'steps', label: 'Daftar Tahap', type: 'steps' },
    ],
  },
  {
    kind: 'venn-diagram',
    label: 'Diagram Venn',
    category: 'structure',
    description: 'Dua lingkaran beririsan untuk menjelaskan irisan konsep.',
    defaultWidthPct: 48,
    defaultHeightPct: 38,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.85,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Titik Temu Solusi',
      leftLabel: 'Desain',
      rightLabel: 'Teknologi',
      centerLabel: 'Inovasi',
      leftColor: '#6366F1',
      rightColor: '#38BDF8',
      textColor: '#F8FAFC',
      animateDurationSec: 0.9,
    },
    fields: [
      { key: 'title', label: 'Judul Diagram', type: 'text' },
      { key: 'leftLabel', label: 'Label Kiri', type: 'text' },
      { key: 'rightLabel', label: 'Label Kanan', type: 'text' },
      { key: 'centerLabel', label: 'Label Irisan Tengah', type: 'text' },
      { key: 'leftColor', label: 'Warna Kiri', type: 'color' },
      { key: 'rightColor', label: 'Warna Kanan', type: 'color' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Animasi', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
    ],
  },
  {
    kind: 'comparison-table',
    label: 'Tabel Pro vs Kontra',
    category: 'structure',
    description: 'Kartu dua kolom untuk membandingkan kelebihan dan kekurangan.',
    defaultWidthPct: 54,
    defaultHeightPct: 40,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.94,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      leftTitle: 'Kelebihan',
      rightTitle: 'Tantangan',
      leftColor: '#10B981',
      rightColor: '#F43F5E',
      textColor: '#F8FAFC',
      leftItems: ['Cepat diterapkan', 'Biaya operasional rendah', 'Skala fleksibel'],
      rightItems: ['Butuh pelatihan awal', 'Migrasi data bertahap', 'Integrasi sistem lama'],
    },
    fields: [
      { key: 'leftTitle', label: 'Judul Kolom Kiri', type: 'text' },
      { key: 'leftColor', label: 'Warna Kolom Kiri', type: 'color' },
      { key: 'leftItems', label: 'Daftar Poin Kiri', type: 'string-list' },
      { key: 'rightTitle', label: 'Judul Kolom Kanan', type: 'text' },
      { key: 'rightColor', label: 'Warna Kolom Kanan', type: 'color' },
      { key: 'rightItems', label: 'Daftar Poin Kanan', type: 'string-list' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
    ],
  },
  {
    kind: 'checklist-card',
    label: 'Kartu Checklist Poin',
    category: 'structure',
    description: 'Daftar poin utama atau tugas dengan tanda centang teranimasi.',
    defaultWidthPct: 42,
    defaultHeightPct: 38,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.93,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      title: 'Poin Kunci Presentasi',
      accentColor: '#10B981',
      textColor: '#F8FAFC',
      animateDurationSec: 1.0,
      checklist: [
        { text: 'Validasi kebutuhan pasar', checked: true },
        { text: 'Bangun purwarupa interaktif', checked: true },
        { text: 'Uji coba ke 100 pengguna', checked: false },
      ],
    },
    fields: [
      { key: 'title', label: 'Judul Daftar', type: 'text' },
      { key: 'accentColor', label: 'Warna Centang', type: 'color' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
      { key: 'animateDurationSec', label: 'Durasi Reveal', type: 'number', min: 0.2, max: 6, step: 0.1, unit: 's' },
      { key: 'checklist', label: 'Daftar Item', type: 'checklist' },
    ],
  },

  // ======================== CALLOUT, KUTIPAN, PANAH & SIMBOL (10) ========================
  {
    kind: 'speech-bubble',
    label: 'Balon Bicara',
    category: 'callout',
    description: 'Balon dialog komik atau komentar penunjuk tokoh.',
    defaultWidthPct: 36,
    defaultHeightPct: 24,
    defaultFillColor: '#F8FAFC',
    defaultFillOpacity: 0.96,
    defaultStrokeColor: '#0F172A',
    defaultStrokeWidth: 3,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      text: 'Poin penting yang perlu diperhatikan!',
      tailSide: 'bottom-left',
      textColor: '#0F172A',
    },
    fields: [
      { key: 'text', label: 'Isi Balon', type: 'textarea' },
      {
        key: 'tailSide',
        label: 'Arah Ekor Balon',
        type: 'select',
        options: [
          { value: 'bottom-left', label: 'Bawah Kiri' },
          { value: 'bottom-right', label: 'Bawah Kanan' },
          { value: 'top-left', label: 'Atas Kiri' },
          { value: 'top-right', label: 'Atas Kanan' },
        ],
      },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
    ],
  },
  {
    kind: 'quote-card',
    label: 'Kartu Kutipan',
    category: 'callout',
    description: 'Bingkai kutipan tokoh atau pernyataan penting.',
    defaultWidthPct: 48,
    defaultHeightPct: 28,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.92,
    defaultStrokeColor: '#334155',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 18,
    defaultCustomProps: {
      quote: 'Data yang baik bercerita jauh lebih kuat daripada seribu asumsi.',
      author: 'Catatan Redaksi',
      accentColor: '#F59E0B',
      textColor: '#F8FAFC',
    },
    fields: [
      { key: 'quote', label: 'Isi Kutipan', type: 'textarea' },
      { key: 'author', label: 'Sumber / Tokoh', type: 'text' },
      { key: 'accentColor', label: 'Warna Tanda Kutip', type: 'color' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
    ],
  },
  {
    kind: 'badge-ribbon',
    label: 'Pita Lencana / Banner',
    category: 'callout',
    description: 'Pita penanda bab, label kategori, atau sorotan khusus.',
    defaultWidthPct: 36,
    defaultHeightPct: 14,
    defaultFillColor: '#6366F1',
    defaultFillOpacity: 0.96,
    defaultStrokeColor: '#E0E7FF',
    defaultStrokeWidth: 0,
    defaultBorderRadius: 8,
    defaultCustomProps: {
      text: 'BAB 01 · RINGKASAN',
      subtext: '',
      textColor: '#FFFFFF',
    },
    fields: [
      { key: 'text', label: 'Teks Pita', type: 'text' },
      { key: 'subtext', label: 'Sub-teks (opsional)', type: 'text' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
    ],
  },
  {
    kind: 'arrow',
    label: 'Panah Tegas',
    category: 'callout',
    description: 'Anak panah tebal penunjuk arah atau alur.',
    defaultWidthPct: 26,
    defaultHeightPct: 12,
    defaultFillColor: '#F59E0B',
    defaultFillOpacity: 0.95,
    defaultStrokeColor: '#0F172A',
    defaultStrokeWidth: 0,
    defaultBorderRadius: 4,
    defaultCustomProps: {
      direction: 'right',
      headSize: 0.36,
    },
    fields: [
      {
        key: 'direction',
        label: 'Arah Panah',
        type: 'select',
        options: [
          { value: 'right', label: 'Kanan →' },
          { value: 'left', label: 'Kiri ←' },
          { value: 'up', label: 'Atas ↑' },
          { value: 'down', label: 'Bawah ↓' },
        ],
      },
      { key: 'headSize', label: 'Ukuran Kepala Panah', type: 'number', min: 0.18, max: 0.65, step: 0.02 },
    ],
  },
  {
    kind: 'double-arrow',
    label: 'Panah Dua Arah',
    category: 'callout',
    description: 'Penghubung dua arah dengan label relasi opsional.',
    defaultWidthPct: 34,
    defaultHeightPct: 12,
    defaultFillColor: '#38BDF8',
    defaultFillOpacity: 0.95,
    defaultStrokeColor: '#0F172A',
    defaultStrokeWidth: 0,
    defaultBorderRadius: 4,
    defaultCustomProps: {
      orientation: 'horizontal',
      label: 'Saling Terhubung',
      textColor: '#F8FAFC',
    },
    fields: [
      {
        key: 'orientation',
        label: 'Orientasi',
        type: 'select',
        options: [
          { value: 'horizontal', label: 'Horizontal ↔' },
          { value: 'vertical', label: 'Vertikal ↕' },
        ],
      },
      { key: 'label', label: 'Label Tengah (opsional)', type: 'text' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
    ],
  },
  {
    kind: 'curved-arrow',
    label: 'Panah Melengkung',
    category: 'callout',
    description: 'Panah anotasi melengkung untuk menunjuk detail objek/foto.',
    defaultWidthPct: 24,
    defaultHeightPct: 18,
    defaultFillColor: '#FACC15',
    defaultFillOpacity: 0.95,
    defaultStrokeColor: '#FACC15',
    defaultStrokeWidth: 5,
    defaultBorderRadius: 0,
    defaultCustomProps: {
      curveDir: 'up',
      flipX: false,
    },
    fields: [
      {
        key: 'curveDir',
        label: 'Lengkungan',
        type: 'select',
        options: [
          { value: 'up', label: 'Melengkung ke Atas' },
          { value: 'down', label: 'Melengkung ke Bawah' },
        ],
      },
      { key: 'flipX', label: 'Balik Arah Kiri/Kanan', type: 'boolean' },
    ],
  },
  {
    kind: 'star',
    label: 'Bintang',
    category: 'callout',
    description: 'Bintang vektor dengan jumlah sudut & ketajaman dapat diatur.',
    defaultWidthPct: 20,
    defaultHeightPct: 24,
    defaultFillColor: '#FACC15',
    defaultFillOpacity: 0.95,
    defaultStrokeColor: '#CA8A04',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 0,
    defaultCustomProps: {
      points: 5,
      innerRatio: 0.45,
    },
    fields: [
      { key: 'points', label: 'Jumlah Sudut', type: 'number', min: 4, max: 14, step: 1 },
      { key: 'innerRatio', label: 'Rasio Dalam (0.2–0.8)', type: 'number', min: 0.2, max: 0.8, step: 0.05 },
    ],
  },
  {
    kind: 'hexagon',
    label: 'Heksagon (Segi Enam)',
    category: 'callout',
    description: 'Segi enam modern untuk ikon badge, node, dan diagram.',
    defaultWidthPct: 22,
    defaultHeightPct: 24,
    defaultFillColor: '#6366F1',
    defaultFillOpacity: 0.9,
    defaultStrokeColor: '#A5B4FC',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 0,
    defaultCustomProps: {
      label: '',
      textColor: '#FFFFFF',
    },
    fields: [
      { key: 'label', label: 'Teks Tengah (opsional)', type: 'text' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
    ],
  },
  {
    kind: 'diamond',
    label: 'Belah Ketupat',
    category: 'callout',
    description: 'Simbol keputusan flowchart atau aksen geometris.',
    defaultWidthPct: 22,
    defaultHeightPct: 24,
    defaultFillColor: '#EC4899',
    defaultFillOpacity: 0.9,
    defaultStrokeColor: '#FBCFE8',
    defaultStrokeWidth: 2,
    defaultBorderRadius: 0,
    defaultCustomProps: {
      label: '',
      textColor: '#FFFFFF',
    },
    fields: [
      { key: 'label', label: 'Teks Tengah (opsional)', type: 'text' },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
    ],
  },
  {
    kind: 'spotlight-box',
    label: 'Bingkai Sorotan (Bracket)',
    category: 'callout',
    description: 'Siku fokus bergaya dokumenter/teknologi untuk menyorot area penting.',
    defaultWidthPct: 38,
    defaultHeightPct: 32,
    defaultFillColor: '#0F172A',
    defaultFillOpacity: 0.15,
    defaultStrokeColor: '#38BDF8',
    defaultStrokeWidth: 4,
    defaultBorderRadius: 8,
    defaultCustomProps: {
      label: 'AREA FOKUS',
      cornerLen: 0.24,
      accentColor: '#38BDF8',
      textColor: '#E0F2FE',
    },
    fields: [
      { key: 'label', label: 'Tag Sudut', type: 'text' },
      { key: 'cornerLen', label: 'Panjang Siku (0.1–0.45)', type: 'number', min: 0.1, max: 0.45, step: 0.02 },
      { key: 'accentColor', label: 'Warna Siku', type: 'color' },
      { key: 'textColor', label: 'Warna Label', type: 'color' },
    ],
  },
  {
    kind: 'divider',
    label: 'Divider Ornamen',
    category: 'callout',
    description: 'Garis pemisah simetris dengan ornamen/judul bab di tengah.',
    defaultWidthPct: 58,
    defaultHeightPct: 8,
    defaultFillColor: '#F59E0B',
    defaultFillOpacity: 1,
    defaultStrokeColor: '#F59E0B',
    defaultStrokeWidth: 3,
    defaultBorderRadius: 0,
    defaultCustomProps: {
      label: 'BAGIAN UTAMA',
      ornament: 'diamond',
      textColor: '#F8FAFC',
    },
    fields: [
      { key: 'label', label: 'Teks Tengah (kosong = ornamen saja)', type: 'text' },
      {
        key: 'ornament',
        label: 'Bentuk Ornamen',
        type: 'select',
        options: [
          { value: 'diamond', label: 'Berlian ◆' },
          { value: 'dot', label: 'Titik ●' },
          { value: 'star', label: 'Bintang ★' },
        ],
      },
      { key: 'textColor', label: 'Warna Teks', type: 'color' },
    ],
  },
];

export function isBasicShapeKind(shape: SceneShapeKind | string): boolean {
  return shape === 'rectangle' || shape === 'ellipse' || shape === 'triangle' || shape === 'line';
}

export function isPresentationShapeKind(shape: SceneShapeKind | string): boolean {
  return !isBasicShapeKind(shape) && PRESENTATION_SHAPE_PRESETS.some((p) => p.kind === shape);
}

export function getPresentationShapePresetMeta(
  kind: SceneShapeKind | string
): PresentationShapePresetMeta {
  return (
    PRESENTATION_SHAPE_PRESETS.find((p) => p.kind === kind) ?? PRESENTATION_SHAPE_PRESETS[0]!
  );
}

export function resolveShapeCustomProps(shape: Pick<SceneShapeOverlay, 'shape' | 'customProps'>): Record<string, any> {
  const meta = getPresentationShapePresetMeta(shape.shape);
  return {
    ...meta.defaultCustomProps,
    ...(shape.customProps && typeof shape.customProps === 'object' ? shape.customProps : {}),
  };
}

export function getShapeCustomPropertySchema(kind: SceneShapeKind | string): ShapeCustomPropertyField[] {
  return getPresentationShapePresetMeta(kind).fields;
}

export function createShapeOverlayFromPreset(
  kind: SceneShapeKind,
  overrides: Partial<SceneShapeOverlay> = {}
): SceneShapeOverlay {
  const meta = getPresentationShapePresetMeta(kind);
  return {
    id: `shape-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: meta.label,
    shape: meta.kind,
    customProps: JSON.parse(JSON.stringify(meta.defaultCustomProps)),
    xPct: 50,
    yPct: 50,
    widthPct: meta.defaultWidthPct,
    heightPct: meta.defaultHeightPct,
    rotationDeg: 0,
    scale: 1,
    fillColor: meta.defaultFillColor,
    fillOpacity: meta.defaultFillOpacity,
    strokeColor: meta.defaultStrokeColor,
    strokeWidth: meta.defaultStrokeWidth,
    strokeOpacity: 1,
    borderRadius: meta.defaultBorderRadius,
    ...overrides,
  };
}

export function isAnimatedPresentationShape(shape: SceneShapeOverlay): boolean {
  return [
    'counter',
    'kpi-card',
    'progress-bar',
    'radial-gauge',
    'bar-chart',
    'hbar-chart',
    'line-chart',
    'area-chart',
    'pie-chart',
    'donut-chart',
    'funnel-chart',
    'pyramid-chart',
    'comparison-bars',
    'timeline-steps',
    'venn-diagram',
    'checklist-card',
  ].includes(shape.shape);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(x: number): number {
  const c = clamp(x, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function computeRevealProgress(
  shape: SceneShapeOverlay,
  props: Record<string, any>,
  localTimeSec: number
): number {
  const from = typeof shape.visibleFromSec === 'number' ? shape.visibleFromSec : 0;
  const elapsed = Math.max(0, localTimeSec - from);
  const animDur = clamp(Number(props.animateDurationSec ?? 1.0) || 1.0, 0.15, 10);
  // Jika playhead berada tepat di awal munculnya (t=0 saat mengedit), tampilkan progres penuh atau 100%?
  // Wait: jika user sedang mengedit di t=0 dengan counter 0->1250, jika t=0 persis maka counter akan menampakkan 0, padahal saat pause di t>0.1s langsung menghitung.
  // Agar preview di t=0 tetap terlihat informatif (tidak kosong di chart/bar), gunakan minimum 0.35 hanya jika tidak sedang bermain? Tidak—konsistensi dengan video export lebih penting!
  // Cukup biarkan 0 -> 1 dari visibleFromSec (dan saat tambah objek / klik, atau scrub sedikit maju akan terlihat animasi mulusnya!).
  return easeOutCubic(elapsed / animDur);
}

function drawWrappedTextCentered(
  ctx: any,
  text: string,
  cx: number,
  cy: number,
  maxWidth: number,
  lineHeight: number
): void {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return;
  const lines: string[] = [];
  let cur = words[0]!;
  for (let i = 1; i < words.length; i++) {
    const test = `${cur} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      cur = test;
    } else {
      lines.push(cur);
      cur = words[i]!;
    }
  }
  lines.push(cur);
  const totalH = lines.length * lineHeight;
  const startY = cy - totalH / 2 + lineHeight / 2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i]!, cx, startY + i * lineHeight);
  }
}

function formatNumber(n: number, decimals: number): string {
  const safeDec = Math.max(0, Math.min(4, Math.round(decimals)));
  try {
    return n.toLocaleString('id-ID', {
      minimumFractionDigits: safeDec,
      maximumFractionDigits: safeDec,
    });
  } catch {
    return n.toFixed(safeDec);
  }
}

function drawCardBackdrop(
  ctx: any,
  shape: SceneShapeOverlay,
  w: number,
  h: number,
  unit: number
): void {
  const fillAlpha = clamp(shape.fillOpacity ?? 0.92, 0, 1);
  const strokeAlpha = clamp(shape.strokeOpacity ?? 1, 0, 1);
  const rad = clamp((shape.borderRadius ?? 16) * unit, 0, Math.min(w, h) * 0.48);
  const sw = Math.max(0, (shape.strokeWidth ?? 0) * unit);

  if (fillAlpha > 0.005) {
    roundedRectPath(ctx, -w / 2, -h / 2, w, h, rad);
    ctx.fillStyle = hexToRgba(shape.fillColor || '#0F172A', fillAlpha);
    ctx.fill();
  }
  if (sw > 0 && strokeAlpha > 0.005) {
    roundedRectPath(ctx, -w / 2, -h / 2, w, h, rad);
    ctx.strokeStyle = hexToRgba(shape.strokeColor || '#334155', strokeAlpha);
    ctx.lineWidth = sw;
    ctx.stroke();
  }
}

const FONT_SANS = 'Inter, "Segoe UI", system-ui, -apple-system, sans-serif';
const FONT_MONO = '"JetBrains Mono", "Fira Code", ui-monospace, monospace';

/**
 * Merender shape presentasi secara deterministik pada Canvas2D yang berpusat di (0, 0)
 * dengan kotak ukuran width x height (dalam piksel kanvas lokal).
 */
export function drawPresentationShapeOnCanvas(
  rawCtx: unknown,
  shape: SceneShapeOverlay,
  width: number,
  height: number,
  localTimeSec: number,
  _sceneDurationSec = 6
): void {
  if (!(width > 2) || !(height > 2)) return;
  const ctx = rawCtx as any;
  const props = resolveShapeCustomProps(shape);
  const unit = Math.min(width, height) / 240;
  const pad = clamp((shape.padding ?? 0) * (Math.min(width, height) / 480), 0, Math.min(width, height) * 0.25);
  const iw = Math.max(8, width - pad * 2);
  const ih = Math.max(8, height - pad * 2);
  const prog = computeRevealProgress(shape, props, localTimeSec);

  const textCol = String(props.textColor || '#F8FAFC');
  const accentCol = String(props.accentColor || '#38BDF8');

  ctx.save();
  ctx.textBaseline = 'middle';

  switch (shape.shape) {
    case 'counter': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const title = String(props.title || '');
      const subtitle = String(props.subtitle || '');
      const startVal = Number(props.startValue ?? 0) || 0;
      const endVal = Number(props.endValue ?? 100) || 0;
      const decimals = Number(props.decimals ?? 0) || 0;
      const curVal = startVal + (endVal - startVal) * prog;
      const display = `${props.prefix ?? ''}${formatNumber(curVal, decimals)}${props.suffix ?? ''}`;

      // Accent top bar
      ctx.fillStyle = accentCol;
      roundedRectPath(ctx, -iw * 0.16, -ih * 0.38, iw * 0.32, Math.max(3, ih * 0.03), 3);
      ctx.fill();

      if (title) {
        ctx.fillStyle = hexToRgba(textCol, 0.72);
        ctx.font = `600 ${Math.max(8, Math.round(Math.min(ih * 0.12, iw * 0.085)))}px ${FONT_MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(title.toUpperCase(), 0, -ih * 0.22, iw * 0.88);
      }

      const numFontPx = Math.max(16, Math.min(ih * 0.42, iw * 0.22));
      ctx.fillStyle = textCol;
      ctx.font = `800 ${Math.round(numFontPx)}px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.fillText(display, 0, ih * 0.04, iw * 0.88);

      if (subtitle) {
        ctx.fillStyle = accentCol;
        ctx.font = `500 ${Math.max(8, Math.round(Math.min(ih * 0.11, iw * 0.075)))}px ${FONT_SANS}`;
        ctx.fillText(subtitle, 0, ih * 0.32, iw * 0.88);
      }
      break;
    }

    case 'kpi-card': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const trend = String(props.trend || 'up');
      const trendColor = trend === 'down' ? '#FB7185' : trend === 'neutral' ? '#94A3B8' : accentCol;
      const arrowSym = trend === 'down' ? '▼ ' : trend === 'neutral' ? '● ' : '▲ ';
      const leftX = -iw * 0.42;

      // Left accent stripe
      ctx.fillStyle = trendColor;
      roundedRectPath(ctx, -width * 0.46, -height * 0.34, Math.max(3, width * 0.022), height * 0.68, 4);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = hexToRgba(textCol, 0.68);
      ctx.font = `600 ${Math.max(9, Math.round(ih * 0.115))}px ${FONT_MONO}`;
      ctx.fillText(String(props.title || 'KPI').toUpperCase(), leftX, -ih * 0.28, iw * 0.82);

      const scaleReveal = 0.85 + 0.15 * prog;
      ctx.save();
      ctx.globalAlpha *= clamp(0.2 + 0.8 * prog, 0, 1);
      ctx.fillStyle = textCol;
      ctx.font = `800 ${Math.round(Math.max(15, ih * 0.3 * scaleReveal))}px ${FONT_SANS}`;
      ctx.fillText(String(props.valueText || '0'), leftX, 0, iw * 0.56);
      ctx.restore();

      // Trend pill badge on right
      const delta = `${arrowSym}${String(props.deltaText || '')}`.trim();
      if (delta) {
        const pillFont = Math.max(9, Math.round(ih * 0.125));
        ctx.font = `700 ${pillFont}px ${FONT_MONO}`;
        const dw = Math.min(iw * 0.34, ctx.measureText(delta).width + pillFont * 1.1);
        const dh = pillFont * 1.65;
        const px = iw * 0.44 - dw;
        const py = -dh / 2;
        ctx.fillStyle = hexToRgba(trendColor, 0.2);
        roundedRectPath(ctx, px, py, dw, dh, dh / 2);
        ctx.fill();
        ctx.fillStyle = trendColor;
        ctx.textAlign = 'center';
        ctx.fillText(delta, px + dw / 2, 0, dw * 0.9);
      }

      if (props.caption) {
        ctx.textAlign = 'left';
        ctx.fillStyle = hexToRgba(textCol, 0.58);
        ctx.font = `500 ${Math.max(8, Math.round(ih * 0.105))}px ${FONT_SANS}`;
        ctx.fillText(String(props.caption), leftX, ih * 0.3, iw * 0.84);
      }
      break;
    }

    case 'progress-bar': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const val = Math.max(0, Number(props.value ?? 75) || 0);
      const maxVal = Math.max(1, Number(props.maxValue ?? 100) || 100);
      const ratio = clamp(val / maxVal, 0, 1) * prog;
      const unitStr = String(props.unit ?? '%');
      const numShow = Math.round(val * prog);

      ctx.textAlign = 'left';
      ctx.fillStyle = textCol;
      ctx.font = `600 ${Math.max(10, Math.round(ih * 0.22))}px ${FONT_SANS}`;
      ctx.fillText(String(props.label || 'Progress'), -iw * 0.44, -ih * 0.22, iw * 0.62);

      if (props.showPercentage !== false) {
        ctx.textAlign = 'right';
        ctx.fillStyle = accentCol;
        ctx.font = `700 ${Math.max(10, Math.round(ih * 0.23))}px ${FONT_MONO}`;
        ctx.fillText(`${numShow}${unitStr}`, iw * 0.44, -ih * 0.22, iw * 0.28);
      }

      const barW = iw * 0.88;
      const barH = Math.max(8, ih * 0.24);
      const barX = -barW / 2;
      const barY = ih * 0.08;
      ctx.fillStyle = String(props.trackColor || '#1E293B');
      roundedRectPath(ctx, barX, barY, barW, barH, barH / 2);
      ctx.fill();

      if (ratio > 0.005) {
        ctx.fillStyle = accentCol;
        roundedRectPath(ctx, barX, barY, Math.max(barH, barW * ratio), barH, barH / 2);
        ctx.fill();
      }
      break;
    }

    case 'radial-gauge': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const minV = Number(props.minValue ?? 0) || 0;
      const maxV = Math.max(minV + 1, Number(props.maxValue ?? 100) || 100);
      const targetV = clamp(Number(props.value ?? 80) || 0, minV, maxV);
      const ratio = ((targetV - minV) / (maxV - minV)) * prog;
      const dispV = Math.round(minV + (targetV - minV) * prog);

      const radius = Math.min(iw, ih) * 0.34;
      const lineW = Math.max(6, radius * 0.22);
      const cy = ih * 0.04;
      const startAng = Math.PI * 0.78;
      const sweepTotal = Math.PI * 1.44;

      ctx.lineCap = 'round';
      ctx.lineWidth = lineW;
      ctx.strokeStyle = String(props.trackColor || '#1E293B');
      ctx.beginPath();
      ctx.arc(0, cy, radius, startAng, startAng + sweepTotal);
      ctx.stroke();

      if (ratio > 0.005) {
        ctx.strokeStyle = accentCol;
        ctx.beginPath();
        ctx.arc(0, cy, radius, startAng, startAng + sweepTotal * ratio);
        ctx.stroke();
      }

      ctx.textAlign = 'center';
      ctx.fillStyle = textCol;
      ctx.font = `800 ${Math.max(14, Math.round(radius * 0.56))}px ${FONT_SANS}`;
      ctx.fillText(`${dispV}${props.unit ?? '%'}`, 0, cy, radius * 1.48);

      if (props.label) {
        ctx.fillStyle = hexToRgba(textCol, 0.74);
        ctx.font = `600 ${Math.max(9, Math.round(ih * 0.1))}px ${FONT_SANS}`;
        ctx.fillText(String(props.label), 0, cy + radius * 0.92, iw * 0.85);
      }
      break;
    }

    case 'stat-pill': {
      const r = height / 2;
      roundedRectPath(ctx, -width / 2, -height / 2, width, height, r);
      ctx.fillStyle = hexToRgba(shape.fillColor || '#1E1B4B', clamp(shape.fillOpacity ?? 0.95, 0, 1));
      ctx.fill();
      if ((shape.strokeWidth ?? 0) > 0) {
        ctx.strokeStyle = hexToRgba(shape.strokeColor || accentCol, clamp(shape.strokeOpacity ?? 1, 0, 1));
        ctx.lineWidth = Math.max(1, shape.strokeWidth * unit);
        ctx.stroke();
      }

      const tag = String(props.badgeText || '').trim();
      const valText = String(props.valueText || '');
      const fPx = Math.max(10, Math.round(ih * 0.36));
      if (tag) {
        const tagW = Math.min(iw * 0.38, Math.max(iw * 0.2, tag.length * fPx * 0.58 + fPx * 1.1));
        const tagH = height * 0.72;
        const tx = -width * 0.47;
        roundedRectPath(ctx, tx, -tagH / 2, tagW, tagH, tagH / 2);
        ctx.fillStyle = accentCol;
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 ${Math.round(fPx * 0.78)}px ${FONT_MONO}`;
        ctx.textAlign = 'center';
        ctx.fillText(tag, tx + tagW / 2, 0, tagW * 0.88);

        ctx.fillStyle = textCol;
        ctx.font = `700 ${fPx}px ${FONT_SANS}`;
        ctx.textAlign = 'left';
        ctx.fillText(valText, tx + tagW + fPx * 0.7, 0, width * 0.9 - tagW);
      } else {
        ctx.fillStyle = textCol;
        ctx.font = `700 ${fPx}px ${FONT_SANS}`;
        ctx.textAlign = 'center';
        ctx.fillText(valText, 0, 0, iw * 0.9);
      }
      break;
    }

    case 'bar-chart': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const items: ChartSeriesItem[] = Array.isArray(props.items) ? props.items : [];
      const title = String(props.title || '');
      const topOffset = title ? ih * 0.16 : 0;
      if (title) {
        ctx.textAlign = 'left';
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.max(11, Math.round(ih * 0.09))}px ${FONT_SANS}`;
        ctx.fillText(title, -iw * 0.44, -ih * 0.4, iw * 0.88);
      }
      if (items.length === 0) break;
      const chartX = -iw * 0.42;
      const chartW = iw * 0.84;
      const chartTop = -ih * 0.3 + topOffset;
      const chartBot = ih * 0.32;
      const chartH = Math.max(20, chartBot - chartTop);
      const maxVal = Math.max(1, ...items.map((it) => Math.max(0, Number(it.value) || 0)));

      if (props.showGrid !== false) {
        ctx.strokeStyle = hexToRgba(textCol, 0.12);
        ctx.lineWidth = 1;
        for (let g = 0; g <= 3; g++) {
          const gy = chartBot - (chartH * g) / 3;
          ctx.beginPath();
          ctx.moveTo(chartX, gy);
          ctx.lineTo(chartX + chartW, gy);
          ctx.stroke();
        }
      }

      const slotW = chartW / items.length;
      const barW = Math.min(slotW * 0.62, 54 * unit + 20);
      items.forEach((it, idx) => {
        const val = Math.max(0, Number(it.value) || 0);
        const bh = (val / maxVal) * chartH * prog;
        const bx = chartX + slotW * (idx + 0.5) - barW / 2;
        const by = chartBot - bh;
        ctx.fillStyle = it.color || '#6366F1';
        roundedRectPath(ctx, bx, by, barW, Math.max(2, bh), Math.min(6, barW * 0.2));
        ctx.fill();

        if (props.showValues !== false) {
          ctx.textAlign = 'center';
          ctx.fillStyle = hexToRgba(textCol, 0.9);
          ctx.font = `700 ${Math.max(8, Math.round(ih * 0.065))}px ${FONT_MONO}`;
          ctx.fillText(String(Math.round(val * prog)), bx + barW / 2, by - ih * 0.045, slotW * 0.9);
        }
        ctx.textAlign = 'center';
        ctx.fillStyle = hexToRgba(textCol, 0.72);
        ctx.font = `600 ${Math.max(8, Math.round(ih * 0.068))}px ${FONT_SANS}`;
        ctx.fillText(String(it.label || ''), bx + barW / 2, chartBot + ih * 0.085, slotW * 0.92);
      });
      break;
    }

    case 'hbar-chart': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const items: ChartSeriesItem[] = Array.isArray(props.items) ? props.items : [];
      const title = String(props.title || '');
      const startY = title ? -ih * 0.25 : -ih * 0.36;
      if (title) {
        ctx.textAlign = 'left';
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.max(11, Math.round(ih * 0.09))}px ${FONT_SANS}`;
        ctx.fillText(title, -iw * 0.44, -ih * 0.4, iw * 0.88);
      }
      if (items.length === 0) break;
      const maxVal = Math.max(1, ...items.map((it) => Math.max(0, Number(it.value) || 0)));
      const availH = ih * 0.38 - startY;
      const rowH = availH / items.length;
      const labelW = iw * 0.26;
      const barStart = -iw * 0.44 + labelW;
      const barMaxW = iw * 0.52;

      items.forEach((it, idx) => {
        const cy = startY + rowH * (idx + 0.5);
        const val = Math.max(0, Number(it.value) || 0);
        const bw = (val / maxVal) * barMaxW * prog;
        const bh = Math.min(rowH * 0.54, 24);

        ctx.textAlign = 'left';
        ctx.fillStyle = hexToRgba(textCol, 0.85);
        ctx.font = `600 ${Math.max(9, Math.round(ih * 0.072))}px ${FONT_SANS}`;
        ctx.fillText(String(it.label || ''), -iw * 0.44, cy, labelW * 0.92);

        ctx.fillStyle = hexToRgba(textCol, 0.08);
        roundedRectPath(ctx, barStart, cy - bh / 2, barMaxW, bh, bh / 2);
        ctx.fill();

        if (bw > 1) {
          ctx.fillStyle = it.color || '#38BDF8';
          roundedRectPath(ctx, barStart, cy - bh / 2, Math.max(bh, bw), bh, bh / 2);
          ctx.fill();
        }

        if (props.showValues !== false) {
          ctx.textAlign = 'right';
          ctx.fillStyle = textCol;
          ctx.font = `700 ${Math.max(9, Math.round(ih * 0.072))}px ${FONT_MONO}`;
          ctx.fillText(String(Math.round(val * prog)), iw * 0.44, cy);
        }
      });
      break;
    }

    case 'line-chart':
    case 'area-chart': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const items: ChartSeriesItem[] = Array.isArray(props.items) ? props.items : [];
      const title = String(props.title || '');
      if (title) {
        ctx.textAlign = 'left';
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.max(11, Math.round(ih * 0.09))}px ${FONT_SANS}`;
        ctx.fillText(title, -iw * 0.44, -ih * 0.4, iw * 0.88);
      }
      if (items.length < 2) break;
      const chartX = -iw * 0.41;
      const chartW = iw * 0.82;
      const chartTop = -ih * 0.24;
      const chartBot = ih * 0.3;
      const chartH = Math.max(20, chartBot - chartTop);
      const vals = items.map((it) => Number(it.value) || 0);
      const maxVal = Math.max(1, ...vals);
      const minVal = Math.min(0, ...vals);
      const span = Math.max(1, maxVal - minVal);

      if (props.showGrid !== false) {
        ctx.strokeStyle = hexToRgba(textCol, 0.12);
        ctx.lineWidth = 1;
        for (let g = 0; g <= 3; g++) {
          const gy = chartBot - (chartH * g) / 3;
          ctx.beginPath();
          ctx.moveTo(chartX, gy);
          ctx.lineTo(chartX + chartW, gy);
          ctx.stroke();
        }
      }

      const pts = items.map((it, idx) => ({
        x: chartX + (chartW * idx) / (items.length - 1),
        y: chartBot - ((Number(it.value) || 0) - minVal) / span * chartH,
        label: it.label,
        val: Number(it.value) || 0,
      }));

      ctx.save();
      ctx.beginPath();
      ctx.rect(chartX - 10, chartTop - 20, (chartW + 20) * prog, chartH + 40);
      ctx.clip();

      if (shape.shape === 'area-chart') {
        const grad = ctx.createLinearGradient(0, chartTop, 0, chartBot);
        grad.addColorStop(0, hexToRgba(accentCol, 0.48));
        grad.addColorStop(1, hexToRgba(accentCol, 0.03));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(pts[0]!.x, chartBot);
        pts.forEach((p) => ctx.lineTo(p.x, p.y));
        ctx.lineTo(pts[pts.length - 1]!.x, chartBot);
        ctx.closePath();
        ctx.fill();
      }

      ctx.strokeStyle = accentCol;
      ctx.lineWidth = Math.max(2.5, Math.min(width, height) * 0.015);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      pts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();

      if (props.showPoints !== false) {
        const r = Math.max(3, Math.min(width, height) * 0.02);
        pts.forEach((p) => {
          ctx.fillStyle = '#0F172A';
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 1.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = accentCol;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
        });
      }
      ctx.restore();

      pts.forEach((p) => {
        ctx.textAlign = 'center';
        ctx.fillStyle = hexToRgba(textCol, 0.72);
        ctx.font = `600 ${Math.max(8, Math.round(ih * 0.068))}px ${FONT_SANS}`;
        ctx.fillText(String(p.label || ''), p.x, chartBot + ih * 0.09, chartW / items.length);
      });
      break;
    }

    case 'pie-chart':
    case 'donut-chart': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const items: ChartSeriesItem[] = Array.isArray(props.items) ? props.items : [];
      const title = String(props.title || '');
      if (title) {
        ctx.textAlign = 'left';
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.max(11, Math.round(ih * 0.09))}px ${FONT_SANS}`;
        ctx.fillText(title, -iw * 0.44, -ih * 0.4, iw * 0.88);
      }
      const total = items.reduce((acc, it) => acc + Math.max(0, Number(it.value) || 0), 0);
      if (!(total > 0)) break;

      const showLegend = props.showLegend !== false;
      const cx = showLegend ? -iw * 0.16 : 0;
      const cy = title ? ih * 0.06 : 0;
      const radius = Math.min(showLegend ? iw * 0.28 : iw * 0.38, ih * 0.34);
      const isDonut = shape.shape === 'donut-chart';
      const innerR = isDonut ? radius * clamp(Number(props.innerRatio ?? 0.58) || 0.58, 0.25, 0.8) : 0;
      const maxAngle = Math.PI * 2 * prog;

      let startA = -Math.PI / 2;
      for (const it of items) {
        const val = Math.max(0, Number(it.value) || 0);
        const slice = (val / total) * Math.PI * 2;
        const drawEnd = Math.min(startA + slice, -Math.PI / 2 + maxAngle);
        if (drawEnd > startA + 0.005) {
          ctx.fillStyle = it.color || '#6366F1';
          ctx.beginPath();
          if (isDonut) {
            ctx.arc(cx, cy, radius, startA, drawEnd);
            ctx.arc(cx, cy, innerR, drawEnd, startA, true);
          } else {
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, radius, startA, drawEnd);
          }
          ctx.closePath();
          ctx.fill();
        }
        startA += slice;
      }

      if (isDonut) {
        ctx.textAlign = 'center';
        ctx.fillStyle = textCol;
        ctx.font = `800 ${Math.max(11, Math.round(innerR * 0.55))}px ${FONT_SANS}`;
        ctx.fillText(String(props.centerValue ?? ''), cx, cy - innerR * 0.12, innerR * 1.7);
        if (props.centerLabel) {
          ctx.fillStyle = hexToRgba(textCol, 0.68);
          ctx.font = `600 ${Math.max(8, Math.round(innerR * 0.28))}px ${FONT_SANS}`;
          ctx.fillText(String(props.centerLabel), cx, cy + innerR * 0.28, innerR * 1.6);
        }
      }

      if (showLegend) {
        const lx = iw * 0.16;
        const rowStep = Math.min(ih * 0.16, (ih * 0.65) / Math.max(1, items.length));
        const ly0 = cy - ((items.length - 1) * rowStep) / 2;
        const fPx = Math.max(9, Math.round(ih * 0.072));
        items.forEach((it, idx) => {
          const ly = ly0 + idx * rowStep;
          const pct = Math.round(((Math.max(0, Number(it.value) || 0) / total) * 100));
          ctx.fillStyle = it.color || '#6366F1';
          roundedRectPath(ctx, lx, ly - fPx * 0.45, fPx * 0.9, fPx * 0.9, 3);
          ctx.fill();

          ctx.textAlign = 'left';
          ctx.fillStyle = hexToRgba(textCol, 0.9);
          ctx.font = `600 ${fPx}px ${FONT_SANS}`;
          const lbl = props.showPercent !== false ? `${it.label} (${pct}%)` : it.label;
          ctx.fillText(lbl, lx + fPx * 1.35, ly, iw * 0.28);
        });
      }
      break;
    }

    case 'funnel-chart':
    case 'pyramid-chart': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const items: ChartSeriesItem[] = Array.isArray(props.items) ? props.items : [];
      const title = String(props.title || '');
      if (title) {
        ctx.textAlign = 'left';
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.max(11, Math.round(ih * 0.09))}px ${FONT_SANS}`;
        ctx.fillText(title, -iw * 0.44, -ih * 0.4, iw * 0.88);
      }
      if (items.length === 0) break;

      const isPyramid = shape.shape === 'pyramid-chart';
      const topY = -ih * 0.28;
      const totalH = ih * 0.68;
      const gap = Math.max(3, totalH * 0.03);
      const rowH = (totalH - gap * (items.length - 1)) / items.length;
      const maxW = iw * 0.82;

      items.forEach((it, idx) => {
        const y0 = topY + idx * (rowH + gap);
        const y1 = y0 + rowH;
        const r0 = isPyramid ? (idx + 0.15) / items.length : 1 - (idx / items.length) * 0.65;
        const r1 = isPyramid ? (idx + 1) / items.length : 1 - ((idx + 1) / items.length) * 0.65;
        const w0 = maxW * clamp(r0, 0.12, 1) * prog;
        const w1 = maxW * clamp(r1, 0.12, 1) * prog;

        ctx.fillStyle = it.color || '#6366F1';
        ctx.beginPath();
        ctx.moveTo(-w0 / 2, y0);
        ctx.lineTo(w0 / 2, y0);
        ctx.lineTo(w1 / 2, y1);
        ctx.lineTo(-w1 / 2, y1);
        ctx.closePath();
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 ${Math.max(9, Math.round(rowH * 0.36))}px ${FONT_SANS}`;
        const label = isPyramid ? it.label : `${it.label} · ${it.value}`;
        ctx.fillText(label, 0, (y0 + y1) / 2, Math.max(w0, w1) * 0.88);
      });
      break;
    }

    case 'comparison-bars': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const title = String(props.title || '');
      if (title) {
        ctx.textAlign = 'center';
        ctx.fillStyle = hexToRgba(textCol, 0.8);
        ctx.font = `700 ${Math.max(10, Math.round(ih * 0.12))}px ${FONT_SANS}`;
        ctx.fillText(title, 0, -ih * 0.34, iw * 0.88);
      }
      const lVal = Math.max(0, Number(props.leftValue ?? 80) || 0);
      const rVal = Math.max(0, Number(props.rightValue ?? 40) || 0);
      const sum = Math.max(1, lVal + rVal);
      const lRatio = (lVal / sum) * prog;
      const rRatio = (rVal / sum) * prog;
      const barW = iw * 0.86;
      const barH = Math.max(14, ih * 0.24);
      const barY = -barH * 0.15;

      // Left bar
      ctx.fillStyle = String(props.leftColor || '#38BDF8');
      roundedRectPath(ctx, -barW / 2, barY, Math.max(8, barW * lRatio - 2), barH, 6);
      ctx.fill();

      // Right bar
      ctx.fillStyle = String(props.rightColor || '#F43F5E');
      const rW = Math.max(8, barW * rRatio - 2);
      roundedRectPath(ctx, barW / 2 - rW, barY, rW, barH, 6);
      ctx.fill();

      ctx.font = `700 ${Math.max(10, Math.round(ih * 0.14))}px ${FONT_SANS}`;
      ctx.textAlign = 'left';
      ctx.fillStyle = String(props.leftColor || '#38BDF8');
      ctx.fillText(`${props.leftLabel || 'A'}: ${Math.round(lVal * prog)}${props.unit ?? ''}`, -barW / 2, ih * 0.28, iw * 0.44);

      ctx.textAlign = 'right';
      ctx.fillStyle = String(props.rightColor || '#F43F5E');
      ctx.fillText(`${props.rightLabel || 'B'}: ${Math.round(rVal * prog)}${props.unit ?? ''}`, barW / 2, ih * 0.28, iw * 0.44);
      break;
    }

    case 'timeline-steps': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const steps: TimelineStepItem[] = Array.isArray(props.steps) ? props.steps : [];
      const title = String(props.title || '');
      const horiz = props.orientation !== 'vertical';
      if (title) {
        ctx.textAlign = 'left';
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.max(10, Math.round(ih * 0.11))}px ${FONT_SANS}`;
        ctx.fillText(title, -iw * 0.44, -ih * 0.36, iw * 0.88);
      }
      if (steps.length === 0) break;

      if (horiz) {
        const startX = -iw * 0.38;
        const endX = iw * 0.38;
        const cy = title ? ih * 0.04 : -ih * 0.05;
        const nodeR = Math.max(10, Math.min(iw / (steps.length * 3.4), ih * 0.18));

        ctx.strokeStyle = hexToRgba(accentCol, 0.35);
        ctx.lineWidth = Math.max(2, nodeR * 0.24);
        ctx.beginPath();
        ctx.moveTo(startX, cy);
        ctx.lineTo(endX, cy);
        ctx.stroke();

        ctx.strokeStyle = accentCol;
        ctx.beginPath();
        ctx.moveTo(startX, cy);
        ctx.lineTo(startX + (endX - startX) * prog, cy);
        ctx.stroke();

        steps.forEach((st, idx) => {
          const sx = steps.length === 1 ? 0 : startX + ((endX - startX) * idx) / (steps.length - 1);
          const nodeShow = clamp(prog * steps.length - idx * 0.6, 0, 1);
          ctx.save();
          ctx.globalAlpha *= nodeShow;
          ctx.fillStyle = accentCol;
          ctx.beginPath();
          ctx.arc(sx, cy, nodeR, 0, Math.PI * 2);
          ctx.fill();

          ctx.textAlign = 'center';
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 ${Math.max(8, Math.round(nodeR * 0.72))}px ${FONT_MONO}`;
          ctx.fillText(String(st.tag || idx + 1), sx, cy);

          ctx.fillStyle = textCol;
          ctx.font = `600 ${Math.max(8, Math.round(ih * 0.095))}px ${FONT_SANS}`;
          ctx.fillText(String(st.title || ''), sx, cy + nodeR + ih * 0.12, (iw * 0.88) / steps.length);
          ctx.restore();
        });
      } else {
        const startY = title ? -ih * 0.2 : -ih * 0.34;
        const endY = ih * 0.36;
        const lx = -iw * 0.32;
        const nodeR = Math.max(9, Math.min(iw * 0.08, (endY - startY) / Math.max(1, steps.length * 2.8)));

        ctx.strokeStyle = hexToRgba(accentCol, 0.4);
        ctx.lineWidth = Math.max(2, nodeR * 0.22);
        ctx.beginPath();
        ctx.moveTo(lx, startY);
        ctx.lineTo(lx, endY);
        ctx.stroke();

        steps.forEach((st, idx) => {
          const sy = steps.length === 1 ? 0 : startY + ((endY - startY) * idx) / (steps.length - 1);
          ctx.fillStyle = accentCol;
          ctx.beginPath();
          ctx.arc(lx, sy, nodeR, 0, Math.PI * 2);
          ctx.fill();
          ctx.textAlign = 'center';
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 ${Math.max(8, Math.round(nodeR * 0.72))}px ${FONT_MONO}`;
          ctx.fillText(String(st.tag || idx + 1), lx, sy);

          ctx.textAlign = 'left';
          ctx.fillStyle = textCol;
          ctx.font = `600 ${Math.max(9, Math.round(ih * 0.085))}px ${FONT_SANS}`;
          ctx.fillText(String(st.title || ''), lx + nodeR + 10, sy, iw * 0.68);
        });
      }
      break;
    }

    case 'venn-diagram': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      if (props.title) {
        ctx.textAlign = 'center';
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.max(10, Math.round(ih * 0.09))}px ${FONT_SANS}`;
        ctx.fillText(String(props.title), 0, -ih * 0.39, iw * 0.88);
      }
      const r = Math.min(iw * 0.26, ih * 0.33) * (0.4 + 0.6 * prog);
      const sep = r * 0.58;
      const cy = props.title ? ih * 0.05 : 0;
      const lc = String(props.leftColor || '#6366F1');
      const rc = String(props.rightColor || '#38BDF8');

      ctx.fillStyle = hexToRgba(lc, 0.45);
      ctx.beginPath();
      ctx.arc(-sep, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = lc;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = hexToRgba(rc, 0.45);
      ctx.beginPath();
      ctx.arc(sep, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = rc;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = textCol;
      ctx.font = `700 ${Math.max(9, Math.round(r * 0.24))}px ${FONT_SANS}`;
      ctx.fillText(String(props.leftLabel || 'A'), -sep * 1.45, cy, r * 0.9);
      ctx.fillText(String(props.rightLabel || 'B'), sep * 1.45, cy, r * 0.9);
      ctx.fillText(String(props.centerLabel || 'A∩B'), 0, cy, r * 0.8);
      break;
    }

    case 'comparison-table': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const lCol = String(props.leftColor || '#10B981');
      const rCol = String(props.rightColor || '#F43F5E');
      const lItems: string[] = Array.isArray(props.leftItems) ? props.leftItems : [];
      const rItems: string[] = Array.isArray(props.rightItems) ? props.rightItems : [];

      // Center divider
      ctx.strokeStyle = hexToRgba(textCol, 0.16);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -ih * 0.4);
      ctx.lineTo(0, ih * 0.42);
      ctx.stroke();

      const hdrFont = Math.max(10, Math.round(ih * 0.095));
      ctx.textAlign = 'center';
      ctx.fillStyle = lCol;
      ctx.font = `800 ${hdrFont}px ${FONT_SANS}`;
      ctx.fillText(String(props.leftTitle || 'Pro'), -iw * 0.24, -ih * 0.34, iw * 0.42);

      ctx.fillStyle = rCol;
      ctx.fillText(String(props.rightTitle || 'Kontra'), iw * 0.24, -ih * 0.34, iw * 0.42);

      const maxRows = Math.max(lItems.length, rItems.length, 1);
      const rowH = (ih * 0.62) / maxRows;
      const bodyFont = Math.max(8, Math.round(Math.min(ih * 0.072, rowH * 0.55)));
      ctx.textAlign = 'left';
      ctx.font = `500 ${bodyFont}px ${FONT_SANS}`;

      lItems.forEach((txt, i) => {
        const y = -ih * 0.2 + rowH * (i + 0.5);
        ctx.fillStyle = lCol;
        ctx.fillText('✓', -iw * 0.44, y);
        ctx.fillStyle = textCol;
        ctx.fillText(txt, -iw * 0.38, y, iw * 0.35);
      });
      rItems.forEach((txt, i) => {
        const y = -ih * 0.2 + rowH * (i + 0.5);
        ctx.fillStyle = rCol;
        ctx.fillText('✕', iw * 0.05, y);
        ctx.fillStyle = textCol;
        ctx.fillText(txt, iw * 0.11, y, iw * 0.35);
      });
      break;
    }

    case 'checklist-card': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      const items: ChecklistItem[] = Array.isArray(props.checklist) ? props.checklist : [];
      if (props.title) {
        ctx.textAlign = 'left';
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.max(11, Math.round(ih * 0.095))}px ${FONT_SANS}`;
        ctx.fillText(String(props.title), -iw * 0.44, -ih * 0.38, iw * 0.88);
      }
      if (items.length === 0) break;

      const startY = -ih * 0.22;
      const rowH = (ih * 0.65) / items.length;
      const boxS = Math.max(11, Math.min(rowH * 0.48, 22));
      const fPx = Math.max(9, Math.round(ih * 0.075));

      items.forEach((it, idx) => {
        const cy = startY + rowH * (idx + 0.5);
        const reveal = clamp(prog * items.length - idx * 0.5, 0.2, 1);
        ctx.save();
        ctx.globalAlpha *= reveal;
        const bx = -iw * 0.43;
        roundedRectPath(ctx, bx, cy - boxS / 2, boxS, boxS, 4);
        if (it.checked) {
          ctx.fillStyle = accentCol;
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `800 ${Math.round(boxS * 0.72)}px ${FONT_SANS}`;
          ctx.textAlign = 'center';
          ctx.fillText('✓', bx + boxS / 2, cy + 0.5);
        } else {
          ctx.strokeStyle = hexToRgba(textCol, 0.4);
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.textAlign = 'left';
        ctx.fillStyle = textCol;
        ctx.font = `600 ${fPx}px ${FONT_SANS}`;
        ctx.fillText(String(it.text || ''), bx + boxS + 10, cy, iw * 0.76);
        ctx.restore();
      });
      break;
    }

    case 'speech-bubble': {
      const fillAlpha = clamp(shape.fillOpacity ?? 0.96, 0, 1);
      const strokeAlpha = clamp(shape.strokeOpacity ?? 1, 0, 1);
      const sw = Math.max(0, (shape.strokeWidth ?? 3) * unit);
      const side = String(props.tailSide || 'bottom-left');
      const tailH = height * 0.16;
      const bodyTop = side.startsWith('top') ? -height / 2 + tailH : -height / 2;
      const bodyH = height - tailH;
      const bodyBot = bodyTop + bodyH;
      const r = clamp((shape.borderRadius ?? 18) * unit, 0, Math.min(width, bodyH) * 0.45);
      const tailX = side.endsWith('right') ? width * 0.22 : -width * 0.22;
      const tipX = side.endsWith('right') ? width * 0.3 : -width * 0.3;

      ctx.beginPath();
      ctx.moveTo(-width / 2 + r, bodyTop);
      if (side === 'top-left' || side === 'top-right') {
        ctx.lineTo(tailX - width * 0.06, bodyTop);
        ctx.lineTo(tipX, -height / 2);
        ctx.lineTo(tailX + width * 0.06, bodyTop);
      }
      ctx.lineTo(width / 2 - r, bodyTop);
      ctx.quadraticCurveTo(width / 2, bodyTop, width / 2, bodyTop + r);
      ctx.lineTo(width / 2, bodyBot - r);
      ctx.quadraticCurveTo(width / 2, bodyBot, width / 2 - r, bodyBot);
      if (side === 'bottom-left' || side === 'bottom-right') {
        ctx.lineTo(tailX + width * 0.06, bodyBot);
        ctx.lineTo(tipX, height / 2);
        ctx.lineTo(tailX - width * 0.06, bodyBot);
      }
      ctx.lineTo(-width / 2 + r, bodyBot);
      ctx.quadraticCurveTo(-width / 2, bodyBot, -width / 2, bodyBot - r);
      ctx.lineTo(-width / 2, bodyTop + r);
      ctx.quadraticCurveTo(-width / 2, bodyTop, -width / 2 + r, bodyTop);
      ctx.closePath();

      if (fillAlpha > 0.005) {
        ctx.fillStyle = hexToRgba(shape.fillColor || '#F8FAFC', fillAlpha);
        ctx.fill();
      }
      if (sw > 0 && strokeAlpha > 0.005) {
        ctx.strokeStyle = hexToRgba(shape.strokeColor || '#0F172A', strokeAlpha);
        ctx.lineWidth = sw;
        ctx.stroke();
      }

      const fPx = Math.max(10, Math.round(bodyH * 0.16));
      ctx.fillStyle = textCol;
      ctx.font = `700 ${fPx}px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      drawWrappedTextCentered(ctx, String(props.text || ''), 0, (bodyTop + bodyBot) / 2, width * 0.82, fPx * 1.25);
      break;
    }

    case 'quote-card': {
      drawCardBackdrop(ctx, shape, width, height, unit);
      ctx.fillStyle = accentCol;
      ctx.font = `900 ${Math.max(24, Math.round(ih * 0.34))}px Georgia, serif`;
      ctx.textAlign = 'left';
      ctx.fillText('“', -iw * 0.43, -ih * 0.24);

      const qFont = Math.max(10, Math.round(ih * 0.125));
      ctx.fillStyle = textCol;
      ctx.font = `italic 600 ${qFont}px Georgia, serif`;
      ctx.textAlign = 'center';
      drawWrappedTextCentered(ctx, String(props.quote || ''), 0, -ih * 0.02, iw * 0.82, qFont * 1.32);

      if (props.author) {
        ctx.fillStyle = accentCol;
        ctx.font = `700 ${Math.max(9, Math.round(ih * 0.105))}px ${FONT_MONO}`;
        ctx.fillText(`— ${props.author}`, 0, ih * 0.34, iw * 0.85);
      }
      break;
    }

    case 'badge-ribbon': {
      const notch = Math.min(width * 0.08, height * 0.45);
      ctx.beginPath();
      ctx.moveTo(-width / 2, -height / 2);
      ctx.lineTo(width / 2, -height / 2);
      ctx.lineTo(width / 2 - notch, 0);
      ctx.lineTo(width / 2, height / 2);
      ctx.lineTo(-width / 2, height / 2);
      ctx.lineTo(-width / 2 + notch, 0);
      ctx.closePath();

      ctx.fillStyle = hexToRgba(shape.fillColor || '#6366F1', clamp(shape.fillOpacity ?? 0.96, 0, 1));
      ctx.fill();
      if ((shape.strokeWidth ?? 0) > 0) {
        ctx.strokeStyle = hexToRgba(shape.strokeColor || '#E0E7FF', clamp(shape.strokeOpacity ?? 1, 0, 1));
        ctx.lineWidth = Math.max(1, shape.strokeWidth * unit);
        ctx.stroke();
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = textCol;
      ctx.font = `800 ${Math.max(10, Math.round(ih * 0.34))}px ${FONT_SANS}`;
      ctx.fillText(String(props.text || ''), 0, props.subtext ? -ih * 0.12 : 0, width * 0.78);
      if (props.subtext) {
        ctx.fillStyle = hexToRgba(textCol, 0.82);
        ctx.font = `600 ${Math.max(8, Math.round(ih * 0.22))}px ${FONT_MONO}`;
        ctx.fillText(String(props.subtext), 0, ih * 0.22, width * 0.76);
      }
      break;
    }

    case 'arrow': {
      const dir = String(props.direction || 'right');
      const headFrac = clamp(Number(props.headSize ?? 0.36) || 0.36, 0.16, 0.65);
      const fillAlpha = clamp(shape.fillOpacity ?? 0.95, 0, 1);
      const strokeAlpha = clamp(shape.strokeOpacity ?? 1, 0, 1);
      const sw = Math.max(0, (shape.strokeWidth ?? 0) * unit);

      ctx.save();
      if (dir === 'left') ctx.rotate(Math.PI);
      else if (dir === 'up') ctx.rotate(-Math.PI / 2);
      else if (dir === 'down') ctx.rotate(Math.PI / 2);
      const aw = dir === 'up' || dir === 'down' ? height : width;
      const ah = dir === 'up' || dir === 'down' ? width : height;

      const shaftH = ah * 0.38;
      const headX = aw / 2 - aw * headFrac;
      ctx.beginPath();
      ctx.moveTo(-aw / 2, -shaftH / 2);
      ctx.lineTo(headX, -shaftH / 2);
      ctx.lineTo(headX, -ah / 2);
      ctx.lineTo(aw / 2, 0);
      ctx.lineTo(headX, ah / 2);
      ctx.lineTo(headX, shaftH / 2);
      ctx.lineTo(-aw / 2, shaftH / 2);
      ctx.closePath();

      if (fillAlpha > 0.005) {
        ctx.fillStyle = hexToRgba(shape.fillColor || '#F59E0B', fillAlpha);
        ctx.fill();
      }
      if (sw > 0 && strokeAlpha > 0.005) {
        ctx.strokeStyle = hexToRgba(shape.strokeColor || '#0F172A', strokeAlpha);
        ctx.lineWidth = sw;
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'double-arrow': {
      const vert = props.orientation === 'vertical';
      ctx.save();
      if (vert) ctx.rotate(Math.PI / 2);
      const aw = vert ? height : width;
      const ah = vert ? width : height;
      const headX = Math.min(aw * 0.24, ah * 0.95);
      const shaftH = ah * 0.34;

      ctx.beginPath();
      ctx.moveTo(-aw / 2, 0);
      ctx.lineTo(-aw / 2 + headX, -ah / 2);
      ctx.lineTo(-aw / 2 + headX, -shaftH / 2);
      ctx.lineTo(aw / 2 - headX, -shaftH / 2);
      ctx.lineTo(aw / 2 - headX, -ah / 2);
      ctx.lineTo(aw / 2, 0);
      ctx.lineTo(aw / 2 - headX, ah / 2);
      ctx.lineTo(aw / 2 - headX, shaftH / 2);
      ctx.lineTo(-aw / 2 + headX, shaftH / 2);
      ctx.lineTo(-aw / 2 + headX, ah / 2);
      ctx.closePath();

      ctx.fillStyle = hexToRgba(shape.fillColor || '#38BDF8', clamp(shape.fillOpacity ?? 0.95, 0, 1));
      ctx.fill();
      if ((shape.strokeWidth ?? 0) > 0) {
        ctx.strokeStyle = hexToRgba(shape.strokeColor || '#0F172A', clamp(shape.strokeOpacity ?? 1, 0, 1));
        ctx.lineWidth = Math.max(1, shape.strokeWidth * unit);
        ctx.stroke();
      }
      if (props.label && !vert) {
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.max(8, Math.round(ah * 0.26))}px ${FONT_SANS}`;
        ctx.textAlign = 'center';
        ctx.fillText(String(props.label), 0, -ah * 0.42, aw * 0.7);
      }
      ctx.restore();
      break;
    }

    case 'curved-arrow': {
      const up = props.curveDir !== 'down';
      const flip = Boolean(props.flipX);
      const col = hexToRgba(shape.strokeColor || shape.fillColor || '#FACC15', clamp(shape.strokeOpacity ?? 1, 0, 1));
      const lw = Math.max(3, (shape.strokeWidth || 5) * unit);

      ctx.save();
      if (flip) ctx.scale(-1, 1);
      const sx = -width * 0.42;
      const sy = up ? height * 0.34 : -height * 0.34;
      const ex = width * 0.38;
      const ey = up ? -height * 0.24 : height * 0.24;
      const cx = 0;
      const cy = up ? -height * 0.48 : height * 0.48;

      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(cx, cy, ex, ey);
      ctx.stroke();

      const ang = Math.atan2(ey - cy, ex - cx);
      const headLen = Math.max(lw * 2.5, Math.min(width, height) * 0.22);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - headLen * Math.cos(ang - 0.5), ey - headLen * Math.sin(ang - 0.5));
      ctx.lineTo(ex - headLen * Math.cos(ang + 0.5), ey - headLen * Math.sin(ang + 0.5));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'star': {
      const pts = Math.max(4, Math.min(16, Math.round(Number(props.points ?? 5) || 5)));
      const innerR = clamp(Number(props.innerRatio ?? 0.45) || 0.45, 0.18, 0.85);
      const rx = iw * 0.48;
      const ry = ih * 0.48;
      ctx.beginPath();
      for (let i = 0; i < pts * 2; i++) {
        const a = (i * Math.PI) / pts - Math.PI / 2;
        const mult = i % 2 === 0 ? 1 : innerR;
        const px = Math.cos(a) * rx * mult;
        const py = Math.sin(a) * ry * mult;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = hexToRgba(shape.fillColor || '#FACC15', clamp(shape.fillOpacity ?? 0.95, 0, 1));
      ctx.fill();
      if ((shape.strokeWidth ?? 0) > 0) {
        ctx.strokeStyle = hexToRgba(shape.strokeColor || '#CA8A04', clamp(shape.strokeOpacity ?? 1, 0, 1));
        ctx.lineWidth = Math.max(1, shape.strokeWidth * unit);
        ctx.stroke();
      }
      break;
    }

    case 'hexagon': {
      const rx = iw * 0.48;
      const ry = ih * 0.48;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 6;
        const px = Math.cos(a) * rx;
        const py = Math.sin(a) * ry;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = hexToRgba(shape.fillColor || '#6366F1', clamp(shape.fillOpacity ?? 0.9, 0, 1));
      ctx.fill();
      if ((shape.strokeWidth ?? 0) > 0) {
        ctx.strokeStyle = hexToRgba(shape.strokeColor || '#A5B4FC', clamp(shape.strokeOpacity ?? 1, 0, 1));
        ctx.lineWidth = Math.max(1, shape.strokeWidth * unit);
        ctx.stroke();
      }
      if (props.label) {
        ctx.textAlign = 'center';
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.max(10, Math.round(ih * 0.22))}px ${FONT_SANS}`;
        ctx.fillText(String(props.label), 0, 0, iw * 0.72);
      }
      break;
    }

    case 'diamond': {
      ctx.beginPath();
      ctx.moveTo(0, -ih * 0.48);
      ctx.lineTo(iw * 0.48, 0);
      ctx.lineTo(0, ih * 0.48);
      ctx.lineTo(-iw * 0.48, 0);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(shape.fillColor || '#EC4899', clamp(shape.fillOpacity ?? 0.9, 0, 1));
      ctx.fill();
      if ((shape.strokeWidth ?? 0) > 0) {
        ctx.strokeStyle = hexToRgba(shape.strokeColor || '#FBCFE8', clamp(shape.strokeOpacity ?? 1, 0, 1));
        ctx.lineWidth = Math.max(1, shape.strokeWidth * unit);
        ctx.stroke();
      }
      if (props.label) {
        ctx.textAlign = 'center';
        ctx.fillStyle = textCol;
        ctx.font = `700 ${Math.max(10, Math.round(ih * 0.18))}px ${FONT_SANS}`;
        ctx.fillText(String(props.label), 0, 0, iw * 0.6);
      }
      break;
    }

    case 'spotlight-box': {
      if ((shape.fillOpacity ?? 0) > 0.005) {
        roundedRectPath(ctx, -width / 2, -height / 2, width, height, clamp((shape.borderRadius ?? 8) * unit, 0, 24));
        ctx.fillStyle = hexToRgba(shape.fillColor || '#0F172A', clamp(shape.fillOpacity ?? 0.15, 0, 1));
        ctx.fill();
      }
      const cLen = clamp(Number(props.cornerLen ?? 0.24) || 0.24, 0.08, 0.46);
      const lenX = width * cLen;
      const lenY = height * cLen;
      const lw = Math.max(2, (shape.strokeWidth || 4) * unit);
      ctx.strokeStyle = hexToRgba(accentCol || shape.strokeColor || '#38BDF8', clamp(shape.strokeOpacity ?? 1, 0, 1));
      ctx.lineWidth = lw;
      ctx.lineCap = 'square';

      const corners = [
        [-width / 2, -height / 2, 1, 1],
        [width / 2, -height / 2, -1, 1],
        [width / 2, height / 2, -1, -1],
        [-width / 2, height / 2, 1, -1],
      ] as const;
      corners.forEach(([cx, cy, sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(cx + sx * lenX, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + sy * lenY);
        ctx.stroke();
      });

      if (props.label) {
        const fPx = Math.max(9, Math.round(ih * 0.11));
        ctx.font = `700 ${fPx}px ${FONT_MONO}`;
        const tw = Math.min(width * 0.6, ctx.measureText(String(props.label)).width + fPx * 1.2);
        const th = fPx * 1.6;
        ctx.fillStyle = accentCol;
        roundedRectPath(ctx, -width / 2 + lw, -height / 2 + lw, tw, th, 4);
        ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.textAlign = 'center';
        ctx.fillText(String(props.label), -width / 2 + lw + tw / 2, -height / 2 + lw + th / 2, tw * 0.9);
      }
      break;
    }

    case 'divider': {
      const label = String(props.label || '').trim();
      const orn = String(props.ornament || 'diamond');
      const col = hexToRgba(shape.strokeColor || shape.fillColor || '#F59E0B', clamp(shape.strokeOpacity ?? 1, 0, 1));
      const lw = Math.max(1.5, (shape.strokeWidth || 3) * unit);
      const fPx = Math.max(10, Math.round(height * 0.45));
      ctx.font = `700 ${fPx}px ${FONT_MONO}`;
      const gapHalf = label
        ? Math.min(width * 0.38, ctx.measureText(label).width / 2 + fPx * 0.9)
        : Math.max(10, height * 0.45);

      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(-width / 2, 0);
      ctx.lineTo(-gapHalf, 0);
      ctx.moveTo(gapHalf, 0);
      ctx.lineTo(width / 2, 0);
      ctx.stroke();

      ctx.fillStyle = label ? textCol : col;
      if (label) {
        ctx.textAlign = 'center';
        ctx.fillText(label, 0, 0, width * 0.72);
      } else if (orn === 'dot') {
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(4, height * 0.22), 0, Math.PI * 2);
        ctx.fill();
      } else if (orn === 'star') {
        ctx.font = `700 ${Math.max(12, Math.round(height * 0.65))}px ${FONT_SANS}`;
        ctx.textAlign = 'center';
        ctx.fillText('★', 0, 0);
      } else {
        const s = Math.max(5, height * 0.28);
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s, 0);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    default:
      break;
  }

  ctx.restore();
}
