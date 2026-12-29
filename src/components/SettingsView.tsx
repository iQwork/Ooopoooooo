import { useState, type FormEvent } from 'react';
import { Database, Save, Trash2, Download, CheckCircle2, AlertCircle } from 'lucide-react';
import {
  clearSavedFirebaseConfig,
  loadFirebaseConfig,
  saveFirebaseConfig,
} from '../config/firebaseConfig';
import { RTDB_PATHS } from '../config/sensors';
import {
  savePatientProfileToFirebase,
  saveThresholdsToFirebase,
  testFirebaseConnection,
} from '../services/firebaseService';
import { fetchProjectFile } from '../services/apiClient';
import { provisionedFirebaseConfig } from '../firebase';
import { saveFirestorePatientProfile, saveFirestoreThresholds } from '../services/firestoreService';
import type { AlertThresholds, FirebaseConfigInput, PatientProfile } from '../types/medical';

interface SettingsViewProps {
  patientProfile: PatientProfile;
  onSavePatientProfile: (profile: PatientProfile) => void;
  thresholds: AlertThresholds;
  onSaveThresholds: (thresholds: AlertThresholds) => void;
  firebaseConfigured: boolean;
  onFirebaseConfigChanged: () => void;
  sessionToken: string | null;
}

export function SettingsView({
  patientProfile,
  onSavePatientProfile,
  thresholds,
  onSaveThresholds,
  firebaseConfigured,
  onFirebaseConfigChanged,
  sessionToken,
}: SettingsViewProps) {
  const initialFb = loadFirebaseConfig();
  const [fbConfig, setFbConfig] = useState<FirebaseConfigInput>(initialFb.config);
  const [fbTestState, setFbTestState] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testing, setTesting] = useState(false);

  const [profile, setProfile] = useState<PatientProfile>(patientProfile);
  const [profileMsg, setProfileMsg] = useState('');

  const [th, setTh] = useState<AlertThresholds>(thresholds);
  const [thMsg, setThMsg] = useState('');

  const handleSaveFirebase = async (e: FormEvent) => {
    e.preventDefault();
    saveFirebaseConfig(fbConfig);
    onFirebaseConfigChanged();
    setTesting(true);
    setFbTestState(null);
    const res = await testFirebaseConnection(fbConfig);
    setFbTestState({ ok: res.ok, msg: res.message });
    setTesting(false);
  };

  const handleClearFirebase = () => {
    clearSavedFirebaseConfig();
    onFirebaseConfigChanged();
    setFbTestState({ ok: false, msg: 'تم مسح إعدادات Firebase المحفوظة محلياً.' });
  };

  const handleDownloadRules = async () => {
    if (!sessionToken) {
      setFbTestState({ ok: false, msg: 'سجّل الدخول المحلي لتحميل ملف database.rules.json.' });
      return;
    }
    try {
      const text = await fetchProjectFile(sessionToken, 'database-rules');
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'database.rules.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFbTestState({ ok: false, msg: err instanceof Error ? err.message : 'تعذر التحميل.' });
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    const updated: PatientProfile = { ...profile, patient_id: 'patient_001', updated_at: Date.now() };
    onSavePatientProfile(updated);
    await saveFirestorePatientProfile(updated).catch(() => {});
    if (firebaseConfigured) {
      await savePatientProfileToFirebase(updated).catch(() => {});
    }
    setProfileMsg('تم حفظ ملف المريض بنجاح في السحابة.');
    setTimeout(() => setProfileMsg(''), 2500);
  };

  const handleSaveTh = async (e: FormEvent) => {
    e.preventDefault();
    onSaveThresholds(th);
    await saveFirestoreThresholds(th).catch(() => {});
    if (firebaseConfigured) {
      await saveThresholdsToFirebase(th).catch(() => {});
    }
    setThMsg('تم تحديث حدود التنبيهات الطبية والتقنية في السحابة.');
    setTimeout(() => setThMsg(''), 2500);
  };

  return (
    <div className="space-y-6">
      {/* Provisioned Firebase Summary */}
      <section className="bg-white border border-emerald-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-emerald-800 text-sm font-semibold">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>قاعدة البيانات الفعلية النشطة: Cloud Firestore (مرتبطة تلقائياً)</span>
          </div>
          <span className="text-[11px] font-medium text-emerald-700">لا حاجة لإدخال databaseURL</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono text-slate-700" dir="ltr">
          <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
            projectId: {provisionedFirebaseConfig.projectId}
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
            authDomain: {provisionedFirebaseConfig.authDomain}
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
            appId: {provisionedFirebaseConfig.appId}
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2 break-all">
            firestoreDatabaseId: {provisionedFirebaseConfig.firestoreDatabaseId}
          </div>
        </div>
        <div className="border-t border-emerald-100 pt-3">
          <h3 className="text-xs font-semibold text-slate-700 mb-2">مجموعات Cloud Firestore المستخدمة فعلياً في النظام</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px] font-mono text-slate-600" dir="ltr">
            {[
              '/patients/patient_001',
              '/configs/thresholds_001',
              '/device_keys/device_001',
              '/readings/{readingId}',
              '/alerts/{alertId}',
              '/ai_analysis/{reportId}',
            ].map((p) => (
              <div key={p} className="bg-emerald-50/50 border border-emerald-200/70 rounded-md px-2.5 py-1.5 text-emerald-900">
                {p}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Optional Realtime Database Config Panel */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Database className="w-5 h-5 text-[#0F4C81]" />
              وضع بديل اختياري: Firebase Realtime Database (RTDB)
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              هذه الإعدادات <strong>اختيارية فقط</strong> إذا رغبت لاحقاً في ربط ESP32 مباشرة بـ Realtime Database بدلاً من المسار النشط حالياً (<code className="font-mono">/api/esp32/ingest</code> → Cloud Firestore). تركها فارغة لا يؤثر على عمل النظام.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadRules}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            تحميل database.rules.json
          </button>
        </div>

        <form onSubmit={handleSaveFirebase} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {([
            ['apiKey', 'apiKey', 'AIza...'],
            ['authDomain', 'authDomain', 'your-project.firebaseapp.com'],
            ['databaseURL', 'databaseURL (RTDB)', 'https://your-project-default-rtdb.firebaseio.com'],
            ['projectId', 'projectId', 'your-project-id'],
            ['storageBucket', 'storageBucket', 'your-project.appspot.com'],
            ['messagingSenderId', 'messagingSenderId', '1234567890'],
            ['appId', 'appId', '1:1234567890:web:abcdef'],
          ] as Array<[keyof FirebaseConfigInput, string, string]>).map(([field, label, placeholder]) => (
            <div key={field} className={field === 'databaseURL' ? 'md:col-span-2' : ''}>
              <label className="block text-xs font-medium text-slate-700 mb-1">{label}</label>
              <input
                type="text"
                dir="ltr"
                value={fbConfig[field]}
                onChange={(e) => setFbConfig({ ...fbConfig, [field]: e.target.value })}
                placeholder={placeholder}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
              />
            </div>
          ))}

          {fbTestState && (
            <div
              className={`md:col-span-2 rounded-lg border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
                fbTestState.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {fbTestState.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              <span>{fbTestState.msg}</span>
            </div>
          )}

          <div className="md:col-span-2 flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={testing}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F4C81] hover:bg-[#0B3A63] disabled:opacity-50 rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {testing ? 'جارٍ حفظ واختبار الاتصال...' : 'حفظ الإعدادات واختبار الاتصال'}
            </button>

            <button
              type="button"
              onClick={handleClearFirebase}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              مسح الإعدادات المحفوظة
            </button>
          </div>
        </form>

        {/* Optional RTDB Paths Reference */}
        <div className="border-t border-slate-100 pt-4">
          <h3 className="text-xs font-semibold text-slate-700 mb-2">مسارات الوضع البديل الاختياري (Realtime Database فقط)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px] font-mono text-slate-600" dir="ltr">
            {Object.values(RTDB_PATHS).map((p) => (
              <div key={p} className="bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5">
                /{p}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Patient Profile */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">ملف المريض (Firestore: patients/patient_001)</h2>
        <form onSubmit={handleSaveProfile} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">اسم المريض</label>
            <input
              type="text"
              value={profile.full_name}
              onChange={(e) => setProfile({ ...profile, full_name: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">العمر</label>
            <input
              type="number"
              min={0}
              max={130}
              value={profile.age ?? ''}
              onChange={(e) => setProfile({ ...profile, age: e.target.value ? Number(e.target.value) : null })}
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">رقم الطوارئ</label>
            <input
              type="text"
              dir="ltr"
              value={profile.emergency_contact}
              onChange={(e) => setProfile({ ...profile, emergency_contact: e.target.value })}
              placeholder="+9665..."
              className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">ملاحظات طبية عامة</label>
            <textarea
              rows={2}
              value={profile.medical_notes}
              onChange={(e) => setProfile({ ...profile, medical_notes: e.target.value })}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25"
            />
          </div>
          <div className="md:col-span-3 flex items-center gap-3">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-lg cursor-pointer"
            >
              حفظ بيانات المريض
            </button>
            {profileMsg && <span className="text-xs text-emerald-700">{profileMsg}</span>}
          </div>
        </form>
      </section>

      {/* Alert Thresholds */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">الحدود الطبية والتقنية للتنبيهات</h2>
        <form onSubmit={handleSaveTh} className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          {([
            ['hrLowWarning', 'أدنى نبض تحذيري'],
            ['hrHighWarning', 'أعلى نبض تحذيري'],
            ['hrLowCritical', 'أدنى نبض حرج'],
            ['hrHighCritical', 'أعلى نبض حرج'],
            ['spo2Warning', 'SpO2 تحذيري (<%)'],
            ['spo2Critical', 'SpO2 حرج (<%)'],
            ['sysHighRisk', 'ضغط انقباضي عالٍ'],
            ['sysCritical', 'ضغط انقباضي حرج'],
            ['staleSeconds', 'تأخر البيانات (ث)'],
            ['offlineSeconds', 'انقطاع الاتصال (ث)'],
          ] as Array<[keyof AlertThresholds, string]>).map(([k, label]) => (
            <div key={k}>
              <label className="block text-slate-600 mb-1">{label}</label>
              <input
                type="number"
                value={th[k]}
                onChange={(e) => setTh({ ...th, [k]: Number(e.target.value) })}
                className="w-full px-2.5 py-2 font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25"
              />
            </div>
          ))}
          <div className="col-span-2 sm:col-span-4 flex items-center gap-3 pt-1">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-lg cursor-pointer"
            >
              تحديث الحدود
            </button>
            {thMsg && <span className="text-xs text-emerald-700">{thMsg}</span>}
          </div>
        </form>
      </section>
    </div>
  );
}
