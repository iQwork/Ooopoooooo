export type RiskLevel = 'NORMAL' | 'WARNING' | 'HIGH RISK' | 'CRITICAL';

export type AlertCategory = 'medical' | 'technical';

export type ActiveRoute =
  | 'dashboard'
  | 'ai-analysis'
  | 'risk'
  | 'reports'
  | 'alerts'
  | 'device'
  | 'hardware'
  | 'settings';

export interface MotionData {
  x: number;
  y: number;
  z: number;
}

export interface VitalReading {
  id?: string;
  device_id: string;
  patient_id?: string;
  timestamp: number;
  heart_rate: number | null;
  spo2: number | null;
  systolic: number | null;
  diastolic: number | null;
  ecg: number[];
  motion: MotionData | null;
  battery: number | null;
  sensors_status?: Record<string, string>;
  /** Extra future sensor fields are preserved untouched */
  extra_sensors?: Record<string, number | string | null>;
  data_source?: 'real_sensor' | 'esp32' | 'firebase' | 'test_simulation';
}

export interface PatientProfile {
  patient_id: string;
  full_name: string;
  age: number | null;
  gender: 'male' | 'female' | 'unspecified';
  medical_notes: string;
  emergency_contact: string;
  updated_at: number;
}

export interface DeviceStatus {
  device_id: string;
  status: 'online' | 'stale' | 'offline' | 'awaiting';
  last_update: number | null;
  battery: number | null;
  sensors: Record<string, string>;
}

export interface MedicalAlert {
  id: string;
  category: AlertCategory;
  severity: RiskLevel;
  title: string;
  detail: string;
  metric: string;
  value: string;
  timestamp: number;
  acknowledged: boolean;
}

export interface AlertThresholds {
  hrLowWarning: number;
  hrLowCritical: number;
  hrHighWarning: number;
  hrHighCritical: number;
  spo2Warning: number;
  spo2HighRisk: number;
  spo2Critical: number;
  sysWarning: number;
  sysHighRisk: number;
  sysCritical: number;
  diaWarning: number;
  diaHighRisk: number;
  staleSeconds: number;
  offlineSeconds: number;
}

export interface StatisticalSummary {
  readingCount: number;
  timeframeStart: number | null;
  timeframeEnd: number | null;
  completenessPercent: number;
  missingSensors: string[];
  heartRate: {
    latest: number | null;
    min: number | null;
    max: number | null;
    mean: number | null;
    previousMean: number | null;
    deltaVsPrevious: number | null;
  };
  spo2: {
    latest: number | null;
    min: number | null;
    max: number | null;
    mean: number | null;
    previousMean: number | null;
    deltaVsPrevious: number | null;
  };
  bloodPressure: {
    latestSystolic: number | null;
    latestDiastolic: number | null;
    meanSystolic: number | null;
    meanDiastolic: number | null;
    maxSystolic: number | null;
    minSystolic: number | null;
    available: boolean;
  };
  ecg: {
    samplesCount: number;
    amplitudeRange: number | null;
    stdDev: number | null;
    flatlineSuspected: boolean;
    available: boolean;
  };
  motion: {
    latestMagnitudeG: number | null;
    maxMagnitudeG: number | null;
    spikeDetected: boolean;
    available: boolean;
  };
  abnormalEvents: Array<{
    timestamp: number;
    metric: string;
    value: string;
    note: string;
    severity: RiskLevel;
  }>;
  riskIndicators: {
    overall: RiskLevel;
    cardiacHealth: RiskLevel;
    arrhythmiaFlags: RiskLevel;
    hypoxiaIndicators: RiskLevel;
    abnormalCardiacChanges: RiskLevel;
    neurovascularEvaluationFlags: RiskLevel;
  };
  dataLimitations: string[];
}

export interface AIAnalysisNarrative {
  summary_ar: string;
  abnormal_findings_ar: string[];
  sensor_correlation_ar: string;
  ecg_and_rhythm_note_ar: string;
  oxygen_and_bp_note_ar: string;
  neurovascular_note_ar: string;
  recommended_actions_ar: string[];
  data_limitations_ar: string[];
}

export interface AIAnalysisReport {
  id: string;
  timestamp: number;
  timeframeLabel: string;
  isTestSimulation: boolean;
  modelUsed: string;
  stats: StatisticalSummary;
  narrative: AIAnalysisNarrative;
  disclaimer: string;
}

export interface FirebaseConfigInput {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

export interface SensorPluginDefinition {
  key: string;
  name: string;
  hardware: string;
  interfaceType: string;
  pins: string;
  unit: string;
  description: string;
  isInstalledByDefault: boolean;
  extractValue: (reading: VitalReading | null) => string | null;
  hasData: (reading: VitalReading | null) => boolean;
}
