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
  fetchLiveServerReadings,
  logoutLocalAdmin,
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
  const [authChecking, setAuthChecking] = useState(true);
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

  const isAuthenticated = Boolean(sessionToken || firebaseUserEmail || (!backendAvailable && !fbMeta.configured && staticSetupMode));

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

  // 4. Poll Express server relay when local session is active (for ESP32 -> /api/esp32/ingest)
  useEffect(() => {
    if (!sessionToken || (fbMeta.configured && firebaseUserEmail)) return;
    let cancelled = false;
    const pull = async () => {
      try {
        const data = await fetchLiveServerReadings(sessionToken);
        if (cancelled) return;
        if (data.latest) setRealLatest(data.latest);
        if (data.history.length > 0) setRealHistory(data.history);
      } catch {
        // Ignore transient poll errors
      }
    };
    void pull();
    const timer = setInterval(pull, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [sessionToken, fbMeta.configured, firebaseUserEmail]);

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
    if (fbMeta.configured && firebaseUserEmail && !id.startsWith('tech_') && !id.startsWith('med_')) {
      await acknowledgeAlertInFirebase(id).catch(() => {});
    }
  };

  const handleLogout = async () => {
    setSimulationActive(false);
    if (sessionToken) {
      await logoutLocalAdmin(sessionToken);
      setSessionToken(null);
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
        onFirebaseAuthenticated={(email) => setFirebaseUserEmail(email)}
        onOpenSettingsWithoutLogin={() => {
          setStaticSetupMode(true);
          setRoute('settings');
        }}
      />
    );
  }

  return (
    <Layout
      activeRoute={route}
      onNavigate={setRoute}
      unacknowledgedAlertsCount={unacknowledgedCount}
      deviceFreshness={deviceFreshness}
      firebaseConfigured={fbMeta.configured}
      simulationActive={simulationActive}
      onLogout={handleLogout}
      adminLabel={firebaseUserEmail || 'المسؤول المحلي'}
    >
      {route === 'dashboard' && (
        <DashboardView
          latest={activeLatest}
          history={activeHistory}
          deviceFreshness={deviceFreshness}
          firebaseConfigured={fbMeta.configured}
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
          sessionToken={sessionToken}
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
          sessionToken={sessionToken}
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
          sessionToken={sessionToken}
        />
      )}
    </Layout>
  );
}
