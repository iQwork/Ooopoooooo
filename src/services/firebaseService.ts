import { initializeApp, getApps, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getDatabase,
  ref,
  onValue,
  set,
  push,
  update,
  query,
  limitToLast,
  orderByChild,
  get,
  type Database,
  type Unsubscribe,
} from 'firebase/database';
import { loadFirebaseConfig, isRealFirebaseConfig } from '../config/firebaseConfig';
import { RTDB_PATHS } from '../config/sensors';
import type {
  AIAnalysisReport,
  AlertThresholds,
  DeviceStatus,
  FirebaseConfigInput,
  MedicalAlert,
  PatientProfile,
  VitalReading,
} from '../types/medical';

let activeApp: FirebaseApp | null = null;
let activeAuth: Auth | null = null;
let activeDb: Database | null = null;
let activeConfigKey = '';

function getOrInitFirebase(customConfig?: FirebaseConfigInput): { app: FirebaseApp; auth: Auth; db: Database } | null {
  const cfg = customConfig ?? loadFirebaseConfig().config;
  if (!isRealFirebaseConfig(cfg)) return null;

  const key = `${cfg.projectId}:${cfg.databaseURL}:${cfg.apiKey}`;
  if (activeApp && activeAuth && activeDb && activeConfigKey === key) {
    return { app: activeApp, auth: activeAuth, db: activeDb };
  }

  // Re-initialize cleanly if config changed
  if (activeApp) {
    try {
      void deleteApp(activeApp);
    } catch {
      // Ignore cleanup error
    }
  } else if (getApps().length > 0) {
    activeApp = getApps()[0];
  }

  activeApp = initializeApp(cfg, `smms_${Date.now()}`);
  activeAuth = getAuth(activeApp);
  activeDb = getDatabase(activeApp, cfg.databaseURL);
  activeConfigKey = key;
  return { app: activeApp, auth: activeAuth, db: activeDb };
}

export function isFirebaseReady(): boolean {
  return loadFirebaseConfig().configured;
}

export function subscribeFirebaseAuth(callback: (user: User | null) => void): Unsubscribe {
  const ctx = getOrInitFirebase();
  if (!ctx) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(ctx.auth, callback);
}

export async function loginWithFirebaseEmail(email: string, password: string): Promise<User> {
  const ctx = getOrInitFirebase();
  if (!ctx) throw new Error('لم يتم إدخال إعدادات Firebase بعد.');
  const cred = await signInWithEmailAndPassword(ctx.auth, email.trim(), password);
  return cred.user;
}

export async function logoutFirebase(): Promise<void> {
  const ctx = getOrInitFirebase();
  if (!ctx) return;
  await signOut(ctx.auth);
}

export async function testFirebaseConnection(customConfig?: FirebaseConfigInput): Promise<{ ok: boolean; message: string }> {
  const ctx = getOrInitFirebase(customConfig);
  if (!ctx) {
    return { ok: false, message: 'إعدادات Firebase غير مكتملة أو لا تزال قيماً مؤقتة.' };
  }
  try {
    // Test connection status node (.info/connected) — works even before sign-in
    const connRef = ref(ctx.db, '.info/connected');
    return await new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve({ ok: false, message: 'انتهت مهلة الاتصال بقاعدة بيانات Firebase. تحقق من databaseURL والإنترنت.' });
      }, 6000);
      const unsub = onValue(
        connRef,
        (snap) => {
          if (snap.val() === true) {
            clearTimeout(timer);
            unsub();
            resolve({ ok: true, message: 'تم الاتصال بخادم Firebase Realtime Database بنجاح.' });
          }
        },
        (err) => {
          clearTimeout(timer);
          unsub();
          resolve({ ok: false, message: `تعذر الاتصال: ${err.message}` });
        }
      );
    });
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'خطأ غير متوقع أثناء اختبار الاتصال.' };
  }
}

export function subscribeLatestReading(cb: (reading: VitalReading | null) => void, onError?: (err: Error) => void): Unsubscribe {
  const ctx = getOrInitFirebase();
  if (!ctx) return () => {};
  return onValue(
    ref(ctx.db, RTDB_PATHS.readingLatest),
    (snap) => {
      const val = snap.val();
      if (!val || typeof val !== 'object') {
        cb(null);
        return;
      }
      cb({
        ...val,
        device_id: val.device_id || 'device_001',
        ecg: Array.isArray(val.ecg) ? val.ecg : [],
        data_source: 'firebase',
      });
    },
    (err) => onError?.(err)
  );
}

