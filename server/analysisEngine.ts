/**
 * Deterministic physiological statistics & data-quality analyzer (server-side).
 * IMPORTANT:
 * - Never alters or fabricates raw sensor readings.
 * - Never diagnoses stroke, heart attack, or predicts events with certainty.
 * - Never invents accuracy percentages or fabricated probabilities.
 */

export interface RawVitalReading {
  id?: string;
  device_id: string;
  patient_id?: string;
  timestamp: number;
  heart_rate: number | null;
  spo2: number | null;
  systolic: number | null;
  diastolic: number | null;
  ecg: number[];
  motion: { x: number; y: number; z: number } | null;
  battery: number | null;
  sensors_status?: Record<string, string>;
  data_source?: 'real_sensor' | 'esp32' | 'firebase' | 'test_simulation';
}

export type RiskLevel = 'NORMAL' | 'WARNING' | 'HIGH RISK' | 'CRITICAL';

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

function avg(values: number[]): number | null {
  if (!values.length) return null;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

function rankRisk(level: RiskLevel): number {
  switch (level) {
    case 'CRITICAL':
      return 3;
    case 'HIGH RISK':
      return 2;
    case 'WARNING':
      return 1;
    default:
      return 0;
  }
}

function maxRisk(...levels: RiskLevel[]): RiskLevel {
  return levels.reduce<RiskLevel>((acc, cur) => (rankRisk(cur) > rankRisk(acc) ? cur : acc), 'NORMAL');
}

export function computeStatisticalSummary(readings: RawVitalReading[]): StatisticalSummary {
  const sorted = [...readings].sort((a, b) => a.timestamp - b.timestamp);
  const latest = sorted[sorted.length - 1] ?? null;

  const midpoint = Math.floor(sorted.length / 2);
  const prevWindow = sorted.slice(0, midpoint);
  const currWindow = sorted.slice(midpoint);

  const hrAll = sorted.map((r) => r.heart_rate).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const hrPrev = prevWindow.map((r) => r.heart_rate).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const hrCurr = currWindow.map((r) => r.heart_rate).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const spo2All = sorted.map((r) => r.spo2).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const spo2Prev = prevWindow.map((r) => r.spo2).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const spo2Curr = currWindow.map((r) => r.spo2).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const sysAll = sorted.map((r) => r.systolic).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const diaAll = sorted.map((r) => r.diastolic).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const latestEcg = latest && Array.isArray(latest.ecg) ? latest.ecg.filter((v) => typeof v === 'number' && Number.isFinite(v)) : [];
  let ecgRange: number | null = null;
  let ecgStdDev: number | null = null;
  let flatline = false;
  if (latestEcg.length >= 10) {
    const eMin = Math.min(...latestEcg);
    const eMax = Math.max(...latestEcg);
    ecgRange = Math.round((eMax - eMin) * 10) / 10;
    const mean = latestEcg.reduce((a, b) => a + b, 0) / latestEcg.length;
    const variance = latestEcg.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / latestEcg.length;
    ecgStdDev = Math.round(Math.sqrt(variance) * 10) / 10;
    flatline = ecgStdDev < 8;
  }

  const motionMags = sorted
    .map((r) => {
      if (!r.motion) return null;
      return Math.sqrt(r.motion.x ** 2 + r.motion.y ** 2 + r.motion.z ** 2);
    })
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const latestMotionMag = motionMags.length ? Math.round(motionMags[motionMags.length - 1] * 100) / 100 : null;
  const maxMotionMag = motionMags.length ? Math.round(Math.max(...motionMags) * 100) / 100 : null;
  const spikeDetected = maxMotionMag !== null && maxMotionMag >= 2.4;

  const missingSensors: string[] = [];
  if (!latest || latest.heart_rate === null) missingSensors.push('MAX30102 (معدل النبض)');
  if (!latest || latest.spo2 === null) missingSensors.push('MAX30102 (الأكسجين SpO2)');
  if (!latest || latest.systolic === null || latest.diastolic === null) missingSensors.push('جهاز ضغط الدم (غير مربوط)');
  if (!latest || !latest.ecg || latest.ecg.length === 0) missingSensors.push('AD8232 (تخطيط القلب ECG)');
  if (!latest || !latest.motion) missingSensors.push('MPU6050 (الحركة والتوازن)');

  const expectedCount = 5;
  const availableCount = expectedCount - missingSensors.length;
  const completenessPercent = latest ? Math.round((availableCount / expectedCount) * 100) : 0;

  const abnormalEvents: StatisticalSummary['abnormalEvents'] = [];
  for (const r of sorted.slice(-50)) {
    if (typeof r.spo2 === 'number') {
      if (r.spo2 < 90) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'SpO2',
          value: `${r.spo2}%`,
          note: 'انخفاض حاد في تشبع الأكسجين دون 90%',
          severity: 'CRITICAL',
        });
      } else if (r.spo2 < 94) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'SpO2',
          value: `${r.spo2}%`,
          note: 'انخفاض متوسط في تشبع الأكسجين (90–93%)',
          severity: 'HIGH RISK',
        });
      } else if (r.spo2 < 95) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'SpO2',
          value: `${r.spo2}%`,
          note: 'انخفاض طفيف في الأكسجين يستدعي المتابعة',
          severity: 'WARNING',
        });
      }
    }
    if (typeof r.heart_rate === 'number') {
      if (r.heart_rate > 130 || r.heart_rate < 45) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'Heart Rate',
          value: `${r.heart_rate} BPM`,
          note: r.heart_rate > 130 ? 'تسارع شديد في ضربات القلب' : 'تباطؤ شديد في ضربات القلب',
          severity: 'CRITICAL',
        });
      } else if (r.heart_rate > 115 || r.heart_rate < 50) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'Heart Rate',
          value: `${r.heart_rate} BPM`,
          note: r.heart_rate > 115 ? 'تسارع واضح في ضربات القلب' : 'تباطؤ واضح في ضربات القلب',
          severity: 'HIGH RISK',
        });
      } else if (r.heart_rate > 100 || r.heart_rate < 60) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'Heart Rate',
          value: `${r.heart_rate} BPM`,
          note: r.heart_rate > 100 ? 'ارتفاع طفيف فوق المعدل المعتاد' : 'انخفاض طفيف دون المعدل المعتاد',
          severity: 'WARNING',
        });
      }
    }
    if (typeof r.systolic === 'number' && typeof r.diastolic === 'number') {
      if (r.systolic >= 180 || r.diastolic >= 120 || r.systolic < 80) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'Blood Pressure',
          value: `${r.systolic}/${r.diastolic} mmHg`,
          note: r.systolic < 80 ? 'هبوط شديد في ضغط الدم' : 'ارتفاع شديد في ضغط الدم يستدعي تقييماً إسعافياً',
          severity: 'CRITICAL',
        });
      } else if (r.systolic >= 160 || r.diastolic >= 100 || r.systolic < 90) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'Blood Pressure',
          value: `${r.systolic}/${r.diastolic} mmHg`,
          note: r.systolic < 90 ? 'انخفاض ضغط الدم' : 'ارتفاع ملحوظ في ضغط الدم',
          severity: 'HIGH RISK',
        });
      } else if (r.systolic >= 140 || r.diastolic >= 90) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'Blood Pressure',
          value: `${r.systolic}/${r.diastolic} mmHg`,
          note: 'ارتفاع طفيف في قراءة ضغط الدم',
          severity: 'WARNING',
        });
      }
    }
  }

  // Risk indicators (strictly non-diagnostic)
  const latestHr = latest?.heart_rate ?? null;
  const latestSpo2 = latest?.spo2 ?? null;
  const latestSys = latest?.systolic ?? null;
  const latestDia = latest?.diastolic ?? null;

  let cardiacHealth: RiskLevel = 'NORMAL';
  if (latestHr !== null) {
    if (latestHr > 130 || latestHr < 45) cardiacHealth = 'CRITICAL';
    else if (latestHr > 115 || latestHr < 50) cardiacHealth = 'HIGH RISK';
    else if (latestHr > 100 || latestHr < 60) cardiacHealth = 'WARNING';
  }
  if (latestSys !== null && latestDia !== null) {
    if (latestSys >= 180 || latestDia >= 120 || latestSys < 80) cardiacHealth = maxRisk(cardiacHealth, 'CRITICAL');
    else if (latestSys >= 160 || latestDia >= 100 || latestSys < 90) cardiacHealth = maxRisk(cardiacHealth, 'HIGH RISK');
    else if (latestSys >= 140 || latestDia >= 90) cardiacHealth = maxRisk(cardiacHealth, 'WARNING');
  }

  let hypoxiaIndicators: RiskLevel = 'NORMAL';
  if (latestSpo2 !== null) {
    if (latestSpo2 < 90) hypoxiaIndicators = 'CRITICAL';
    else if (latestSpo2 < 94) hypoxiaIndicators = 'HIGH RISK';
    else if (latestSpo2 < 95) hypoxiaIndicators = 'WARNING';
  }

  let arrhythmiaFlags: RiskLevel = 'NORMAL';
  if (hrAll.length >= 6) {
    const hrSpread = Math.max(...hrAll.slice(-12)) - Math.min(...hrAll.slice(-12));
    if (hrSpread >= 45) arrhythmiaFlags = 'HIGH RISK';
    else if (hrSpread >= 25) arrhythmiaFlags = 'WARNING';
  }

  let abnormalCardiacChanges: RiskLevel = 'NORMAL';
  if (flatline) abnormalCardiacChanges = 'WARNING';
  if (hrPrev.length && hrCurr.length) {
    const delta = (avg(hrCurr) ?? 0) - (avg(hrPrev) ?? 0);
    if (Math.abs(delta) >= 25) abnormalCardiacChanges = maxRisk(abnormalCardiacChanges, 'HIGH RISK');
    else if (Math.abs(delta) >= 15) abnormalCardiacChanges = maxRisk(abnormalCardiacChanges, 'WARNING');
  }

  // Neurovascular evaluation flags (never diagnoses stroke)
  let neurovascularEvaluationFlags: RiskLevel = 'NORMAL';
  if (latestSys !== null && (latestSys >= 180 || (latestSys >= 160 && latestSpo2 !== null && latestSpo2 < 94))) {
    neurovascularEvaluationFlags = 'HIGH RISK';
  }
  if (spikeDetected && (cardiacHealth !== 'NORMAL' || hypoxiaIndicators !== 'NORMAL')) {
    neurovascularEvaluationFlags = maxRisk(neurovascularEvaluationFlags, 'HIGH RISK');
  } else if (spikeDetected) {
    neurovascularEvaluationFlags = maxRisk(neurovascularEvaluationFlags, 'WARNING');
  }
  if (latestSys !== null && latestSys >= 180 && (spikeDetected || (latestSpo2 !== null && latestSpo2 < 90))) {
    neurovascularEvaluationFlags = 'CRITICAL';
  }

  const dataLimitations: string[] = [
    'تخطيط القلب أحادي القناة (AD8232) لا يعوض عن تخطيط القلب الطبي ذي الـ 12 قناة لتقييم نقص التروية القلبية.',
    'النظام لا يشخّص الجلطات أو السكتات الدماغية ولا يتنبأ بحدوثها؛ المستويات المعروضة مؤشرات تنبيه فقط تستدعي التقييم الطبي المختص.',
  ];
  if (latest?.systolic === null || latest?.diastolic === null) {
    dataLimitations.push('قراءات ضغط الدم غير متوفرة حالياً، مما يحد من اكتمال تقييم المؤشرات الوعائية.');
  }
  if (latestEcg.length === 0) {
    dataLimitations.push('لا تتوفر عينات ECG صالحة في أحدث حزمة بيانات (قد يكون القطب منفصلاً أو الحساس غير موصول).');
  }
  if (sorted.length < 6) {
    dataLimitations.push('عدد القراءات التاريخية محدود؛ مقارنة الاتجاهات تكون أكثر وضوحاً مع توفر سجل أطول.');
  }

  const hrPrevMean = avg(hrPrev);
  const hrCurrMean = avg(hrCurr);
  const spo2PrevMean = avg(spo2Prev);
  const spo2CurrMean = avg(spo2Curr);

  return {
    readingCount: sorted.length,
    timeframeStart: sorted[0]?.timestamp ?? null,
    timeframeEnd: latest?.timestamp ?? null,
    completenessPercent,
    missingSensors,
    heartRate: {
      latest: latest?.heart_rate ?? null,
      min: hrAll.length ? Math.min(...hrAll) : null,
      max: hrAll.length ? Math.max(...hrAll) : null,
      mean: avg(hrAll),
      previousMean: hrPrevMean,
      deltaVsPrevious: hrPrevMean !== null && hrCurrMean !== null ? Math.round((hrCurrMean - hrPrevMean) * 10) / 10 : null,
    },
    spo2: {
      latest: latest?.spo2 ?? null,
      min: spo2All.length ? Math.min(...spo2All) : null,
      max: spo2All.length ? Math.max(...spo2All) : null,
      mean: avg(spo2All),
      previousMean: spo2PrevMean,
      deltaVsPrevious: spo2PrevMean !== null && spo2CurrMean !== null ? Math.round((spo2CurrMean - spo2PrevMean) * 10) / 10 : null,
    },
    bloodPressure: {
      latestSystolic: latestSys,
      latestDiastolic: latestDia,
      meanSystolic: avg(sysAll),
      meanDiastolic: avg(diaAll),
      maxSystolic: sysAll.length ? Math.max(...sysAll) : null,
      minSystolic: sysAll.length ? Math.min(...sysAll) : null,
      available: sysAll.length > 0 && diaAll.length > 0,
    },
    ecg: {
      samplesCount: latestEcg.length,
      amplitudeRange: ecgRange,
      stdDev: ecgStdDev,
      flatlineSuspected: flatline,
      available: latestEcg.length > 0,
    },
    motion: {
      latestMagnitudeG: latestMotionMag,
      maxMagnitudeG: maxMotionMag,
      spikeDetected,
      available: motionMags.length > 0,
    },
    abnormalEvents: abnormalEvents.slice(-15),
    riskIndicators: {
      overall: maxRisk(cardiacHealth, arrhythmiaFlags, hypoxiaIndicators, abnormalCardiacChanges, neurovascularEvaluationFlags),
      cardiacHealth,
      arrhythmiaFlags,
      hypoxiaIndicators,
      abnormalCardiacChanges,
      neurovascularEvaluationFlags,
    },
    dataLimitations,
  };
}
