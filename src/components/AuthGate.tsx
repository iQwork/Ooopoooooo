import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, Database } from 'lucide-react';
import { loginLocalAdmin, setupLocalAdmin } from '../services/apiClient';
import { loginWithFirebaseEmail } from '../services/firebaseService';
import { loginWithGoogle } from '../firebase';

interface AuthGateProps {
  firebaseConfigured: boolean;
  backendAvailable: boolean;
  localAuthMode: 'env_passcode' | 'claimed' | 'needs_setup';
  onLocalAuthenticated: (token: string) => void;
  onFirebaseAuthenticated: (email: string, uid?: string) => void;
  onOpenSettingsWithoutLogin?: () => void;
}

export function AuthGate({
  firebaseConfigured,
  backendAvailable,
  localAuthMode,
  onLocalAuthenticated,
  onFirebaseAuthenticated,
  onOpenSettingsWithoutLogin,
}: AuthGateProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [modeTab, setModeTab] = useState<'firebase' | 'local'>('firebase');

  const handleGoogleSignIn = async () => {
    setError('');
    setLoading(true);
    try {
      const user = await loginWithGoogle();
      onFirebaseAuthenticated(user.email || 'admin', user.uid);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول بحساب Google.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (modeTab === 'firebase' && firebaseConfigured) {
        const user = await loginWithFirebaseEmail(email, password);
        onFirebaseAuthenticated(user.email || 'admin');
        return;
      }

      if (localAuthMode === 'needs_setup') {
        if (password.length < 8) {
          setError('يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.');
          return;
        }
        if (password !== confirmPassword) {
          setError('كلمتا المرور غير متطابقتين.');
          return;
        }
        const res = await setupLocalAdmin(password);
        onLocalAuthenticated(res.token);
      } else {
        const res = await loginLocalAdmin(password);
        onLocalAuthenticated(res.token);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول. تحقق من البيانات المدخلة.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FA] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex items-center gap-3 pb-5 border-b border-slate-100">
          <div className="w-10 h-10 rounded-lg bg-[#0F4C81] text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">SMART MEDICAL MONITORING</h1>
            <p className="text-xs text-slate-500 mt-0.5">بوابة الدخول الإداري المحمية لمريض واحد (patient_001)</p>
          </div>
        </div>

        {/* Auth Mode Switcher */}
        <div className="mt-5 flex gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setModeTab('local');
              setError('');
            }}
            className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              modeTab === 'local' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            دخول المسؤول المحلي
          </button>
          <button
            type="button"
            onClick={() => {
              setModeTab('firebase');
              setError('');
            }}
            className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              modeTab === 'firebase' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Firebase Authentication
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {modeTab === 'firebase' ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 leading-relaxed space-y-1">
                <div className="flex items-center gap-2 font-semibold">
                  <Database className="w-4 h-4 shrink-0" />
                  <span>Firebase مهيّأ ومرتبط بالمشروع تلقائياً</span>
                </div>
                <p>اضغط أدناه لتسجيل الدخول بحساب Google الإداري وحفظ بياناتك في السحابة فوراً.</p>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleSignIn}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-medium text-white bg-[#0F4C81] hover:bg-[#0B3A63] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                {loading ? 'جارٍ تسجيل الدخول...' : 'تسجيل الدخول بحساب Google'}
              </button>

              {firebaseConfigured && (
                <>
                  <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-500 text-center">
                    أو باستخدام البريد وكلمة المرور (إن فعّلت Realtime Database يدوياً)
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">البريد الإلكتروني الإداري</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@hospital.com"
                      dir="ltr"
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">كلمة المرور</label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      dir="ltr"
                      className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
                    />
                  </div>
                </>
              )}

              {!firebaseConfigured && !backendAvailable && onOpenSettingsWithoutLogin && (
                <button
                  type="button"
                  onClick={onOpenSettingsWithoutLogin}
                  className="w-full py-2 px-3 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-medium text-xs transition-colors cursor-pointer"
                >
                  فتح إعدادات Realtime Database الاختيارية
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="text-xs text-slate-600 leading-relaxed">
                {localAuthMode === 'needs_setup'
                  ? 'الإعداد الأولي: لم يتم ضبط كلمة مرور المسؤول بعد. أنشئ كلمة مرور قوية (8 أحرف على الأقل) تُحفظ مشفّرة بخوارزمية scrypt على الخادم.'
                  : 'أدخل كلمة مرور المسؤول للدخول إلى لوحة المراقبة وإعدادات Firebase والربط مع ESP32.'}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  {localAuthMode === 'needs_setup' ? 'كلمة المرور الإدارية الجديدة' : 'كلمة المرور'}
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  dir="ltr"
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
                />
              </div>

              {localAuthMode === 'needs_setup' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">تأكيد كلمة المرور</label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    dir="ltr"
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
                  />
                </div>
              )}
            </>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}

          {(modeTab === 'local' || firebaseConfigured) && (
            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-medium text-white bg-[#0F4C81] hover:bg-[#0B3A63] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              {loading
                ? 'جارٍ التحقق...'
                : modeTab === 'local' && localAuthMode === 'needs_setup'
                ? 'تعيين كلمة المرور والدخول'
                : 'تسجيل الدخول الآمن'}
            </button>
          )}
        </form>

        <p className="mt-6 pt-4 border-t border-slate-100 text-[11px] text-slate-500 text-center leading-relaxed">
          القراءات الطبية محمية وغير متاحة للعامة. لا يُعد هذا النظام بديلاً عن التشخيص الطبي المعتمد.
        </p>
      </div>
    </div>
  );
}
