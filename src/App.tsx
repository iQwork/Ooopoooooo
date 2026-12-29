import { useEffect, useMemo, useRef, useState } from 'react';
import { AuthGate } from './components/AuthGate';
import { Layout } from './components/Layout';
import { DashboardView } from './components/DashboardView';
import { AIAnalysisView } from './components/AIAnalysisView';
import { RiskEvaluationView } from './components/RiskEvaluationView';
import { ReportsView } from './components/ReportsView';
import { AlertsView } from './components/AlertsView';
import { DeviceManagementView } from './components/DeviceManagementView';
import { HardwareGuideView } from './components/HardwareGuideView';
import { SettingsView } from './components/SettingsView';
import {
  DEFAULT_THRESHOLDS,
  deriveAlertsFromReadings,
  evaluateFreshness,
} from './services/clinicalRules';
import {
  fetchAuthStatus,
  fetchDeviceKeyStatus,
  fetchLiveServerReadings,
  logoutLocalAdmin,
  syncEsp32DeviceKeyHash,
} from './services/apiClient';
import { loadFirebaseConfig } from './config/firebaseConfig';
import {
  acknowledgeAlertInFirebase,
  loadThresholdsFromFirebase,
  logoutFirebase,
  subscribeAIAnalysisHistory,
  subscribeAlerts,
  subscribeDeviceStatus,
  subscribeFirebaseAuth,
  subscribeLatestReading,
  subscribePatientProfile,
  subscribeReadingsHistory,
} from './services/firebaseService';
import {
  auth,
  logoutProvisionedAuth,
  subscribeProvisionedAuth,
} from './firebase';
import {
  acknowledgeFirestoreAlert,
  loadFirestoreDeviceKeyMeta,
  loadFirestoreThresholds,
  saveFirestoreReading,
  subscribeFirestoreAIHistory,
  subscribeFirestoreAlerts,
  subscribeFirestorePatientProfile,
  subscribeFirestoreReadings,
} from './services/firestoreService';
import { createDiagnosticTestPacket } from './services/testWaveformGenerator';
import type {
  ActiveRoute,
  AIAnalysisReport,
  AlertThresholds,
  DeviceStatus,
  MedicalAlert,
  PatientProfile,
  VitalReading,
} from './types/medical';

const DEFAULT_PATIENT: PatientProfile = {
  patient_id: 'patient_001',
  full_name: 'المريض الأساسي',
  age: null,
  gender: 'unspecified',
  medical_notes: '',
  emergency_contact: '',
  updated_at: Date.now(),
};

