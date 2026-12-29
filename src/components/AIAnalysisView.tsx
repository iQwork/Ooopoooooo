import { useState } from 'react';
import { BrainCircuit, RefreshCw, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import type { AIAnalysisReport, AlertThresholds, VitalReading } from '../types/medical';
import { computeLocalStats, formatDateTimeAr, RISK_META } from '../services/clinicalRules';
import { requestAIAnalysis } from '../services/apiClient';
import { saveAIAnalysisToFirebase } from '../services/firebaseService';
import { saveFirestoreAIReport } from '../services/firestoreService';

interface AIAnalysisViewProps {
  readings: VitalReading[];
  thresholds: AlertThresholds;
  sessionToken: string | null;
  firebaseConfigured: boolean;
  simulationActive: boolean;
  aiHistory: AIAnalysisReport[];
  onNewReport: (report: AIAnalysisReport) => void;
}

export function AIAnalysisView({
  readings,
  thresholds,
  sessionToken,
  firebaseConfigured,
  simulationActive,
  aiHistory,
  onNewReport,
}: AIAnalysisViewProps) {
  const [timeframe, setTimeframe] = useState<'all' | '1h' | '6h' | '24h'>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeReport, setActiveReport] = useState<AIAnalysisReport | null>(aiHistory[0] ?? null);

  const now = Date.now();
  const filteredReadings = readings.filter((r) => {
    if (timeframe === 'all') return true;
    const windowMs = timeframe === '1h' ? 3600e3 : timeframe === '6h' ? 6 * 3600e3 : 24 * 3600e3;
    return now - r.timestamp <= windowMs;
  });

  const timeframeLabel =
    timeframe === '1h'
      ? 'آخر ساعة'
      : timeframe === '6h'
      ? 'آخر 6 ساعات'
      : timeframe === '24h'
      ? 'آخر 24 ساعة'
      : 'كامل القراءات المتاحة';

  const localStats = computeLocalStats(filteredReadings, thresholds);
  const overallMeta = RISK_META[localStats.riskIndicators.overall];

  const handleRunAnalysis = async () => {
    setError('');
    if (filteredReadings.length === 0) {
      setError('لا توجد قراءات في الفترة المحددة لتحليلها.');
      return;
    }
    if (!sessionToken) {
      setError('يتطلب تشغيل التحليل الذكي عبر الخادم جلسة مسؤول نشطة (يرجى تسجيل الدخول المحلي).');
      return;
    }
    setLoading(true);
    try {
      const report = await requestAIAnalysis(sessionToken, filteredReadings, timeframeLabel, simulationActive);
      setActiveReport(report);
      onNewReport(report);
      await saveFirestoreAIReport(report).catch(() => {});
      if (firebaseConfigured) {
        await saveAIAnalysisToFirebase(report).catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تشغيل محرك التحليل الذكي.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Trigger Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-slate-900 font-semibold text-base">
            <BrainCircuit className="w-5 h-5 text-[#0F4C81]" />
            <span>وحدة التحليل الطبي الذكي — AI MEDICAL ANALYSIS ENGINE</span>
          </div>
          <p className="text-xs text-slate-500 max-w-2xl leading-relaxed">
            تحلل هذه الوحدة القراءات الخام الواردة عبر الخادم الآمن، وتقارن الحالية بالسابقة، وتربط المؤشرات المتاحة فقط دون تعديل القراءات الأصلية أو اختلاق أي بيانات مفقودة أو نسب دقة غير حقيقية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
            {([
              ['1h', '1س'],
              ['6h', '6س'],
              ['24h', '24س'],
              ['all', 'الكل'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTimeframe(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  timeframe === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading || filteredReadings.length === 0}
            onClick={handleRunAnalysis}
            className="flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F4C81] hover:bg-[#0B3A63] disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'جارٍ التحليل عبر الخادم...' : 'تشغيل التحليل الذكي الآن'}
          </button>
        </div>
      </section>

      {/* Non-diagnostic Boundary Notice */}
      <section className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-3.5 text-xs text-slate-700 leading-relaxed">
        <strong>ضابط طبي إلزامي:</strong> مخرجات هذه الوحدة أداة تحليلية مساعدة لمراجعة المؤشرات وليست تشخيصاً طبياً للجلطة أو السكتة الدماغية، ولا تدّعي القدرة على التنبؤ المؤكد بهما أو تقديم نسب احتمال غير متحقق منها.
      </section>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-3.5 text-xs text-red-800 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Deterministic Real-Time Statistical Snapshot */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">ملخص إحصائي فوري للبيانات المتوفرة ({timeframeLabel})</h2>
            <p className="text-xs text-slate-500 mt-0.5">حسابات رياضية مباشرة من القراءات الأصلية دون تدخل نموذج اللغة</p>
          </div>
          <span className={`text-xs font-semibold ${overallMeta.textClass}`}>
            {overallMeta.labelEn} — {overallMeta.labelAr}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="space-y-1">
            <span className="text-slate-500">عدد القراءات / الاكتمال</span>
            <div className="font-mono tabular-nums text-lg font-semibold text-slate-900">
              {localStats.readingCount} / {localStats.completenessPercent}%
            </div>
            <p className="text-slate-500">
              {localStats.missingSensors.length === 0
                ? 'جميع المستشعرات الخمسة ترسل'
                : `ناقص: ${localStats.missingSensors.join('، ')}`}
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-slate-500">النبض (متوسط / مقارنة بالسابق)</span>
            <div className="font-mono tabular-nums text-lg font-semibold text-slate-900">
              {localStats.heartRate.mean !== null ? `${localStats.heartRate.mean} BPM` : '—'}
            </div>
            <p className="text-slate-500 font-mono">
              {localStats.heartRate.deltaVsPrevious !== null
                ? `Δ ${localStats.heartRate.deltaVsPrevious >= 0 ? '+' : ''}${localStats.heartRate.deltaVsPrevious} BPM`
                : 'بيانات المقارنة غير كافية'}
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-slate-500">الأكسجين SpO2 (أدنى / متوسط)</span>
            <div className="font-mono tabular-nums text-lg font-semibold text-slate-900">
              {localStats.spo2.mean !== null ? `${localStats.spo2.mean}%` : '—'}
            </div>
            <p className="text-slate-500 font-mono">
              {localStats.spo2.min !== null ? `الأدنى: ${localStats.spo2.min}%` : 'غير متاح'}
            </p>
          </div>

          <div className="space-y-1">
            <span className="text-slate-500">إشارة ECG (الانحراف المعياري)</span>
            <div className="font-mono tabular-nums text-lg font-semibold text-slate-900">
              {localStats.ecg.stdDev !== null ? localStats.ecg.stdDev : '—'}
            </div>
            <p className="text-slate-500">
              {!localStats.ecg.available
                ? 'لا توجد عينات ECG'
                : localStats.ecg.flatlineSuspected
                ? 'تنبيه: تسطّح محتمل في الموجة'
                : 'تباين الإشارة ظاهر'}
            </p>
          </div>
        </div>
      </section>

      {/* AI Narrative Report Output */}
      {activeReport ? (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">التقرير التحليلي العربي</h2>
              <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                <span>{activeReport.timeframeLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{formatDateTimeAr(activeReport.timestamp)}</span>
                {activeReport.isTestSimulation && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-700 font-medium">مبني على بيانات فحص تقني</span>
                  </>
                )}
              </div>
            </div>
            <span className="text-xs text-emerald-700 font-medium flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              مكتمل
            </span>
          </div>

          <div className="space-y-4 text-sm text-slate-800 leading-relaxed">
            <div>
              <h3 className="text-xs font-semibold text-slate-500 mb-1.5">الملخص التحليلي العام والمقارنة الزمنية</h3>
              <p>{activeReport.narrative.summary_ar}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
              <div className="space-y-1.5 border-t border-slate-100 pt-3">
                <h3 className="text-xs font-semibold text-slate-500">تخطيط القلب وتغير النبض</h3>
                <p className="text-sm">{activeReport.narrative.ecg_and_rhythm_note_ar}</p>
              </div>
              <div className="space-y-1.5 border-t border-slate-100 pt-3">
                <h3 className="text-xs font-semibold text-slate-500">تشبع الأكسجين وضغط الدم</h3>
                <p className="text-sm">{activeReport.narrative.oxygen_and_bp_note_ar}</p>
              </div>
              <div className="space-y-1.5 border-t border-slate-100 pt-3">
                <h3 className="text-xs font-semibold text-slate-500">الربط بين المؤشرات المتوفرة</h3>
                <p className="text-sm">{activeReport.narrative.sensor_correlation_ar}</p>
              </div>
              <div className="space-y-1.5 border-t border-slate-100 pt-3">
                <h3 className="text-xs font-semibold text-slate-500">تقييم المؤشرات العصبية الوعائية (غير تشخيصي)</h3>
                <p className="text-sm">{activeReport.narrative.neurovascular_note_ar}</p>
              </div>
            </div>

            {activeReport.narrative.abnormal_findings_ar.length > 0 && (
              <div className="border-t border-slate-100 pt-4">
                <h3 className="text-xs font-semibold text-slate-500 mb-2">التغيرات غير الطبيعية أو الاتجاهات المتدهورة</h3>
                <ul className="list-disc list-inside space-y-1 text-sm text-slate-800">
                  {activeReport.narrative.abnormal_findings_ar.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="border-t border-slate-100 pt-4">
              <h3 className="text-xs font-semibold text-slate-500 mb-2">خطوات المتابعة المقترحة</h3>
              <ul className="list-disc list-inside space-y-1 text-sm text-slate-800">
                {activeReport.narrative.recommended_actions_ar.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <h3 className="text-xs font-semibold text-amber-800 mb-2">حدود البيانات المتاحة</h3>
              <ul className="list-disc list-inside space-y-1 text-xs text-slate-600">
                {activeReport.narrative.data_limitations_ar.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          <p className="pt-3 border-t border-slate-100 text-[11px] text-slate-500">
            {activeReport.disclaimer}
          </p>
        </section>
      ) : (
        <section className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center">
          <p className="text-sm font-medium text-slate-700">لم يُنشأ تقرير تحليلي ذكي بعد</p>
          <p className="text-xs text-slate-500 mt-1">
            عند توفر قراءات في السجل، اضغط على «تشغيل التحليل الذكي الآن» لتوليد تقرير عربي شامل عبر الخادم الآمن.
          </p>
        </section>
      )}

      {/* Saved AI History */}
      {aiHistory.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Clock className="w-4 h-4 text-slate-500" />
            سجل التحليلات السابقة (Firestore: ai_analysis)
          </div>
          <div className="divide-y divide-slate-100">
            {aiHistory.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveReport(item)}
                className="w-full text-right px-5 py-3 hover:bg-slate-50 flex items-center justify-between gap-4 cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 truncate">
                    {item.timeframeLabel} — {item.stats.readingCount} قراءة
                  </div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {item.narrative.summary_ar}
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-400 shrink-0">
                  {formatDateTimeAr(item.timestamp)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
