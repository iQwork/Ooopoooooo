import type { AIAnalysisReport, VitalReading } from '../types/medical';

export interface AuthStatusResponse {
  configured: boolean;
  mode: 'env_passcode' | 'claimed' | 'needs_setup';
  authenticated: boolean;
  aiConfigured: boolean;
}

async function parseJsonSafe<T>(res: Response, fallbackMsg: string): Promise<T> {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    throw new Error(fallbackMsg);
  }
  return res.json() as Promise<T>;
}

export async function fetchAuthStatus(token: string | null): Promise<AuthStatusResponse> {
  const res = await fetch('/api/auth/status', {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error('تعذر التحقق من حالة الخادم.');
  return parseJsonSafe<AuthStatusResponse>(res, 'الخادم الخلفي غير متوفر في الاستضافة الثابتة.');
}

export async function setupLocalAdmin(password: string): Promise<{ token: string }> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = await parseJsonSafe<{ token: string; error?: string }>(
    res,
    'الدخول المحلي غير متاح على GitHub Pages. استخدم تبويب Firebase Authentication.'
  );
  if (!res.ok) throw new Error(data.error || 'تعذر إنشاء كلمة المرور الأولية.');
  return data;
}

export async function loginLocalAdmin(password: string): Promise<{ token: string }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = await parseJsonSafe<{ token: string; error?: string }>(
    res,
    'الدخول المحلي غير متاح على GitHub Pages. استخدم تبويب Firebase Authentication.'
  );
  if (!res.ok) throw new Error(data.error || 'تعذر تسجيل الدخول.');
  return data;
}

export async function logoutLocalAdmin(token: string | null): Promise<void> {
  if (!token) return;
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => {});
}

export async function fetchLiveServerReadings(token: string): Promise<{
  latest: VitalReading | null;
  history: VitalReading[];
}> {
  const res = await fetch('/api/readings/live', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('تعذر جلب القراءات من الخادم.');
  return res.json();
}

export async function sendTestPacketToServer(
  token: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; id?: string; data_source?: VitalReading['data_source']; error?: string }> {
  const res = await fetch('/api/esp32/ingest', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) return { ok: false, error: data.error || 'تم رفض الحزمة.' };
  return { ok: true, id: data.id, data_source: data.data_source };
}

export async function requestAIAnalysis(
  token: string,
  readings: VitalReading[],
  timeframeLabel: string,
  isTestSimulation: boolean
): Promise<AIAnalysisReport> {
  const res = await fetch('/api/ai/analyze', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ readings, timeframeLabel, isTestSimulation }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'تعذر تشغيل محرك التحليل الذكي.');
  }
  return data as AIAnalysisReport;
}

export async function fetchProjectFile(
  token: string,
  file: 'esp32-sketch' | 'simulator-sketch' | 'database-rules'
): Promise<string> {
  const res = await fetch(`/api/files/${file}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('تعذر تحميل الملف المطلوب.');
  return res.text();
}

export async function fetchDeviceKeyStatus(token: string): Promise<{
  configured: boolean;
  device_id?: string;
  keyHint?: string | null;
  updatedAt?: number | null;
}> {
  const res = await fetch('/api/device-key/status', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('تعذر التحقق من حالة مفتاح الجهاز.');
  return res.json();
}

export async function generateEsp32DeviceKey(token: string): Promise<{
  deviceKey: string;
  device_id: string;
  keyHash: string;
  keyHint: string;
  updatedAt: number;
}> {
  const res = await fetch('/api/device-key/generate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'تعذر توليد مفتاح ربط الجهاز.');
  return data;
}

export async function syncEsp32DeviceKeyHash(
  token: string,
  meta: { keyHash: string; keyHint: string; updatedAt: number }
): Promise<{ configured: boolean; keyHint: string | null; updatedAt: number | null }> {
  const res = await fetch('/api/device-key/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(meta),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'تعذر مزامنة بصمة مفتاح الجهاز.');
  return data;
}

