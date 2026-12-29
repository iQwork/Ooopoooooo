import { Activity, HeartPulse, Wind, Gauge, Compass, Play, Square, AlertCircle } from 'lucide-react';
import type { ActiveRoute, MedicalAlert, PatientProfile, VitalReading } from '../types/medical';
import { formatTimeAr, formatDateTimeAr } from '../services/clinicalRules';
import {
  ECGChart,
  HeartRateChart,
  SpO2Chart,
  BloodPressureChart,
  MotionChart,
} from './charts/LiveCharts';

interface DashboardViewProps {
  latest: VitalReading | null;
  history: VitalReading[];
  deviceFreshness: 'online' | 'stale' | 'offline' | 'awaiting';
  firebaseConfigured: boolean;
  patientProfile: PatientProfile;
  alerts: MedicalAlert[];
  simulationActive: boolean;
  onToggleSimulation: () => void;
  onNavigate: (route: ActiveRoute) => void;
}

const CONNECTION_LABELS: Record<DashboardViewProps['deviceFreshness'], { label: string; sub: string; color: string }> = {
  online: { label: 'متصل لحظياً', sub: 'تستقبل اللوحة حزم المستشعرات دون تحديث الصفحة', color: 'text-emerald-700' },
  stale: { label: 'بيانات متأخرة', sub: 'مرّ أكثر من الحد المحدد منذ آخر قراءة واردة', color: 'text-amber-700' },
  offline: { label: 'منقطع', sub: 'توقف وصول القراءات — افحص ESP32 والشبكة', color: 'text-red-700' },
  awaiting: { label: 'بانتظار الاتصال', sub: 'لم تصل قراءات حقيقية من device_001 بعد', color: 'text-slate-700' },
};

function getDataSourceMeta(source: VitalReading['data_source'] | undefined | null): {
  code: string;
  label: string;
  colorClass: string;
} {
  if (source === 'test_simulation') {
    return {
      code: 'test_simulation',
      label: 'محاكاة / فحص تقني (غير حقيقي)',
      colorClass: 'text-amber-800',
    };
  }
  if (source === 'firebase') {
    return {
      code: 'firebase',
      label: 'سجل محفوظ من Firestore',
      colorClass: 'text-[#0F4C81]',
    };
  }
  if (source === 'real_sensor' || source === 'esp32') {
    return {
      code: 'real_sensor',
      label: 'مستشعر حقيقي (ESP32)',
      colorClass: 'text-emerald-700',
    };
  }
  return {
    code: '—',
    label: 'بانتظار مصدر بيانات',
    colorClass: 'text-slate-500',
  };
}

