import { useEffect, useRef } from 'react';
import {
  Chart,
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Filler,
  Tooltip,
  Legend,
} from 'chart.js';
import type { VitalReading } from '../../types/medical';

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, Filler, Tooltip, Legend);

const FONT_MONO = '"IBM Plex Mono", ui-monospace, monospace';
const FONT_AR = '"IBM Plex Sans Arabic", system-ui, sans-serif';

interface ECGChartProps {
  samples: number[];
  height?: number;
}

export function ECGChart({ samples, height = 220 }: ECGChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (chartRef.current) {
      chartRef.current.destroy();
    }

    const labels = samples.map((_, idx) => `${idx + 1}`);
    chartRef.current = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'AD8232 ECG (ADC)',
            data: samples,
            borderColor: '#0D9488',
            borderWidth: 1.8,
            pointRadius: 0,
            tension: 0.12,
            fill: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 150 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            rtl: true,
            titleFont: { family: FONT_AR, size: 11 },
            bodyFont: { family: FONT_MONO, size: 11 },
            backgroundColor: '#0F172A',
            callbacks: {
              title: (items) => `عينة #${items[0]?.label ?? ''}`,
              label: (item) => `القيمة: ${item.parsed.y} ADC`,
            },
          },
        },
        scales: {
          x: {
            display: false,
          },
          y: {
            suggestedMin: 1200,
            suggestedMax: 3400,
            grid: { color: 'rgba(148,163,184,0.16)' },
            ticks: {
              font: { family: FONT_MONO, size: 10 },
              color: '#64748B',
              maxTicksLimit: 5,
            },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [samples]);

  if (!samples || samples.length === 0) {
    return (
      <div
        className="ecg-grid-paper flex flex-col items-center justify-center rounded-lg border border-slate-200 text-center px-4"
        style={{ height }}
      >
        <p className="text-sm font-medium text-slate-600">بانتظار إشارة تخطيط القلب (AD8232)</p>
        <p className="mt-1 text-xs text-slate-400">
          لم تصل عينات ECG بعد — تحقق من توصيل الأقطاب الثلاثة ومنفذ GPIO 34.
        </p>
      </div>
    );
  }

  return (
    <div className="ecg-grid-paper rounded-lg border border-slate-200 p-2" style={{ height }}>
      <canvas ref={canvasRef} />
    </div>
  );
}

interface TrendProps {
  readings: VitalReading[];
  height?: number;
}

function buildTimeLabels(readings: VitalReading[]): string[] {
  return readings.map((r) =>
    new Date(r.timestamp).toLocaleTimeString('ar-SA', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  );
}

export function HeartRateChart({ readings, height = 210 }: TrendProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    chartRef.current?.destroy();

    const labels = buildTimeLabels(readings);
    const data = readings.map((r) => r.heart_rate);

    chartRef.current = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'معدل النبض (BPM)',
            data,
            borderColor: '#0F4C81',
            backgroundColor: 'rgba(15, 76, 129, 0.08)',
            borderWidth: 2,
            pointRadius: 2.5,
            pointHoverRadius: 4.5,
            pointBackgroundColor: '#0F4C81',
            tension: 0.25,
            fill: true,
            spanGaps: true,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 180 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            rtl: true,
            backgroundColor: '#0F172A',
            titleFont: { family: FONT_AR, size: 11 },
            bodyFont: { family: FONT_MONO, size: 11 },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { family: FONT_MONO, size: 10 }, color: '#64748B', maxTicksLimit: 6 },
          },
          y: {
            suggestedMin: 45,
            suggestedMax: 120,
            grid: { color: 'rgba(226,232,240,0.85)' },
            ticks: { font: { family: FONT_MONO, size: 10 }, color: '#64748B' },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [readings]);

  const hasAny = readings.some((r) => typeof r.heart_rate === 'number');
  if (!hasAny) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 text-xs text-slate-400" style={{ height }}>
        لا توجد قراءات نبض متاحة حالياً من MAX30102
      </div>
    );
  }

  return (
    <div style={{ height }}>
      <canvas ref={canvasRef} />
    </div>
  );
}