export default function App() {
  const [route, setRoute] = useState<ActiveRoute>('dashboard');

  // Config & Auth state
  const [firebaseVersion, setFirebaseVersion] = useState(0);
  const fbMeta = useMemo(() => loadFirebaseConfig(), [firebaseVersion]);
  const [localAuthMode, setLocalAuthMode] = useState<'env_passcode' | 'claimed' | 'needs_setup'>('needs_setup');
  const [sessionToken, setSessionToken] = useState<string | null>(null); // In-memory only
  const [firebaseUserEmail, setFirebaseUserEmail] = useState<string | null>(null);
  const [provisionedUser, setProvisionedUser] = useState<{ email: string; uid: string } | null>(null);
  const [firebaseIdToken, setFirebaseIdToken] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const syncedReadingIdsRef = useRef<Set<string>>(new Set());
  const [backendAvailable, setBackendAvailable] = useState(true);
  const [staticSetupMode, setStaticSetupMode] = useState(false);

  // Domain state
  const [patientProfile, setPatientProfile] = useState<PatientProfile>(DEFAULT_PATIENT);
  const [thresholds, setThresholds] = useState<AlertThresholds>(DEFAULT_THRESHOLDS);
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatus | null>(null);

  // Readings separated by source so simulation never contaminates real readings
  const [realLatest, setRealLatest] = useState<VitalReading | null>(null);
  const [realHistory, setRealHistory] = useState<VitalReading[]>([]);

  const [simulationActive, setSimulationActive] = useState(false);
  const [simHistory, setSimHistory] = useState<VitalReading[]>([]);
  const simStepRef = useRef(0);

  const [firebaseAlerts, setFirebaseAlerts] = useState<MedicalAlert[]>([]);
  const [ackedLocalIds, setAckedLocalIds] = useState<Record<string, boolean>>({});
  const [aiHistory, setAiHistory] = useState<AIAnalysisReport[]>([]);
  const [nowTick, setNowTick] = useState(Date.now());

  const isAuthenticated = Boolean(
    sessionToken ||
    provisionedUser ||
    firebaseUserEmail ||
    (!backendAvailable && !fbMeta.configured && staticSetupMode)
  );

  // 1. Check backend auth status & Firebase auth state on boot
  useEffect(() => {
    let active = true;
    fetchAuthStatus(sessionToken)
      .then((st) => {
        if (!active) return;
        setBackendAvailable(true);
        setLocalAuthMode(st.mode);
      })
      .catch(() => {
        if (!active) return;
        // Static host (e.g. GitHub Pages) has no Express /api/* backend
        setBackendAvailable(false);
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, [sessionToken]);

  useEffect(() => {
    const unsub = subscribeProvisionedAuth((user) => {
      if (user) {
        setProvisionedUser({ email: user.email || 'admin', uid: user.uid });
        user.getIdToken()
          .then((tok) => setFirebaseIdToken(tok))
          .catch(() => setFirebaseIdToken(null));
      } else {
        setProvisionedUser(null);
        setFirebaseIdToken(null);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!fbMeta.configured) {
      setFirebaseUserEmail(null);
      return;
    }
    const unsub = subscribeFirebaseAuth((user) => {
      setFirebaseUserEmail(user ? user.email || 'admin' : null);
    });
    return unsub;
  }, [fbMeta.configured, firebaseVersion]);

  // 2. Clock tick for freshness/staleness detection
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  // 3. Subscribe to Firebase RTDB when configured & Firebase-authenticated
  useEffect(() => {
    if (!fbMeta.configured || !firebaseUserEmail) return;
    const unsubs = [
      subscribeLatestReading((r) => setRealLatest(r)),
      subscribeReadingsHistory(120, (list) => setRealHistory(list)),
      subscribeDeviceStatus((d) => setDeviceStatus(d)),
      subscribePatientProfile((p) => {
        if (p) setPatientProfile(p);
      }),
      subscribeAlerts((list) => setFirebaseAlerts(list)),
      subscribeAIAnalysisHistory((list) => setAiHistory(list)),
    ];
    loadThresholdsFromFirebase()
      .then((t) => {
        if (t) setThresholds({ ...DEFAULT_THRESHOLDS, ...t });
      })
      .catch(() => {});

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [fbMeta.configured, firebaseUserEmail, firebaseVersion]);

  // 3b. Subscribe to auto-provisioned Cloud Firestore when signed in via Google
  useEffect(() => {
    if (!provisionedUser?.uid) return;
    const uid = provisionedUser.uid;
    const unsubs = [
      subscribeFirestorePatientProfile(uid, (p) => {
        if (p) setPatientProfile(p);
      }),
      subscribeFirestoreReadings(uid, (list) => {
        for (const item of list) {
          if (item.id) syncedReadingIdsRef.current.add(item.id);
        }
        if (list.length > 0) {
          setRealHistory((prev) => {
            const byId = new Map<string, VitalReading>();
            for (const r of prev) byId.set(r.id || `ts_${r.timestamp}`, r);
            for (const r of list) byId.set(r.id || `ts_${r.timestamp}`, r);
            return Array.from(byId.values()).sort((a, b) => a.timestamp - b.timestamp).slice(-120);
          });
          setRealLatest((prev) => {
            const latestFs = list[list.length - 1];
            if (!prev || latestFs.timestamp >= prev.timestamp) return latestFs;
            return prev;
          });
        }
      }),
      subscribeFirestoreAlerts(uid, (list) => setFirebaseAlerts(list)),
      subscribeFirestoreAIHistory(uid, (list) => setAiHistory(list)),
    ];
    loadFirestoreThresholds()
      .then((t) => {
        if (t) setThresholds({ ...DEFAULT_THRESHOLDS, ...t });
      })
      .catch(() => {});

    // Automatically re-sync saved device_001 key SHA-256 hash into server memory if server restarted
    if (backendAvailable) {
      auth.currentUser
        ?.getIdToken()
        .then(async (tok) => {
          setFirebaseIdToken(tok);
          const status = await fetchDeviceKeyStatus(tok);
          if (!status.configured) {
            const meta = await loadFirestoreDeviceKeyMeta();
            if (meta) {
              await syncEsp32DeviceKeyHash(tok, {
                keyHash: meta.keyHash,
                keyHint: meta.keyHint,
                updatedAt: meta.updated_at,
              });
            }
          }
        })
        .catch(() => {});
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [provisionedUser?.uid, backendAvailable]);

  // 4. Poll Express server relay whenever local OR Google admin session is active (for ESP32 -> /api/esp32/ingest)
  useEffect(() => {
    if (!backendAvailable) return;
    if (!sessionToken && !provisionedUser?.uid) return;
    let cancelled = false;
    const pull = async () => {
      try {
        const tok = sessionToken || (await auth.currentUser?.getIdToken()) || null;
        if (!tok || cancelled) return;
        if (!sessionToken) setFirebaseIdToken(tok);

        const data = await fetchLiveServerReadings(tok);
        if (cancelled) return;
        if (data.latest) {
          setRealLatest((prev) => (!prev || data.latest!.timestamp >= prev.timestamp ? data.latest! : prev));
        }
        if (data.history.length > 0) {
          setRealHistory((prev) => {
            const byId = new Map<string, VitalReading>();
            for (const r of prev) byId.set(r.id || `ts_${r.timestamp}`, r);
            for (const r of data.history) byId.set(r.id || `ts_${r.timestamp}`, r);
            return Array.from(byId.values()).sort((a, b) => a.timestamp - b.timestamp).slice(-120);
          });

          // Persist newly ingested ESP32/simulator readings to Cloud Firestore once each
          if (provisionedUser?.uid) {
            for (const item of data.history.slice(-10)) {
              const key = item.id || `rd_${item.timestamp}`;
              if (!syncedReadingIdsRef.current.has(key)) {
                syncedReadingIdsRef.current.add(key);
                void saveFirestoreReading(item).catch(() => {
                  syncedReadingIdsRef.current.delete(key);
                });
              }
            }
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    };
    void pull();
    const timer = setInterval(pull, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [sessionToken, provisionedUser?.uid, backendAvailable]);

  // 5. Optional diagnostic simulation loop (strictly OFF by default)
  useEffect(() => {
    if (!simulationActive) return;
    const emit = () => {
      const pkt = createDiagnosticTestPacket(simStepRef.current++);
      setSimHistory((prev) => [...prev.slice(-59), pkt]);
    };
    emit();
    const id = setInterval(emit, 2000);
    return () => clearInterval(id);
  }, [simulationActive]);

  const activeHistory = simulationActive ? simHistory : realHistory;
  const activeLatest = simulationActive ? simHistory[simHistory.length - 1] ?? null : realLatest;

  const deviceFreshness = useMemo(
    () => evaluateFreshness(activeLatest?.timestamp ?? deviceStatus?.last_update ?? null, nowTick, thresholds),
    [activeLatest, deviceStatus, nowTick, thresholds]
  );

  // Merge derived real-time medical & technical alerts with persisted Firebase alerts
  const combinedAlerts = useMemo(() => {
    const derived = deriveAlertsFromReadings(activeLatest, deviceFreshness, thresholds).map((a) => ({
      ...a,
      acknowledged: Boolean(ackedLocalIds[a.id]),
    }));
    const seen = new Set(derived.map((a) => a.id));
    const extras = simulationActive ? [] : firebaseAlerts.filter((a) => !seen.has(a.id));
    return [...derived, ...extras].sort((a, b) => b.timestamp - a.timestamp);
  }, [activeLatest, deviceFreshness, thresholds, ackedLocalIds, firebaseAlerts, simulationActive]);

  const unacknowledgedCount = useMemo(
    () => combinedAlerts.filter((a) => !a.acknowledged).length,
    [combinedAlerts]
  );

  const handleAcknowledgeAlert = async (id: string) => {
    setAckedLocalIds((prev) => ({ ...prev, [id]: true }));
    if (id.startsWith('tech_') || id.startsWith('med_')) return;
    if (provisionedUser) {
      await acknowledgeFirestoreAlert(id).catch(() => {});
    } else if (fbMeta.configured && firebaseUserEmail) {
      await acknowledgeAlertInFirebase(id).catch(() => {});
    }
  };

  const handleLogout = async () => {
    setSimulationActive(false);
    if (sessionToken) {
      await logoutLocalAdmin(sessionToken);
      setSessionToken(null);
    }
    if (provisionedUser) {
      await logoutProvisionedAuth().catch(() => {});
      setProvisionedUser(null);
    }
    if (firebaseUserEmail) {
      await logoutFirebase().catch(() => {});
      setFirebaseUserEmail(null);
    }
    setRoute('dashboard');
  };

  const handleToggleSimulation = () => {
    if (simulationActive) {
      setSimulationActive(false);
    } else {
      simStepRef.current = 0;
      setSimHistory([]);
      setSimulationActive(true);
    }
  };

  const handleServerTestPacket = (packet: VitalReading) => {
    setRealLatest(packet);
    setRealHistory((prev) => [...prev.slice(-119), packet]);
    if (provisionedUser?.uid) {
      const key = packet.id || `rd_${packet.timestamp}`;
      if (!syncedReadingIdsRef.current.has(key)) {
        syncedReadingIdsRef.current.add(key);
        void saveFirestoreReading(packet).catch(() => {
          syncedReadingIdsRef.current.delete(key);
        });
      }
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] flex items-center justify-center text-sm text-slate-600">
        جارٍ التحقق من حالة الجلسة...
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <AuthGate
        firebaseConfigured={fbMeta.configured}
        backendAvailable={backendAvailable}
        localAuthMode={localAuthMode}
        onLocalAuthenticated={(token) => setSessionToken(token)}
        onFirebaseAuthenticated={(email, uid) => {
          if (uid) {
            setProvisionedUser({ email, uid });
          } else {
            setFirebaseUserEmail(email);
          }
        }}
        onOpenSettingsWithoutLogin={() => {
          setStaticSetupMode(true);
          setRoute('settings');
        }}
      />
    );
  }

  const dbConnected = Boolean(provisionedUser || fbMeta.configured);
  const adminApiToken = sessionToken || firebaseIdToken;

  return (
    <Layout
      activeRoute={route}
      onNavigate={setRoute}
      unacknowledgedAlertsCount={unacknowledgedCount}
      deviceFreshness={deviceFreshness}
      firebaseConfigured={dbConnected}
      simulationActive={simulationActive}
      activeDataSource={activeLatest?.data_source ?? null}
      onLogout={handleLogout}
      adminLabel={provisionedUser?.email || firebaseUserEmail || 'المسؤول المحلي'}
    >
      {route === 'dashboard' && (
        <DashboardView
          latest={activeLatest}
          history={activeHistory}
          deviceFreshness={deviceFreshness}
          firebaseConfigured={dbConnected}
          patientProfile={patientProfile}
          alerts={combinedAlerts}
          simulationActive={simulationActive}
          onToggleSimulation={handleToggleSimulation}
          onNavigate={setRoute}
        />
      )}

      {route === 'ai-analysis' && (
        <AIAnalysisView
          readings={activeHistory}
          thresholds={thresholds}
          sessionToken={adminApiToken}
          firebaseConfigured={fbMeta.configured}
          simulationActive={simulationActive}
          aiHistory={aiHistory}
          onNewReport={(rep) => setAiHistory((prev) => [rep, ...prev.slice(0, 19)])}
        />
      )}

      {route === 'risk' && (
        <RiskEvaluationView readings={activeHistory} thresholds={thresholds} />
      )}

      {route === 'reports' && (
        <ReportsView
          readings={activeHistory}
          alerts={combinedAlerts}
          patientProfile={patientProfile}
          thresholds={thresholds}
          latestAIReport={aiHistory[0] ?? null}
          simulationActive={simulationActive}
        />
      )}

      {route === 'alerts' && (
        <AlertsView alerts={combinedAlerts} onAcknowledge={handleAcknowledgeAlert} />
      )}

      {route === 'device' && (
        <DeviceManagementView
          deviceStatus={deviceStatus}
          latest={activeLatest}
          freshness={deviceFreshness}
        />
      )}

      {route === 'hardware' && (
        <HardwareGuideView
          sessionToken={adminApiToken}
          onPacketSent={handleServerTestPacket}
        />
      )}

      {route === 'settings' && (
        <SettingsView
          patientProfile={patientProfile}
          onSavePatientProfile={setPatientProfile}
          thresholds={thresholds}
          onSaveThresholds={setThresholds}
          firebaseConfigured={fbMeta.configured}
          onFirebaseConfigChanged={() => setFirebaseVersion((v) => v + 1)}
          sessionToken={adminApiToken}
        />
      )}
    </Layout>
  );
}