export function DashboardView({
  latest,
  history,
  deviceFreshness,
  firebaseConfigured,
  patientProfile,
  alerts,
  simulationActive,
  onToggleSimulation,
  onNavigate,
}: DashboardViewProps) {
  const conn = CONNECTION_LABELS[deviceFreshness];
  const unacked = alerts.filter((a) => !a.acknowledged).length;

  const motionMag =
    latest?.motion
      ? Math.sqrt(latest.motion.x ** 2 + latest.motion.y ** 2 + latest.motion.z ** 2).toFixed(2)
      : null;

  const recentRows = [...history].reverse().slice(0, 12);

  return (
    <div className="space-y-6">
      {/* Operational Ribbon */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <span className="font-medium text-slate-900">{patientProfile.full_name || 'مريض غير مسمى'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">patient_001</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">device_001</span>
            <span aria-hidden="true">·</span>
            <span>آخر قراءة: <span className="font-mono text-slate-700">{formatTimeAr(latest?.timestamp ?? null)}</span></span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className={`font-semibold ${conn.color}`}>{conn.label}</span>
            <span className="text-slate-500 text-xs">{conn.sub}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            {(() => {
              const srcMeta = getDataSourceMeta(latest?.data_source);
              return (
                <span className={`text-xs font-medium ${srcMeta.colorClass}`}>
                  المصدر: <code className="font-mono font-semibold" dir="ltr">{srcMeta.code}</code> ({srcMeta.label})
                </span>
              );
            })()}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!firebaseConfigured && (
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="px-3.5 py-2 text-xs font-medium text-[#0F4C81] border border-[#0F4C81]/30 hover:bg-[#0F4C81]/5 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              إدخال إعدادات Firebase
            </button>
          )}
          <button
            type="button"
            onClick={onToggleSimulation}
            className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              simulationActive
                ? 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {simulationActive ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {simulationActive ? 'إيقاف الفحص التقني' : 'تشغيل فحص تقني (تجريبي)'}
          </button>
        </div>
      </section>

      {/* Honest Empty Notice when awaiting hardware */}
      {!latest && (
        <section className="bg-white border border-dashed border-slate-300 rounded-xl p-6 text-center space-y-2">
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-100 text-slate-600">
            <AlertCircle className="w-5 h-5" />
          </div>
          <h2 className="text-sm font-semibold text-slate-900">لا توجد قراءات طبية مستلمة بعد</h2>
          <p className="text-xs text-slate-500 max-w-xl mx-auto leading-relaxed">
            لا يعرض النظام أي أرقام وهمية على أنها بيانات مريض حقيقية. لبدء البث المباشر، أدخل إعدادات Firebase واربط جهاز ESP32 كما هو موضح في صفحة دليل العتاد، أو فعّل «الفحص التقني» أعلاه لاختبار الرسوم البيانية والتنبيهات فقط.
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('hardware')}
              className="px-4 py-2 text-xs font-medium bg-[#0F4C81] text-white rounded-lg hover:bg-[#0B3A63] transition-colors cursor-pointer"
            >
              عرض طريقة ربط ESP32 والمستشعرات
            </button>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="px-4 py-2 text-xs font-medium border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              مراجعة إعدادات Cloud Firestore
            </button>
          </div>
        </section>
      )}

      {/* Primary Vital KPI Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>معدل ضربات القلب</span>
            <HeartPulse className="w-4 h-4 text-[#0F4C81]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2" dir="ltr">
            <span className="font-mono tabular-nums text-3xl font-semibold text-slate-900">
              {typeof latest?.heart_rate === 'number' ? latest.heart_rate : '—'}
            </span>
            <span className="font-mono text-xs text-slate-400">BPM</span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            MAX30102 · {typeof latest?.heart_rate === 'number' ? 'متاح' : 'بانتظار قراءة'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>تشبع الأكسجين (SpO2)</span>
            <Wind className="w-4 h-4 text-[#0D9488]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2" dir="ltr">
            <span className="font-mono tabular-nums text-3xl font-semibold text-slate-900">
              {typeof latest?.spo2 === 'number' ? latest.spo2 : '—'}
            </span>
            <span className="font-mono text-xs text-slate-400">%</span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            MAX30102 · {typeof latest?.spo2 === 'number' ? 'متاح' : 'بانتظار قراءة'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>ضغط الدم</span>
            <Gauge className="w-4 h-4 text-orange-700" />
          </div>
          <div className="mt-3 flex items-baseline gap-2" dir="ltr">
            <span className="font-mono tabular-nums text-3xl font-semibold text-slate-900">
              {typeof latest?.systolic === 'number' && typeof latest?.diastolic === 'number'
                ? `${latest.systolic}/${latest.diastolic}`
                : '—/—'}
            </span>
            <span className="font-mono text-xs text-slate-400">mmHg</span>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {typeof latest?.systolic === 'number' ? 'مستشعر ضغط متاح' : 'غير مربوط حالياً (null)'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>التسارع والحركة</span>
            <Compass className="w-4 h-4 text-slate-600" />
          </div>
          <div className="mt-3 flex items-baseline gap-2" dir="ltr">
            <span className="font-mono tabular-nums text-3xl font-semibold text-slate-900">
              {motionMag ?? '—'}
            </span>
            <span className="font-mono text-xs text-slate-400">g</span>
          </div>
          <div className="mt-2 text-xs text-slate-500" dir="ltr">
            {latest?.motion
              ? `X:${latest.motion.x} · Y:${latest.motion.y} · Z:${latest.motion.z}`
              : 'MPU6050 · بانتظار قراءة'}
          </div>
        </div>
      </section>

      {/* Live ECG Trace */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#0D9488]" />
              مخطط تخطيط القلب المباشر (ECG — AD8232)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              قناة واحدة من المنفذ التناظري GPIO 34 · {latest?.ecg?.length ? `${latest.ecg.length} عينة في الحزمة الحالية` : 'لا توجد عينات واردة'}
            </p>
          </div>
          {unacked > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="text-xs font-medium text-red-700 hover:underline cursor-pointer"
            >
              يوجد {unacked} تنبيه غير مراجع ←
            </button>
          )}
        </div>

        <ECGChart samples={latest?.ecg ?? []} height={230} />
      </section>

      {/* Secondary Vital Trend Charts */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">تغيّر معدل ضربات القلب (BPM)</h3>
            <span className="text-xs text-slate-400 font-mono">MAX30102</span>
          </div>
          <HeartRateChart readings={history.slice(-40)} height={210} />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">تغيّر تشبع الأكسجين (SpO2 %)</h3>
            <span className="text-xs text-slate-400 font-mono">MAX30102</span>
          </div>
          <SpO2Chart readings={history.slice(-40)} height={210} />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">مخطط ضغط الدم (SYS / DIA)</h3>
            <span className="text-xs text-slate-400 font-mono">mmHg</span>
          </div>
          <BloodPressureChart readings={history.slice(-40)} height={210} />
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">بيانات الحركة والتسارع (X / Y / Z)</h3>
            <span className="text-xs text-slate-400 font-mono">MPU6050</span>
          </div>
          <MotionChart readings={history.slice(-40)} height={210} />
        </div>
      </section>

      {/* Historical Readings Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">سجل القراءات السابقة</h3>
            <p className="text-xs text-slate-500 mt-0.5">القراءات الخام محفوظة كما وردت من المستشعرات دون تعديل</p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">{history.length} قراءة</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <th className="text-right font-medium px-4 py-3">الوقت</th>
                <th className="text-right font-medium px-4 py-3">النبض (BPM)</th>
                <th className="text-right font-medium px-4 py-3">SpO2 (%)</th>
                <th className="text-right font-medium px-4 py-3">الضغط (mmHg)</th>
                <th className="text-right font-medium px-4 py-3">ECG</th>
                <th className="text-right font-medium px-4 py-3">الحركة (g)</th>
                <th className="text-right font-medium px-4 py-3">المصدر</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-400">
                    لا توجد قراءات مسجّلة حتى الآن.
                  </td>
                </tr>
              ) : (
                recentRows.map((row, idx) => {
                  const mag = row.motion
                    ? Math.sqrt(row.motion.x ** 2 + row.motion.y ** 2 + row.motion.z ** 2).toFixed(2)
                    : '—';
                  return (
                    <tr key={row.id ?? `${row.timestamp}_${idx}`} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-2.5 text-xs font-mono text-slate-700 whitespace-nowrap">
                        {formatDateTimeAr(row.timestamp)}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-900">
                        {row.heart_rate ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-900">
                        {row.spo2 ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-900">
                        {row.systolic !== null && row.diastolic !== null ? `${row.systolic}/${row.diastolic}` : '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-xs text-slate-600">
                        {row.ecg?.length ? `${row.ecg.length} عينة` : '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-xs text-slate-600">
                        {mag}
                      </td>
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                        {(() => {
                          const srcMeta = getDataSourceMeta(row.data_source);
                          return (
                            <span className={`font-medium ${srcMeta.colorClass}`}>
                              <code className="font-mono" dir="ltr">{srcMeta.code}</code>
                            </span>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
