import { useState } from 'react';
import { Bell, Stethoscope, Wrench, Check } from 'lucide-react';
import type { MedicalAlert } from '../types/medical';
import { formatDateTimeAr, RISK_META } from '../services/clinicalRules';

interface AlertsViewProps {
  alerts: MedicalAlert[];
  onAcknowledge: (id: string) => void;
}

export function AlertsView({ alerts, onAcknowledge }: AlertsViewProps) {
  const [filter, setFilter] = useState<'all' | 'medical' | 'technical' | 'unacked'>('all');

  const filtered = alerts.filter((a) => {
    if (filter === 'medical') return a.category === 'medical';
    if (filter === 'technical') return a.category === 'technical';
    if (filter === 'unacked') return !a.acknowledged;
    return true;
  });

  const medCount = alerts.filter((a) => a.category === 'medical').length;
  const techCount = alerts.filter((a) => a.category === 'technical').length;
  const unackedCount = alerts.filter((a) => !a.acknowledged).length;

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">تنبيهات غير مراجعة</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-red-700 mt-1">{unackedCount}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Stethoscope className="w-3.5 h-3.5 text-slate-400" />
            التنبيهات الطبية
          </div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">{medCount}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <Wrench className="w-3.5 h-3.5 text-slate-400" />
            التنبيهات التقنية
          </div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">{techCount}</div>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Bell className="w-4 h-4 text-[#0F4C81]" />
            <span>سجل التنبيهات الفورية</span>
          </div>

          <div className="flex gap-1 p-1 bg-slate-100 rounded-lg">
            {([
              ['all', 'الكل'],
              ['medical', 'طبية'],
              ['technical', 'تقنية'],
              ['unacked', 'غير مراجعة'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  filter === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            لا توجد تنبيهات مطابقة للتصفية الحالية.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((alert) => {
              const meta = RISK_META[alert.severity];
              return (
                <div
                  key={alert.id}
                  className={`px-5 py-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 ${
                    alert.acknowledged ? 'opacity-65' : ''
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      <span className={`font-mono font-bold ${meta.textClass}`}>{meta.labelEn}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700">
                        {alert.category === 'medical' ? 'تنبيه طبي' : 'تنبيه تقني'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-slate-500">{formatDateTimeAr(alert.timestamp)}</span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900">{alert.title}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{alert.detail}</p>
                    <div className="text-xs text-slate-500 font-mono">
                      {alert.metric}: {alert.value}
                    </div>
                  </div>

                  <div className="shrink-0">
                    {alert.acknowledged ? (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium">
                        <Check className="w-3.5 h-3.5" />
                        تمت المراجعة
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onAcknowledge(alert.id)}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        تأكيد المراجعة
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
