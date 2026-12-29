import { Cpu, BatteryCharging, Activity, CheckCircle2, XCircle } from 'lucide-react';
import { SENSOR_REGISTRY } from '../config/sensors';
import type { DeviceStatus, VitalReading } from '../types/medical';
import { formatDateTimeAr } from '../services/clinicalRules';

interface DeviceManagementViewProps {
  deviceStatus: DeviceStatus | null;
  latest: VitalReading | null;
  freshness: 'online' | 'stale' | 'offline' | 'awaiting';
}

export function DeviceManagementView({ deviceStatus, latest, freshness }: DeviceManagementViewProps) {
  const connectedSensors = SENSOR_REGISTRY.filter((s) => s.hasData(latest));
  const silentSensors = SENSOR_REGISTRY.filter((s) => !s.hasData(latest));

  const coreKeys = ['ad8232', 'max30102_hr', 'max30102_spo2', 'blood_pressure', 'mpu6050'];
  const corePresent = SENSOR_REGISTRY.filter((s) => coreKeys.includes(s.key) && s.hasData(latest)).length;
  const completenessPercent = latest ? Math.round((corePresent / coreKeys.length) * 100) : 0;

  const qualityLabel = !latest
    ? 'غير متاحة (لا توجد بيانات)'
    : completenessPercent === 100
    ? 'ممتازة (جميع المؤشرات متوفرة)'
    : completenessPercent >= 60
    ? 'جيدة (بعض المستشعرات الاختيارية غير موصولة)'
    : 'منخفضة (بيانات ناقصة)';

  const batteryVal = latest?.battery ?? deviceStatus?.battery ?? null;

  const freshnessMap = {
    online: { text: 'متصل ويستقبل البيانات', cls: 'text-emerald-700' },
    stale: { text: 'تأخر في الإرسال', cls: 'text-amber-700' },
    offline: { text: 'منقطع', cls: 'text-red-700' },
    awaiting: { text: 'بانتظار أول اتصال', cls: 'text-slate-600' },
  }[freshness];

  return (
    <div className="space-y-6">
      {/* Device Overview KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>معرّف الجهاز</span>
            <Cpu className="w-4 h-4 text-[#0F4C81]" />
          </div>
          <div className="mt-2 font-mono text-xl font-semibold text-slate-900">device_001</div>
          <div className={`mt-1 text-xs font-medium ${freshnessMap.cls}`}>{freshnessMap.text}</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs text-slate-500">آخر إرسال وارد</div>
          <div className="mt-2 font-mono text-sm font-semibold text-slate-900 leading-snug">
            {formatDateTimeAr(latest?.timestamp ?? deviceStatus?.last_update ?? null)}
          </div>
          <div className="mt-1 text-xs text-slate-500">مزامنة تلقائية عبر NTP / HTTPS</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>اكتمال القراءات</span>
            <Activity className="w-4 h-4 text-[#0D9488]" />
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900">
            {completenessPercent}%
          </div>
          <div className="mt-1 text-xs text-slate-500">{qualityLabel}</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>حالة البطارية</span>
            <BatteryCharging className="w-4 h-4 text-slate-600" />
          </div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900">
            {typeof batteryVal === 'number' ? `${Math.round(batteryVal)}%` : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {typeof batteryVal === 'number' ? 'مرسلة من ESP32' : 'غير مُرسلة من الجهاز (null)'}
          </div>
        </div>
      </section>

      {/* Connected vs Silent Sensors Summary */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700" />
            المستشعرات التي ترسل بيانات حالياً ({connectedSensors.length})
          </h2>
          {connectedSensors.length === 0 ? (
            <p className="text-xs text-slate-400">لا يوجد مستشعر يرسل بيانات حالياً.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-xs">
              {connectedSensors.map((s) => (
                <li key={s.key} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">{s.name}</div>
                    <div className="text-slate-500 font-mono">{s.hardware} · {s.interfaceType}</div>
                  </div>
                  <span className="font-mono font-semibold text-emerald-700">{s.extractValue(latest)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <XCircle className="w-4 h-4 text-slate-400" />
            المستشعرات الصامتة أو غير المربوطة ({silentSensors.length})
          </h2>
          <ul className="divide-y divide-slate-100 text-xs">
            {silentSensors.map((s) => (
              <li key={s.key} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-slate-800">{s.name}</div>
                  <div className="text-slate-500 font-mono">{s.pins}</div>
                </div>
                <span className="text-slate-400">لا يرسل بيانات</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Extensible Sensor Registry Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">سجل المستشعرات القابل للتوسع مستقبلاً</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            تم تصميم الموقع عبر ملف السجل المستقل <code className="font-mono text-slate-700">src/config/sensors.ts</code> لإضافة أي مستشعر مستقبلاً دون إعادة بناء النظام.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-right font-medium px-4 py-3">المستشعر</th>
                <th className="text-right font-medium px-4 py-3">الشريحة</th>
                <th className="text-right font-medium px-4 py-3">واجهة الربط</th>
                <th className="text-right font-medium px-4 py-3">المنافذ</th>
                <th className="text-right font-medium px-4 py-3">الوحدة</th>
                <th className="text-right font-medium px-4 py-3">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {SENSOR_REGISTRY.map((s) => {
                const active = s.hasData(latest);
                return (
                  <tr key={s.key} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-medium text-slate-900">{s.name}</td>
                    <td className="px-4 py-3 font-mono text-slate-700">{s.hardware}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{s.interfaceType}</td>
                    <td className="px-4 py-3 font-mono text-slate-600" dir="ltr">{s.pins}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{s.unit}</td>
                    <td className={`px-4 py-3 font-medium ${active ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {active ? 'نشط' : 'غير متصل'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Latest Raw JSON Packet */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">أحدث حزمة JSON مستلمة كما وصلت من الجهاز</h2>
        <pre
          dir="ltr"
          className="bg-slate-950 text-slate-100 text-xs font-mono rounded-lg p-4 overflow-x-auto leading-relaxed max-h-72"
        >
          {latest ? JSON.stringify(latest, null, 2) : '// بانتظار استقبال أول حزمة JSON من device_001'}
        </pre>
      </section>
    </div>
  );
}
