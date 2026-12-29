import { useState } from 'react';
import { Printer, Download, FileText } from 'lucide-react';
import type { AIAnalysisReport, AlertThresholds, MedicalAlert, PatientProfile, VitalReading } from '../types/medical';
import { computeLocalStats, formatDateTimeAr, RISK_META } from '../services/clinicalRules';

interface ReportsViewProps {
  readings: VitalReading[];
  alerts: MedicalAlert[];
  patientProfile: PatientProfile;
  thresholds: AlertThresholds;
  latestAIReport: AIAnalysisReport | null;
  simulationActive: boolean;
}

export function ReportsView({
  readings,
  alerts,
  patientProfile,
  thresholds,
  latestAIReport,
  simulationActive,
}: ReportsViewProps) {
  const [period, setPeriod] = useState<'1h' | '6h' | '24h' | 'all'>('all');

  const now = Date.now();
  const windowMs = period === '1h' ? 3600e3 : period === '6h' ? 6 * 3600e3 : period === '24h' ? 24 * 3600e3 : Infinity;
  const filtered = readings.filter((r) => (windowMs === Infinity ? true : now - r.timestamp <= windowMs));
  const filteredAlerts = alerts.filter((a) => (windowMs === Infinity ? true : now - a.timestamp <= windowMs));

  const periodLabel =
    period === '1h'
      ? 'آخر ساعة'
      : period === '6h'
      ? 'آخر 6 ساعات'
      : period === '24h'
      ? 'آخر 24 ساعة'
      : 'كامل السجل المتاح';

  const stats = computeLocalStats(filtered, thresholds);
  const overallMeta = RISK_META[stats.riskIndicators.overall];

  const handlePrintPdf = () => {
    window.print();
  };

  const handleExportCsv = () => {
    const header = ['timestamp_iso', 'heart_rate_bpm', 'spo2_pct', 'systolic_mmhg', 'diastolic_mmhg', 'ecg_samples', 'motion_x', 'motion_y', 'motion_z', 'battery_pct', 'source'];
    const lines = filtered.map((r) => [
      new Date(r.timestamp).toISOString(),
      r.heart_rate ?? '',
      r.spo2 ?? '',
      r.systolic ?? '',
      r.diastolic ?? '',
      r.ecg?.length ?? 0,
      r.motion?.x ?? '',
      r.motion?.y ?? '',
      r.motion?.z ?? '',
      r.battery ?? '',
      r.data_source ?? 'esp32',
    ].join(','));
    const csv = '\uFEFF' + [header.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medical_report_patient_001_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Controls Bar */}
      <section className="no-print bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <FileText className="w-4 h-4 text-[#0F4C81]" />
          <span>التقرير الطبي التحليلي للفترة الزمنية</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
            {([
              ['1h', 'ساعة'],
              ['6h', '6 ساعات'],
              ['24h', '24 ساعة'],
              ['all', 'كل السجل'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPeriod(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  period === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            تصدير CSV
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            تصدير / طباعة PDF
          </button>
        </div>
      </section>

      {/* Printable Report Canvas */}
      <article className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6 print:border-0 print:p-0">
        {/* Report Header */}
        <header className="border-b border-slate-200 pb-5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">SMART MEDICAL MONITORING SYSTEM</h2>
            <p className="text-sm text-slate-600 mt-0.5">تقرير متابعة المؤشرات الحيوية — {periodLabel}</p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
              <span>المريض: <strong className="text-slate-800">{patientProfile.full_name || '—'}</strong></span>
              <span className="font-mono">patient_001</span>
              <span className="font-mono">device_001</span>
              <span>العمر: {patientProfile.age ?? '—'}</span>
            </div>
          </div>

          <div className="text-xs text-slate-500 space-y-1 sm:text-left">
            <div>تاريخ التقرير: <span className="font-mono text-slate-700">{formatDateTimeAr(Date.now())}</span></div>
            <div className={`font-semibold ${overallMeta.textClass}`}>
              مستوى التنبيه الإجمالي: {overallMeta.labelEn} ({overallMeta.labelAr})
            </div>
            {simulationActive && (
              <div className="text-amber-700 font-semibold">تحذير: يتضمن بيانات فحص تقني وليست قراءة مريض حقيقية</div>
            )}
          </div>
        </header>

        {/* Summary KPI Strip */}
        <section className="print-avoid-break grid grid-cols-2 lg:grid-cols-4 gap-4 border-b border-slate-200 pb-6">
          <div>
            <div className="text-xs text-slate-500">أعلى / أدنى معدل نبض</div>
            <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
              {stats.heartRate.max !== null ? `${stats.heartRate.max} / ${stats.heartRate.min}` : '— / —'}
            </div>
            <div className="text-[11px] text-slate-500 font-mono">BPM · المتوسط {stats.heartRate.mean ?? '—'}</div>
          </div>

          <div>
            <div className="text-xs text-slate-500">متوسط تشبع الأكسجين</div>
            <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
              {stats.spo2.mean !== null ? `${stats.spo2.mean}%` : '—'}
            </div>
            <div className="text-[11px] text-slate-500 font-mono">الأدنى: {stats.spo2.min ?? '—'}%</div>
          </div>

          <div>
            <div className="text-xs text-slate-500">متوسط ضغط الدم</div>
            <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
              {stats.bloodPressure.available
                ? `${stats.bloodPressure.meanSystolic}/${stats.bloodPressure.meanDiastolic}`
                : 'غير متاح'}
            </div>
            <div className="text-[11px] text-slate-500 font-mono">
              {stats.bloodPressure.available ? `أقصى انقباضي: ${stats.bloodPressure.maxSystolic}` : 'بانتظار جهاز قياس'}
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-500">عدد التنبيهات المسجّلة</div>
            <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
              {filteredAlerts.length}
            </div>
            <div className="text-[11px] text-slate-500">
              طبي: {filteredAlerts.filter((a) => a.category === 'medical').length} · تقني: {filteredAlerts.filter((a) => a.category === 'technical').length}
            </div>
          </div>
        </section>

        {/* Period Comparison */}
        <section className="print-avoid-break space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">مقارنة النصف الأول بالنصف الثاني من الفترة المحددة</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs border border-slate-200 rounded-lg p-4 bg-slate-50/50">
            <div className="space-y-1">
              <div className="font-medium text-slate-700">معدل ضربات القلب (BPM)</div>
              <div className="text-slate-600 font-mono">
                السابق: {stats.heartRate.previousMean ?? '—'} · الحالي: {stats.heartRate.mean ?? '—'} · الفرق:{' '}
                {stats.heartRate.deltaVsPrevious !== null
                  ? `${stats.heartRate.deltaVsPrevious >= 0 ? '+' : ''}${stats.heartRate.deltaVsPrevious}`
                  : '—'}
              </div>
            </div>
            <div className="space-y-1">
              <div className="font-medium text-slate-700">تشبع الأكسجين SpO2 (%)</div>
              <div className="text-slate-600 font-mono">
                السابق: {stats.spo2.previousMean ?? '—'} · الحالي: {stats.spo2.mean ?? '—'} · الفرق:{' '}
                {stats.spo2.deltaVsPrevious !== null
                  ? `${stats.spo2.deltaVsPrevious >= 0 ? '+' : ''}${stats.spo2.deltaVsPrevious}`
                  : '—'}
              </div>
            </div>
          </div>
        </section>

        {/* Abnormal Events Timeline */}
        <section className="print-avoid-break space-y-2">
          <h3 className="text-sm font-semibold text-slate-900">الأوقات التي حدثت فيها تغيرات غير طبيعية</h3>
          {stats.abnormalEvents.length === 0 ? (
            <p className="text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg p-4">
              لم تُرصد تغيرات خارج النطاقات المعتادة ضمن هذه الفترة (أو لا توجد قراءات كافية بعد).
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-right font-medium px-3 py-2">الوقت</th>
                    <th className="text-right font-medium px-3 py-2">المؤشر</th>
                    <th className="text-right font-medium px-3 py-2">القيمة</th>
                    <th className="text-right font-medium px-3 py-2">المستوى</th>
                    <th className="text-right font-medium px-3 py-2">الملاحظة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stats.abnormalEvents.map((ev, i) => {
                    const m = RISK_META[ev.severity];
                    return (
                      <tr key={i}>
                        <td className="px-3 py-2 font-mono text-slate-600 whitespace-nowrap">{formatDateTimeAr(ev.timestamp)}</td>
                        <td className="px-3 py-2 font-medium text-slate-800">{ev.metric}</td>
                        <td className="px-3 py-2 font-mono text-slate-900">{ev.value}</td>
                        <td className={`px-3 py-2 font-mono font-semibold ${m.textClass}`}>{m.labelEn}</td>
                        <td className="px-3 py-2 text-slate-700">{ev.note}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* AI Report Snapshot if generated */}
        {latestAIReport && (
          <section className="print-avoid-break space-y-2 border-t border-slate-200 pt-5">
            <h3 className="text-sm font-semibold text-slate-900">ملخص التحليل الذكي المرفق</h3>
            <p className="text-xs text-slate-700 leading-relaxed">{latestAIReport.narrative.summary_ar}</p>
            <p className="text-xs text-slate-600 leading-relaxed">{latestAIReport.narrative.neurovascular_note_ar}</p>
          </section>
        )}

        {/* Limitations & Legal Footer */}
        <footer className="print-avoid-break border-t border-slate-200 pt-4 text-[11px] text-slate-500 space-y-1">
          <div className="font-semibold text-slate-700">حدود البيانات وإخلاء المسؤولية الطبية:</div>
          {stats.dataLimitations.map((l, i) => (
            <p key={i}>• {l}</p>
          ))}
        </footer>
      </article>
    </div>
  );
}
