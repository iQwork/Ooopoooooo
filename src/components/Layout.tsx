import { useState, type ReactNode } from 'react';
import {
  Activity,
  BrainCircuit,
  ShieldAlert,
  FileText,
  Bell,
  Cpu,
  Cable,
  Settings,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import type { ActiveRoute, VitalReading } from '../types/medical';

interface LayoutProps {
  activeRoute: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
  unacknowledgedAlertsCount: number;
  deviceFreshness: 'online' | 'stale' | 'offline' | 'awaiting';
  firebaseConfigured: boolean;
  simulationActive: boolean;
  activeDataSource?: VitalReading['data_source'] | null;
  onLogout: () => void;
  adminLabel: string;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: ActiveRoute; label: string; icon: typeof Activity }> = [
  { id: 'dashboard', label: 'لوحة المراقبة', icon: Activity },
  { id: 'ai-analysis', label: 'محرك التحليل الذكي', icon: BrainCircuit },
  { id: 'risk', label: 'تقييم المخاطر', icon: ShieldAlert },
  { id: 'reports', label: 'التقارير الذكية', icon: FileText },
  { id: 'alerts', label: 'سجل التنبيهات', icon: Bell },
  { id: 'device', label: 'إدارة الجهاز', icon: Cpu },
  { id: 'hardware', label: 'دليل ربط ESP32', icon: Cable },
  { id: 'settings', label: 'إعدادات Firebase', icon: Settings },
];

const ROUTE_TITLES: Record<ActiveRoute, string> = {
  dashboard: 'لوحة المراقبة الحيوية المباشرة',
  'ai-analysis': 'AI MEDICAL ANALYSIS ENGINE',
  risk: 'تقييم مؤشرات المخاطر (غير تشخيصي)',
  reports: 'التقارير التحليلية وتصدير PDF',
  alerts: 'مركز التنبيهات الطبية والتقنية',
  device: 'إدارة الجهاز والمستشعرات',
  hardware: 'دليل العتاد والتوصيل بـ ESP32',
  settings: 'إعدادات Firebase والنظام',
};

const FRESHNESS_LABEL: Record<LayoutProps['deviceFreshness'], { text: string; color: string }> = {
  online: { text: 'متصل ويستقبل البيانات', color: 'text-emerald-700' },
  stale: { text: 'تأخر في وصول البيانات', color: 'text-amber-700' },
  offline: { text: 'منقطع عن الإرسال', color: 'text-red-700' },
  awaiting: { text: 'بانتظار أول قراءة', color: 'text-slate-500' },
};

export function Layout({
  activeRoute,
  onNavigate,
  unacknowledgedAlertsCount,
  deviceFreshness,
  firebaseConfigured,
  simulationActive,
  activeDataSource,
  onLogout,
  adminLabel,
  children,
}: LayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSelect = (route: ActiveRoute) => {
    onNavigate(route);
    setMobileMenuOpen(false);
  };

  const freshness = FRESHNESS_LABEL[deviceFreshness];

  return (
    <div className="min-h-screen bg-[#F4F7FA] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 lg:right-0 bg-white border-l border-slate-200 z-30">
        <div className="px-5 py-5 border-b border-slate-200">
          <div className="text-sm font-bold tracking-tight text-[#0F4C81] leading-snug">
            SMART MEDICAL
          </div>
          <div className="text-xs text-slate-500 mt-0.5">نظام المراقبة الطبية الذكي</div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#0F4C81] text-white font-medium'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'alerts' && unacknowledgedAlertsCount > 0 && (
                  <span
                    className={`font-mono tabular-nums text-xs font-semibold ${
                      active ? 'text-white' : 'text-red-700'
                    }`}
                  >
                    {unacknowledgedAlertsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="text-xs text-slate-500 space-y-1">
            <div className="flex items-center justify-between">
              <span>المريض</span>
              <span className="font-mono text-slate-800">patient_001</span>
            </div>
            <div className="flex items-center justify-between">
              <span>الجهاز</span>
              <span className="font-mono text-slate-800">device_001</span>
            </div>
            <div className="flex items-center justify-between">
              <span>قاعدة البيانات</span>
              <span className={firebaseConfigured ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'}>
                {firebaseConfigured ? 'Firebase متصل' : 'غير مهيّأ بعد'}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-600 truncate">{adminLabel}</span>
            <button
              type="button"
              onClick={onLogout}
              className="flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-red-700 px-2 py-1.5 rounded-md hover:bg-red-50 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              title="تسجيل الخروج"
            >
              <LogOut className="w-3.5 h-3.5" />
              خروج
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full border-l border-slate-200 flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-bold text-[#0F4C81]">SMART MEDICAL</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-md"
                aria-label="إغلاق القائمة"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeRoute === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item.id)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm cursor-pointer ${
                      active ? 'bg-[#0F4C81] text-white font-medium' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {item.id === 'alerts' && unacknowledgedAlertsCount > 0 && (
                      <span className="font-mono text-xs font-semibold">{unacknowledgedAlertsCount}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 flex items-center justify-between">
              <span className="text-xs text-slate-600 truncate">{adminLabel}</span>
              <button
                type="button"
                onClick={onLogout}
                className="flex items-center gap-1.5 text-xs font-medium text-red-700 px-2.5 py-1.5 rounded-md hover:bg-red-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                خروج
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:mr-64 flex flex-col min-w-0">
        {/* Clean Top Bar (3 zones max, no pill clutter) */}
        <header className="no-print sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -mr-2 text-slate-600 hover:text-slate-900 rounded-md"
              aria-label="فتح القائمة"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
              {ROUTE_TITLES[activeRoute]}
            </h1>
          </div>

          <div className="hidden sm:flex items-center gap-3 text-xs text-slate-500 shrink-0 whitespace-nowrap">
            <span className={`font-medium ${freshness.color}`}>{freshness.text}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-600">patient_001</span>
          </div>

          <button
            type="button"
            onClick={() => handleSelect('alerts')}
            className="flex items-center gap-2 text-xs font-medium text-slate-700 hover:text-[#0F4C81] px-3 py-2 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Bell className="w-4 h-4" />
            <span className="hidden sm:inline">التنبيهات</span>
            {unacknowledgedAlertsCount > 0 && (
              <span className="font-mono tabular-nums text-red-700 font-semibold">
                ({unacknowledgedAlertsCount})
              </span>
            )}
          </button>
        </header>

        {/* Honest Simulation Banner — visible for both local test mode and incoming test_simulation packets */}
        {(simulationActive || activeDataSource === 'test_simulation') && (
          <div className="no-print bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">
              تنبيه: مصدر البيانات المعروض حالياً هو <code className="font-mono font-semibold">test_simulation</code> — هذه بيانات محاكاة/فحص تقني وليست قياسات طبية حقيقية للمريض.
            </span>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