export function SpO2Chart({ readings, height = 210 }: TrendProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    chartRef.current?.destroy();

    const labels = buildTimeLabels(readings);
    const data = readings.map((r) => r.spo2);

    chartRef.current = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'الأكسجين SpO2 (%)',
            data,
            borderColor: '#0D9488',
            backgroundColor: 'rgba(13, 148, 136, 0.08)',
            borderWidth: 2,
            pointRadius: 2.5,
            pointHoverRadius: 4.5,
            pointBackgroundColor: '#0D9488',
            tension: 0.25,
            fill: true,
            spanGaps: true,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 180 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            rtl: true,
            backgroundColor: '#0F172A',
            titleFont: { family: FONT_AR, size: 11 },
            bodyFont: { family: FONT_MONO, size: 11 },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { family: FONT_MONO, size: 10 }, color: '#64748B', maxTicksLimit: 6 },
          },
          y: {
            min: 80,
            max: 100,
            grid: { color: 'rgba(226,232,240,0.85)' },
            ticks: { font: { family: FONT_MONO, size: 10 }, color: '#64748B' },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [readings]);

  const hasAny = readings.some((r) => typeof r.spo2 === 'number');
  if (!hasAny) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 text-xs text-slate-400" style={{ height }}>
        لا توجد قراءات SpO2 متاحة حالياً من MAX30102
      </div>
    );
  }

  return (
    <div style={{ height }}>
      <canvas ref={canvasRef} />
    </div>
  );
}

export function BloodPressureChart({ readings, height = 210 }: TrendProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    chartRef.current?.destroy();

    const labels = buildTimeLabels(readings);
    chartRef.current = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'الانقباضي (SYS)',
            data: readings.map((r) => r.systolic),
            borderColor: '#C2410C',
            borderWidth: 2,
            pointRadius: 2.5,
            pointBackgroundColor: '#C2410C',
            tension: 0.25,
            spanGaps: true,
          },
          {
            label: 'الانبساطي (DIA)',
            data: readings.map((r) => r.diastolic),
            borderColor: '#334155',
            borderDash: [4, 4],
            borderWidth: 1.8,
            pointRadius: 2,
            pointBackgroundColor: '#334155',
            tension: 0.25,
            spanGaps: true,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 180 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'bottom',
            rtl: true,
            labels: { font: { family: FONT_AR, size: 11 }, boxWidth: 14, color: '#475569' },
          },
          tooltip: {
            rtl: true,
            backgroundColor: '#0F172A',
            titleFont: { family: FONT_AR, size: 11 },
            bodyFont: { family: FONT_MONO, size: 11 },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { family: FONT_MONO, size: 10 }, color: '#64748B', maxTicksLimit: 6 },
          },
          y: {
            suggestedMin: 55,
            suggestedMax: 160,
            grid: { color: 'rgba(226,232,240,0.85)' },
            ticks: { font: { family: FONT_MONO, size: 10 }, color: '#64748B' },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [readings]);

  const hasAny = readings.some((r) => typeof r.systolic === 'number' && typeof r.diastolic === 'number');
  if (!hasAny) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center" style={{ height }}>
        <p className="text-xs font-medium text-slate-500">جهاز قياس ضغط الدم غير مربوط حالياً</p>
        <p className="mt-1 text-[11px] text-slate-400">سيُحدَّث المخطط تلقائياً فور وصول قيم systolic / diastolic غير فارغة.</p>
      </div>
    );
  }

  return (
    <div style={{ height }}>
      <canvas ref={canvasRef} />
    </div>
  );
}

export function MotionChart({ readings, height = 210 }: TrendProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    chartRef.current?.destroy();

    const labels = buildTimeLabels(readings);
    chartRef.current = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'X (g)',
            data: readings.map((r) => (r.motion ? r.motion.x : null)),
            borderColor: '#0F4C81',
            borderWidth: 1.6,
            pointRadius: 0,
            tension: 0.2,
          },
          {
            label: 'Y (g)',
            data: readings.map((r) => (r.motion ? r.motion.y : null)),
            borderColor: '#0D9488',
            borderWidth: 1.6,
            pointRadius: 0,
            tension: 0.2,
          },
          {
            label: 'Z (g)',
            data: readings.map((r) => (r.motion ? r.motion.z : null)),
            borderColor: '#64748B',
            borderWidth: 1.6,
            pointRadius: 0,
            tension: 0.2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 180 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'bottom',
            rtl: true,
            labels: { font: { family: FONT_MONO, size: 11 }, boxWidth: 12, color: '#475569' },
          },
          tooltip: {
            rtl: true,
            backgroundColor: '#0F172A',
            titleFont: { family: FONT_AR, size: 11 },
            bodyFont: { family: FONT_MONO, size: 11 },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { family: FONT_MONO, size: 10 }, color: '#64748B', maxTicksLimit: 6 },
          },
          y: {
            suggestedMin: -2,
            suggestedMax: 2,
            grid: { color: 'rgba(226,232,240,0.85)' },
            ticks: { font: { family: FONT_MONO, size: 10 }, color: '#64748B' },
          },
        },
      },
    });

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [readings]);

  const hasAny = readings.some((r) => r.motion !== null);
  if (!hasAny) {
    return (
      <div className="flex items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 text-xs text-slate-400" style={{ height }}>
        لا توجد بيانات تسارع متاحة حالياً من MPU6050
      </div>
    );
  }

  return (
    <div style={{ height }}>
      <canvas ref={canvasRef} />
    </div>
  );
}
