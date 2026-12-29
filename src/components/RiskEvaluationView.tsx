import { HeartPulse, Activity, Wind, AlertOctagon, Brain, Info } from 'lucide-react';
import type { AlertThresholds, RiskLevel, VitalReading } from '../types/medical';
import { computeLocalStats, RISK_META } from '../services/clinicalRules';

interface RiskEvaluationViewProps {
  readings: VitalReading[];
  thresholds: AlertThresholds;
}

export function RiskEvaluationView({ readings, thresholds }: RiskEvaluationViewProps) {
  const stats = computeLocalStats(readings, thresholds);
  const overall = RISK_META[stats.riskIndicators.overall];

  const domains: Array<{
    title: string;
    subtitle: string;
    level: RiskLevel;
    evidence: string;
    icon: typeof HeartPulse;
  }> = [
    {
      title: 'صحة القلب العامة',
      subtitle: 'تقييم معدل النبض وضغط الدم المتوفرين',
      level: stats.riskIndicators.cardiacHealth,
      evidence:
        stats.heartRate.latest !== null
          ? `النبض الحالي: ${stats.heartRate.latest} BPM${
              stats.bloodPressure.available
                ? ` · الضغط: ${stats.bloodPressure.latestSystolic}/${stats.bloodPressure.latestDiastolic} mmHg`
                : ' · ضغط الدم غير متوفر'
            }`
          : 'لا توجد قراءات نبض أو ضغط بعد.',
      icon: HeartPulse,
    },
    {
      title: 'اضطرابات النظم القلبي',
      subtitle: 'رصد التذبذب الكبير في معدل ضربات القلب عبر القراءات الأخيرة',
      level: stats.riskIndicators.arrhythmiaFlags,
      evidence:
        stats.heartRate.min !== null && stats.heartRate.max !== null
          ? `المدى المسجل: ${stats.heartRate.min} إلى ${stats.heartRate.max} BPM (متوسط ${stats.heartRate.mean})`
          : 'تحتاج هذه الفئة إلى 6 قراءات نبض متتالية على الأقل.',
      icon: Activity,
    },
    {
      title: 'مؤشرات نقص الأكسجين',
      subtitle: 'مراقبة انخفاض تشبع الأكسجين في الدم SpO2',
      level: stats.riskIndicators.hypoxiaIndicators,
      evidence:
        stats.spo2.latest !== null
          ? `أحدث قراءة SpO2: ${stats.spo2.latest}% (أدنى قراءة: ${stats.spo2.min}%)`
          : 'لا توجد قراءات SpO2 متوفرة بعد.',
      icon: Wind,
    },
    {
      title: 'التغيرات القلبية غير الطبيعية',
      subtitle: 'مقارنة النصف الحالي بالسابق ومراقبة استقرار موجة ECG',
      level: stats.riskIndicators.abnormalCardiacChanges,
      evidence: stats.ecg.available
        ? `عينات ECG: ${stats.ecg.samplesCount} · الانحراف المعياري: ${stats.ecg.stdDev ?? '—'}${
            stats.ecg.flatlineSuspected ? ' (اشتباه تسطح)' : ''
          }`
        : 'بانتظار إشارة تخطيط القلب AD8232.',
      icon: AlertOctagon,
    },
    {
      title: 'مؤشرات تستدعي تقييماً عصبياً وعائياً',
      subtitle: 'اجتماع ارتفاع الضغط أو تغيرات حادة مع تسارع/فقدان توازن (ليس تشخيصاً)',
      level: stats.riskIndicators.neurovascularEvaluationFlags,
      evidence: `الحركة القصوى: ${
        stats.motion.maxMagnitudeG !== null ? `${stats.motion.maxMagnitudeG} g` : 'غير متاحة'
      } · ضغط الدم: ${
        stats.bloodPressure.available
          ? `${stats.bloodPressure.latestSystolic}/${stats.bloodPressure.latestDiastolic} mmHg`
          : 'غير مربوط'
      }`,
      icon: Brain,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Overall Status Summary */}
      <section className={`border rounded-xl p-6 ${overall.bgClass} ${overall.borderClass}`}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-600">التصنيف الإجمالي الحالي لمؤشرات التنبيه</div>
            <div className={`mt-1 text-2xl font-bold tracking-tight ${overall.textClass}`}>
              {overall.labelEn} · {overall.labelAr}
            </div>
            <p className="mt-1 text-xs text-slate-700">{overall.descriptionAr}</p>
          </div>
          <div className="text-xs text-slate-600 font-mono tabular-nums space-y-0.5">
            <div>القراءات المحلّلة: {stats.readingCount}</div>
            <div>اكتمال البيانات: {stats.completenessPercent}%</div>
          </div>
        </div>
      </section>

      {/* Mandatory Medical Disclaimer */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex items-start gap-3">
        <Info className="w-5 h-5 text-[#0F4C81] shrink-0 mt-0.5" />
        <div className="space-y-1 text-xs text-slate-700 leading-relaxed">
          <div className="font-semibold text-slate-900">تنبيه طبي وأخلاقي مهم جداً</div>
          <p>
            لا تُعد مستويات التنبيه المعروضة هنا تشخيصاً طبياً للجلطة القلبية أو السكتة الدماغية، ولا يدّعي النظام القدرة على التنبؤ المؤكد بهما، كما لا يعرض نسب دقة أو احتمالات طبية مصطنعة. الغرض الوحيد هو لفت الانتباه إلى التغيرات غير المعتادة لدعم طلب التقييم الطبي المختص عند اللزوم.
          </p>
        </div>
      </section>

      {/* 5 Risk Domains */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {domains.map((d) => {
          const Icon = d.icon;
          const meta = RISK_META[d.level];
          return (
            <div key={d.title} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{d.title}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">{d.subtitle}</p>
                  </div>
                </div>
                <span className={`text-xs font-bold font-mono whitespace-nowrap shrink-0 ${meta.textClass}`}>
                  {meta.labelEn}
                </span>
              </div>
              <div className={`text-xs rounded-lg px-3 py-2 border ${meta.bgClass} ${meta.borderClass} ${meta.textClass}`}>
                <span className="font-semibold">{meta.labelAr}: </span>
                <span className="text-slate-800">{d.evidence}</span>
              </div>
            </div>
          );
        })}
      </section>

      {/* Severity Reference Table */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">دليل مستويات التنبيه المعتمدة في النظام</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {(['NORMAL', 'WARNING', 'HIGH RISK', 'CRITICAL'] as const).map((lvl) => {
            const m = RISK_META[lvl];
            return (
              <div key={lvl} className={`rounded-lg border p-3 ${m.bgClass} ${m.borderClass}`}>
                <div className={`font-mono font-bold ${m.textClass}`}>{m.labelEn}</div>
                <div className="font-semibold text-slate-900 mt-0.5">{m.labelAr}</div>
                <p className="text-slate-700 mt-1 leading-relaxed">{m.descriptionAr}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Limitations */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
        <h2 className="text-sm font-semibold text-slate-900">حدود البيانات الحالية</h2>
        <ul className="list-disc list-inside space-y-1 text-xs text-slate-600 leading-relaxed">
          {stats.dataLimitations.map((lim, i) => (
            <li key={i}>{lim}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
