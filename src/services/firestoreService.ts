import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  getDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AIAnalysisReport,
  AlertThresholds,
  MedicalAlert,
  PatientProfile,
  VitalReading,
} from '../types/medical';

const PATIENT_DOC_ID = 'patient_001';
const CONFIG_DOC_ID = 'thresholds_001';

export function subscribeFirestorePatientProfile(
  uid: string,
  cb: (profile: PatientProfile | null) => void
): () => void {
  const path = `patients/${PATIENT_DOC_ID}`;
  return onSnapshot(
    doc(db, 'patients', PATIENT_DOC_ID),
    (snap) => {
      if (!snap.exists()) {
        cb(null);
        return;
      }
      cb(snap.data() as PatientProfile);
    },
    (err) => {
      // Ignore initial permission-denied before profile creation when non-owner reads empty doc
      if (auth.currentUser?.uid === uid && !String(err.message).includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.GET, path);
      }
    }
  );
}

export async function saveFirestorePatientProfile(profile: PatientProfile): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('يجب تسجيل الدخول بحساب Google أولاً.');
  const path = `patients/${PATIENT_DOC_ID}`;
  try {
    await setDoc(
      doc(db, 'patients', PATIENT_DOC_ID),
      {
        ownerId: uid,
        patient_id: 'patient_001',
        full_name: profile.full_name.slice(0, 120),
        age: profile.age ?? null,
        gender: profile.gender,
        medical_notes: profile.medical_notes.slice(0, 1000),
        emergency_contact: profile.emergency_contact.slice(0, 40),
        updated_at: Date.now(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadFirestoreThresholds(): Promise<AlertThresholds | null> {
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  const path = `configs/${CONFIG_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, 'configs', CONFIG_DOC_ID));
    return snap.exists() ? (snap.data() as AlertThresholds) : null;
  } catch {
    return null;
  }
}

export async function saveFirestoreThresholds(th: AlertThresholds): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('يجب تسجيل الدخول بحساب Google أولاً.');
  const path = `configs/${CONFIG_DOC_ID}`;
  try {
    await setDoc(doc(db, 'configs', CONFIG_DOC_ID), {
      ownerId: uid,
      ...th,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function subscribeFirestoreReadings(
  uid: string,
  cb: (readings: VitalReading[]) => void
): () => void {
  const path = 'readings';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('timestamp', 'desc'),
    limit(120)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: VitalReading[] = snap.docs.map((d) => {
        const data = d.data() as Partial<VitalReading>;
        return {
          id: d.id,
          device_id: data.device_id || 'device_001',
          timestamp: typeof data.timestamp === 'number' ? data.timestamp : Date.now(),
          heart_rate: typeof data.heart_rate === 'number' ? data.heart_rate : null,
          spo2: typeof data.spo2 === 'number' ? data.spo2 : null,
          systolic: typeof data.systolic === 'number' ? data.systolic : null,
          diastolic: typeof data.diastolic === 'number' ? data.diastolic : null,
          ecg: Array.isArray(data.ecg) ? data.ecg.slice(0, 500) : [],
          motion: data.motion ?? null,
          battery: typeof data.battery === 'number' ? data.battery : null,
          sensors_status: data.sensors_status,
          data_source: data.data_source ?? 'firebase',
        };
      });
      list.sort((a, b) => a.timestamp - b.timestamp);
      cb(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function saveFirestoreReading(reading: VitalReading): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const rawId = reading.id && /^[a-zA-Z0-9_-]{1,120}$/.test(reading.id) ? reading.id : `rd_${reading.timestamp}`;
  const path = `readings/${rawId}`;
  try {
    await setDoc(doc(db, 'readings', rawId), {
      ownerId: uid,
      patient_id: 'patient_001',
      device_id: 'device_001',
      timestamp: reading.timestamp,
      heart_rate: reading.heart_rate,
      spo2: reading.spo2,
      systolic: reading.systolic,
      diastolic: reading.diastolic,
      ecg: Array.isArray(reading.ecg) ? reading.ecg.slice(0, 500) : [],
      motion: reading.motion ?? null,
      battery: reading.battery ?? null,
      sensors_status: reading.sensors_status ?? {},
      data_source:
        reading.data_source === 'test_simulation'
          ? 'test_simulation'
          : reading.data_source === 'firebase'
          ? 'firebase'
          : 'real_sensor',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export interface DeviceKeyMeta {
  device_id: 'device_001';
  keyHash: string;
  keyHint: string;
  updated_at: number;
}

export async function saveFirestoreDeviceKeyMeta(meta: DeviceKeyMeta): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const path = 'device_keys/device_001';
  try {
    await setDoc(doc(db, 'device_keys', 'device_001'), {
      ownerId: uid,
      device_id: 'device_001',
      keyHash: meta.keyHash,
      keyHint: meta.keyHint.slice(0, 16),
      updated_at: meta.updated_at,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadFirestoreDeviceKeyMeta(): Promise<DeviceKeyMeta | null> {
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  try {
    const snap = await getDoc(doc(db, 'device_keys', 'device_001'));
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<DeviceKeyMeta>;
    if (typeof data.keyHash !== 'string' || !/^[a-f0-9]{64}$/.test(data.keyHash)) return null;
    return {
      device_id: 'device_001',
      keyHash: data.keyHash,
      keyHint: typeof data.keyHint === 'string' ? data.keyHint : '...saved',
      updated_at: typeof data.updated_at === 'number' ? data.updated_at : Date.now(),
    };
  } catch {
    return null;
  }
}

export function subscribeFirestoreAlerts(
  uid: string,
  cb: (alerts: MedicalAlert[]) => void
): () => void {
  const path = 'alerts';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('timestamp', 'desc'),
    limit(80)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: MedicalAlert[] = snap.docs.map((d) => ({
        ...(d.data() as Omit<MedicalAlert, 'id'>),
        id: d.id,
      }));
      cb(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function acknowledgeFirestoreAlert(alertId: string): Promise<void> {
  const path = `alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'alerts', alertId), { acknowledged: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeFirestoreAIHistory(
  uid: string,
  cb: (reports: AIAnalysisReport[]) => void
): () => void {
  const path = 'ai_analysis';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    orderBy('timestamp', 'desc'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => d.data() as AIAnalysisReport));
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function saveFirestoreAIReport(report: AIAnalysisReport): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const docId = report.id || `ai_${Date.now()}`;
  const path = `ai_analysis/${docId}`;
  try {
    await setDoc(doc(db, 'ai_analysis', docId), {
      ownerId: uid,
      id: docId,
      timestamp: report.timestamp,
      timeframeLabel: report.timeframeLabel.slice(0, 80),
      isTestSimulation: report.isTestSimulation,
      modelUsed: report.modelUsed.slice(0, 60),
      disclaimer: report.disclaimer.slice(0, 400),
      stats: report.stats,
      narrative: report.narrative,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