export function subscribeReadingsHistory(limit: number, cb: (readings: VitalReading[]) => void, onError?: (err: Error) => void): Unsubscribe {
  const ctx = getOrInitFirebase();
  if (!ctx) return () => {};
  const q = query(ref(ctx.db, RTDB_PATHS.readingHistory), orderByChild('timestamp'), limitToLast(limit));
  return onValue(
    q,
    (snap) => {
      const raw = snap.val();
      if (!raw || typeof raw !== 'object') {
        cb([]);
        return;
      }
      const list: VitalReading[] = Object.entries(raw).map(([id, item]) => {
        const obj = item as Partial<VitalReading>;
        return {
          id,
          device_id: obj.device_id || 'device_001',
          timestamp: typeof obj.timestamp === 'number' ? obj.timestamp : Date.now(),
          heart_rate: typeof obj.heart_rate === 'number' ? obj.heart_rate : null,
          spo2: typeof obj.spo2 === 'number' ? obj.spo2 : null,
          systolic: typeof obj.systolic === 'number' ? obj.systolic : null,
          diastolic: typeof obj.diastolic === 'number' ? obj.diastolic : null,
          ecg: Array.isArray(obj.ecg) ? obj.ecg : [],
          motion: obj.motion && typeof obj.motion === 'object' ? obj.motion : null,
          battery: typeof obj.battery === 'number' ? obj.battery : null,
          sensors_status: obj.sensors_status,
          data_source: 'firebase',
        };
      });
      list.sort((a, b) => a.timestamp - b.timestamp);
      cb(list);
    },
    (err) => onError?.(err)
  );
}

export function subscribeDeviceStatus(cb: (device: DeviceStatus | null) => void): Unsubscribe {
  const ctx = getOrInitFirebase();
  if (!ctx) return () => {};
  return onValue(ref(ctx.db, RTDB_PATHS.deviceRoot), (snap) => {
    const val = snap.val();
    if (!val || typeof val !== 'object') {
      cb(null);
      return;
    }
    cb({
      device_id: 'device_001',
      status: val.status || 'awaiting',
      last_update: typeof val.last_update === 'number' ? val.last_update : null,
      battery: typeof val.battery === 'number' ? val.battery : null,
      sensors: val.sensors && typeof val.sensors === 'object' ? val.sensors : {},
    });
  });
}

export function subscribePatientProfile(cb: (profile: PatientProfile | null) => void): Unsubscribe {
  const ctx = getOrInitFirebase();
  if (!ctx) return () => {};
  return onValue(ref(ctx.db, RTDB_PATHS.patientProfile), (snap) => {
    const val = snap.val();
    cb(val && typeof val === 'object' ? (val as PatientProfile) : null);
  });
}

export async function savePatientProfileToFirebase(profile: PatientProfile): Promise<void> {
  const ctx = getOrInitFirebase();
  if (!ctx) throw new Error('Firebase غير متصل.');
  await set(ref(ctx.db, RTDB_PATHS.patientProfile), profile);
}

export function subscribeAlerts(cb: (alerts: MedicalAlert[]) => void): Unsubscribe {
  const ctx = getOrInitFirebase();
  if (!ctx) return () => {};
  const q = query(ref(ctx.db, RTDB_PATHS.alertsRoot), orderByChild('timestamp'), limitToLast(100));
  return onValue(q, (snap) => {
    const raw = snap.val();
    if (!raw || typeof raw !== 'object') {
      cb([]);
      return;
    }
    const list: MedicalAlert[] = Object.entries(raw).map(([id, v]) => ({
      ...(v as Omit<MedicalAlert, 'id'>),
      id,
    }));
    list.sort((a, b) => b.timestamp - a.timestamp);
    cb(list);
  });
}

export async function acknowledgeAlertInFirebase(alertId: string): Promise<void> {
  const ctx = getOrInitFirebase();
  if (!ctx) return;
  await update(ref(ctx.db, `${RTDB_PATHS.alertsRoot}/${alertId}`), { acknowledged: true });
}

export async function saveAlertToFirebase(alert: Omit<MedicalAlert, 'id'>): Promise<void> {
  const ctx = getOrInitFirebase();
  if (!ctx) return;
  await push(ref(ctx.db, RTDB_PATHS.alertsRoot), alert);
}

export async function saveAIAnalysisToFirebase(report: AIAnalysisReport): Promise<void> {
  const ctx = getOrInitFirebase();
  if (!ctx) return;
  await set(ref(ctx.db, RTDB_PATHS.aiLatest), report);
  await push(ref(ctx.db, RTDB_PATHS.aiHistory), report);
}

export function subscribeAIAnalysisHistory(cb: (reports: AIAnalysisReport[]) => void): Unsubscribe {
  const ctx = getOrInitFirebase();
  if (!ctx) return () => {};
  const q = query(ref(ctx.db, RTDB_PATHS.aiHistory), orderByChild('timestamp'), limitToLast(20));
  return onValue(q, (snap) => {
    const raw = snap.val();
    if (!raw || typeof raw !== 'object') {
      cb([]);
      return;
    }
    const list: AIAnalysisReport[] = Object.values(raw);
    list.sort((a, b) => b.timestamp - a.timestamp);
    cb(list);
  });
}

export async function loadThresholdsFromFirebase(): Promise<AlertThresholds | null> {
  const ctx = getOrInitFirebase();
  if (!ctx) return null;
  const snap = await get(ref(ctx.db, RTDB_PATHS.thresholds));
  return snap.exists() ? (snap.val() as AlertThresholds) : null;
}

export async function saveThresholdsToFirebase(thresholds: AlertThresholds): Promise<void> {
  const ctx = getOrInitFirebase();
  if (!ctx) return;
  await set(ref(ctx.db, RTDB_PATHS.thresholds), thresholds);
}
