import type {
  AlertThresholds,
  MedicalAlert,
  RiskLevel,
  StatisticalSummary,
  VitalReading,
} from '../types/medical';

export const DEFAULT_THRESHOLDS: AlertThresholds = {
  hrLowWarning: 60,
  hrLowCritical: 45,
  hrHighWarning: 100,
  hrHighCritical: 130,
  spo2Warning: 95,
  spo2HighRisk: 93,
  spo2Critical: 90,
  sysWarning: 140,
  sysHighRisk: 160,
  sysCritical: 180,
  diaWarning: 90,
  diaHighRisk: 100,
  staleSeconds: 20,
  offlineSeconds: 60,
};

export const RISK_META: Record<
  RiskLevel,
  {
    labelEn: RiskLevel;
    labelAr: string;
    descriptionAr: string;
    textClass: string;
    bgClass: string;
    borderClass: string;
    accentHex: string;
  }
> = {
  NORMAL: {
    labelEn: 'NORMAL',
    labelAr: 'مستقر',
    descriptionAr: 'مؤشرات مستقرة ضمن النطاق المعتاد للبيانات المتوفرة.',
    textClass: 'text-emerald-800',
    bgClass: 'bg-emerald-50',
    borderClass: 'border-emerald-200',
    accentHex: '#15803D',
  },
  WARNING: {
    labelEn: 'WARNING',
    labelAr: 'تنبيه للمتابعة',
    descriptionAr: 'وجود تغيرات تستدعي الانتباه وإعادة الفحص.',
    textClass: 'text-amber-800',
    bgClass: 'bg-amber-50',
    borderClass: 'border-amber-200',
    accentHex: '#B45309',
  },
  'HIGH RISK': {
    labelEn: 'HIGH RISK',
    labelAr: 'مؤشرات مقلقة',
    descriptionAr: 'وجود مؤشرات مقلقة تستدعي تقييماً طبياً عاجلاً.',
    textClass: 'text-orange-800',
    bgClass: 'bg-orange-50',
    borderClass: 'border-orange-200',
    accentHex: '#C2410C',
  },
  CRITICAL: {
    labelEn: 'CRITICAL',
    labelAr: 'حالة إسعافية',
    descriptionAr: 'وجود قراءات أو علامات تستدعي التصرف الإسعافي الفوري.',
    textClass: 'text-red-800',
    bgClass: 'bg-red-50',
    borderClass: 'border-red-200',
    accentHex: '#B91C1C',
  },
};

function avg(arr: number[]): number | null {
  if (!arr.length) return null;
  return Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;
}

function rank(level: RiskLevel): number {
  if (level === 'CRITICAL') return 3;
  if (level === 'HIGH RISK') return 2;
  if (level === 'WARNING') return 1;
  return 0;
}

function maxRisk(...levels: RiskLevel[]): RiskLevel {
  return levels.reduce<RiskLevel>((a, b) => (rank(b) > rank(a) ? b : a), 'NORMAL');
}

export function evaluateFreshness(
  lastTimestamp: number | null,
  nowMs: number,
  thresholds: AlertThresholds = DEFAULT_THRESHOLDS
): 'online' | 'stale' | 'offline' | 'awaiting' {
  if (!lastTimestamp) return 'awaiting';
  const ageSec = (nowMs - lastTimestamp) / 1000;
  if (ageSec <= thresholds.staleSeconds) return 'online';
  if (ageSec <= thresholds.offlineSeconds) return 'stale';
  return 'offline';
}

export function computeLocalStats(
  readings: VitalReading[],
  thresholds: AlertThresholds = DEFAULT_THRESHOLDS
): StatisticalSummary {
  const sorted = [...readings].sort((a, b) => a.timestamp - b.timestamp);
  const latest = sorted[sorted.length - 1] ?? null;
  const mid = Math.floor(sorted.length / 2);
  const prev = sorted.slice(0, mid);
  const curr = sorted.slice(mid);

  const hrAll = sorted.map((r) => r.heart_rate).filter((v): v is number => typeof v === 'number');
  const hrPrev = prev.map((r) => r.heart_rate).filter((v): v is number => typeof v === 'number');
  const hrCurr = curr.map((r) => r.heart_rate).filter((v): v is number => typeof v === 'number');

  const spo2All = sorted.map((r) => r.spo2).filter((v): v is number => typeof v === 'number');
  const spo2Prev = prev.map((r) => r.spo2).filter((v): v is number => typeof v === 'number');
  const spo2Curr = curr.map((r) => r.spo2).filter((v): v is number => typeof v === 'number');

  const sysAll = sorted.map((r) => r.systolic).filter((v): v is number => typeof v === 'number');
  const diaAll = sorted.map((r) => r.diastolic).filter((v): v is number => typeof v === 'number');

  const latestEcg = latest && Array.isArray(latest.ecg) ? latest.ecg : [];
  let ecgRange: number | null = null;
  let ecgStdDev: number | null = null;
  let flatline = false;
  if (latestEcg.length >= 10) {
    ecgRange = Math.round((Math.max(...latestEcg) - Math.min(...latestEcg)) * 10) / 10;
    const m = latestEcg.reduce((a, b) => a + b, 0) / latestEcg.length;
    ecgStdDev = Math.round(Math.sqrt(latestEcg.reduce((a, b) => a + (b - m) ** 2, 0) / latestEcg.length) * 10) / 10;
    flatline = ecgStdDev < 8;
  }

  const mags = sorted
    .map((r) => (r.motion ? Math.sqrt(r.motion.x ** 2 + r.motion.y ** 2 + r.motion.z ** 2) : null))
    .filter((v): v is number => v !== null);
  const latestMag = mags.length ? Math.round(mags[mags.length - 1] * 100) / 100 : null;
  const maxMag = mags.length ? Math.round(Math.max(...mags) * 100) / 100 : null;
  const spikeDetected = maxMag !== null && maxMag >= 2.4;

  const missingSensors: string[] = [];
  if (!latest || latest.heart_rate === null) missingSensors.push('MAX30102 (معدل النبض)');
  if (!latest || latest.spo2 === null) missingSensors.push('MAX30102 (SpO2)');
  if (!latest || latest.systolic === null || latest.diastolic === null) missingSensors.push('قياس ضغط الدم');
  if (!latest || !latest.ecg?.length) missingSensors.push('AD8232 (ECG)');
  if (!latest || !latest.motion) missingSensors.push('MPU6050 (الحركة)');

  const completenessPercent = latest ? Math.round(((5 - missingSensors.length) / 5) * 100) : 0;

  const abnormalEvents: StatisticalSummary['abnormalEvents'] = [];
  for (const r of sorted.slice(-60)) {
    if (typeof r.spo2 === 'number' && r.spo2 < thresholds.spo2Warning) {
      const sev: RiskLevel =
        r.spo2 < thresholds.spo2Critical
          ? 'CRITICAL'
          : r.spo2 <= thresholds.spo2HighRisk
          ? 'HIGH RISK'
          : 'WARNING';
      abnormalEvents.push({
        timestamp: r.timestamp,
        metric: 'SpO2',
        value: `${r.spo2}%`,
        note: sev === 'CRITICAL' ? 'انخفاض حرج في الأكسجين' : 'انخفاض تشبع الأكسجين عن الحد المرجعي',
        severity: sev,
      });
    }
    if (typeof r.heart_rate === 'number') {
      if (r.heart_rate > thresholds.hrHighCritical || r.heart_rate < thresholds.hrLowCritical) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'Heart Rate',
          value: `${r.heart_rate} BPM`,
          note: r.heart_rate > thresholds.hrHighCritical ? 'تسارع شديد في النبض' : 'تباطؤ شديد في النبض',
          severity: 'CRITICAL',
        });
      } else if (r.heart_rate > thresholds.hrHighWarning || r.heart_rate < thresholds.hrLowWarning) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'Heart Rate',
          value: `${r.heart_rate} BPM`,
          note: r.heart_rate > thresholds.hrHighWarning ? 'ارتفاع معدل النبض' : 'انخفاض معدل النبض',
          severity: r.heart_rate > thresholds.hrHighWarning + 15 || r.heart_rate < thresholds.hrLowWarning - 10 ? 'HIGH RISK' : 'WARNING',
        });
      }
    }
    if (typeof r.systolic === 'number' && typeof r.diastolic === 'number') {
      if (r.systolic >= thresholds.sysCritical || r.diastolic >= 120 || r.systolic < 80) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'Blood Pressure',
          value: `${r.systolic}/${r.diastolic} mmHg`,
          note: r.systolic < 80 ? 'هبوط شديد في ضغط الدم' : 'ارتفاع حرج في ضغط الدم',
          severity: 'CRITICAL',
        });
      } else if (r.systolic >= thresholds.sysHighRisk || r.diastolic >= thresholds.diaHighRisk || r.systolic < 90) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'Blood Pressure',
          value: `${r.systolic}/${r.diastolic} mmHg`,
          note: r.systolic < 90 ? 'انخفاض ضغط الدم' : 'ارتفاع ملحوظ في ضغط الدم',
          severity: 'HIGH RISK',
        });
      } else if (r.systolic >= thresholds.sysWarning || r.diastolic >= thresholds.diaWarning) {
        abnormalEvents.push({
          timestamp: r.timestamp,
          metric: 'Blood Pressure',
          value: `${r.systolic}/${r.diastolic} mmHg`,
          note: 'ارتفاع طفيف في ضغط الدم',
          severity: 'WARNING',
        });
      }
    }
  }

  let cardiacHealth: RiskLevel = 'NORMAL';
  if (latest?.heart_rate !== null && latest?.heart_rate !== undefined) {
    const hr = latest.heart_rate;
    if (hr > thresholds.hrHighCritical || hr < thresholds.hrLowCritical) cardiacHealth = 'CRITICAL';
    else if (hr > thresholds.hrHighWarning + 15 || hr < thresholds.hrLowWarning - 10) cardiacHealth = 'HIGH RISK';
    else if (hr > thresholds.hrHighWarning || hr < thresholds.hrLowWarning) cardiacHealth = 'WARNING';
  }
  if (latest?.systolic !== null && latest?.systolic !== undefined && latest?.diastolic !== null && latest?.diastolic !== undefined) {
    if (latest.systolic >= thresholds.sysCritical || latest.diastolic >= 120 || latest.systolic < 80) {
      cardiacHealth = maxRisk(cardiacHealth, 'CRITICAL');
    } else if (latest.systolic >= thresholds.sysHighRisk || latest.diastolic >= thresholds.diaHighRisk || latest.systolic < 90) {
      cardiacHealth = maxRisk(cardiacHealth, 'HIGH RISK');
    } else if (latest.systolic >= thresholds.sysWarning || latest.diastolic >= thresholds.diaWarning) {
      cardiacHealth = maxRisk(cardiacHealth, 'WARNING');
    }
  }

  let hypoxiaIndicators: RiskLevel = 'NORMAL';
  if (typeof latest?.spo2 === 'number') {
    if (latest.spo2 < thresholds.spo2Critical) hypoxiaIndicators = 'CRITICAL';
    else if (latest.spo2 <= thresholds.spo2HighRisk) hypoxiaIndicators = 'HIGH RISK';
    else if (latest.spo2 < thresholds.spo2Warning) hypoxiaIndicators = 'WARNING';
  }

  let arrhythmiaFlags: RiskLevel = 'NORMAL';
  if (hrAll.length >= 6) {
    const slice = hrAll.slice(-12);
    const spread = Math.max(...slice) - Math.min(...slice);
    if (spread >= 45) arrhythmiaFlags = 'HIGH RISK';
    else if (spread >= 25) arrhythmiaFlags = 'WARNING';
  }

  let abnormalCardiacChanges: RiskLevel = flatline ? 'WARNING' : 'NORMAL';
  const hrPrevMean = avg(hrPrev);
  const hrCurrMean = avg(hrCurr);
  if (hrPrevMean !== null && hrCurrMean !== null) {
    const diff = Math.abs(hrCurrMean - hrPrevMean);
    if (diff >= 25) abnormalCardiacChanges = maxRisk(abnormalCardiacChanges, 'HIGH RISK');
    else if (diff >= 15) abnormalCardiacChanges = maxRisk(abnormalCardiacChanges, 'WARNING');
  }

  let neurovascularEvaluationFlags: RiskLevel = 'NORMAL';
  if (latest?.systolic !== null && latest?.systolic !== undefined) {
    if (latest.systolic >= thresholds.sysCritical) neurovascularEvaluationFlags = 'HIGH RISK';
    if (latest.systolic >= thresholds.sysHighRisk && typeof latest.spo2 === 'number' && latest.spo2 <= thresholds.spo2HighRisk) {
      neurovascularEvaluationFlags = 'HIGH RISK';
    }
  }
  if (spikeDetected) {
    neurovascularEvaluationFlags = maxRisk(
      neurovascularEvaluationFlags,
      cardiacHealth !== 'NORMAL' || hypoxiaIndicators !== 'NORMAL' ? 'HIGH RISK' : 'WARNING'
    );
  }
  if (typeof latest?.systolic === 'number' && latest.systolic >= thresholds.sysCritical && (spikeDetected || (typeof latest.spo2 === 'number' && latest.spo2 < thresholds.spo2Critical))) {
    neurovascularEvaluationFlags = 'CRITICAL';
  }

  const dataLimitations = [
    'لا تُعد مستويات المخاطر تشخيصاً للجلطة القلبية أو السكتة الدماغية ولا تقدم نسب احتمال أو تنبؤاً مؤكداً.',
    'تخطيط القلب AD8232 أحادي القناة يكتشف التغيرات الأساسية فقط ولا يعوض عن التخطيط الطبي ذي الـ 12 قناة.',
  ];
  if (sysAll.length === 0) {
    dataLimitations.push('لا تتوفر قراءات ضغط دم في هذه الفترة — مؤشرات التقييم الوعائي غير مكتملة.');
  }
  if (!latestEcg.length) {
    dataLimitations.push('لا توجد عينات ECG متوفرة في أحدث قراءة.');
  }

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
      latestSystolic: latest?.systolic ?? null,
      latestDiastolic: latest?.diastolic ?? null,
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
      latestMagnitudeG: latestMag,
      maxMagnitudeG: maxMag,
      spikeDetected,
      available: mags.length > 0,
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

export function deriveAlertsFromReadings(
  latest: VitalReading | null,
  freshness: 'online' | 'stale' | 'offline' | 'awaiting',
  thresholds: AlertThresholds = DEFAULT_THRESHOLDS
): MedicalAlert[] {
  const out: MedicalAlert[] = [];
  const now = Date.now();

  if (freshness === 'offline') {
    out.push({
      id: 'tech_offline',
      category: 'technical',
      severity: 'HIGH RISK',
      title: 'انقطاع اتصال الجهاز device_001',
      detail: `لم تصل أي قراءة جديدة منذ أكثر من ${thresholds.offlineSeconds} ثانية. تحقق من تغذية ESP32 وشبكة Wi-Fi.`,
      metric: 'الاتصال',
      value: 'منقطع',
      timestamp: latest?.timestamp ?? now,
      acknowledged: false,
    });
  } else if (freshness === 'stale') {
    out.push({
      id: 'tech_stale',
      category: 'technical',
      severity: 'WARNING',
      title: 'تأخر في وصول البيانات من الجهاز',
      detail: `تجاوز الفاصل الزمني ${thresholds.staleSeconds} ثانية منذ آخر قراءة واردة.`,
      metric: 'حداثة البيانات',
      value: 'متأخرة',
      timestamp: latest?.timestamp ?? now,
      acknowledged: false,
    });
  }

  if (!latest) return out;

  if (latest.heart_rate === null || latest.spo2 === null || !latest.ecg?.length) {
    const missing: string[] = [];
    if (latest.heart_rate === null) missing.push('النبض');
    if (latest.spo2 === null) missing.push('الأكسجين');
    if (!latest.ecg?.length) missing.push('ECG');
    out.push({
      id: `tech_incomplete_${latest.timestamp}`,
      category: 'technical',
      severity: 'WARNING',
      title: 'بيانات غير مكتملة أو غير موثوقة',
      detail: `الحزمة الأخيرة تفتقر إلى: ${missing.join('، ')}. قد تكون الأقطاب أو الحساسات منفصلة.`,
      metric: 'جودة البيانات',
      value: 'ناقصة',
      timestamp: latest.timestamp,
      acknowledged: false,
    });
  }

  if (latest.ecg && latest.ecg.length >= 10) {
    const m = latest.ecg.reduce((a, b) => a + b, 0) / latest.ecg.length;
    const sd = Math.sqrt(latest.ecg.reduce((a, b) => a + (b - m) ** 2, 0) / latest.ecg.length);
    if (sd < 8) {
      out.push({
        id: `med_ecg_flat_${latest.timestamp}`,
        category: 'technical',
        severity: 'HIGH RISK',
        title: 'اشتباه إشارة ECG مسطّحة أو انفصال أقطاب',
        detail: 'الانحراف المعياري لموجة AD8232 منخفض جداً. افحص التصاق الأقطاب RA/LA/RL فوراً.',
        metric: 'AD8232 ECG',
        value: `SD ${sd.toFixed(1)}`,
        timestamp: latest.timestamp,
        acknowledged: false,
      });
    }
  }

  if (typeof latest.spo2 === 'number' && latest.spo2 < thresholds.spo2Warning) {
    const sev: RiskLevel =
      latest.spo2 < thresholds.spo2Critical
        ? 'CRITICAL'
        : latest.spo2 <= thresholds.spo2HighRisk
        ? 'HIGH RISK'
        : 'WARNING';
    out.push({
      id: `med_spo2_${latest.timestamp}`,
      category: 'medical',
      severity: sev,
      title: sev === 'CRITICAL' ? 'انخفاض حرج في تشبع الأكسجين (SpO2)' : 'انخفاض تشبع الأكسجين عن الحد المرجعي',
      detail: `القراءة المسجلة ${latest.spo2}% (الحد التحذيري ${thresholds.spo2Warning}%). يُرجى التحقق من وضع المستشعر وتقييم الحالة.`,
      metric: 'SpO2',
      value: `${latest.spo2}%`,
      timestamp: latest.timestamp,
      acknowledged: false,
    });
  }

  if (typeof latest.heart_rate === 'number') {
    const hr = latest.heart_rate;
    if (hr > thresholds.hrHighCritical || hr < thresholds.hrLowCritical) {
      out.push({
        id: `med_hr_crit_${latest.timestamp}`,
        category: 'medical',
        severity: 'CRITICAL',
        title: hr > thresholds.hrHighCritical ? 'تسارع حرج في معدل ضربات القلب' : 'تباطؤ حرج في معدل ضربات القلب',
        detail: `سجّل المستشعر ${hr} BPM خارج الحدود الحرجة (${thresholds.hrLowCritical}–${thresholds.hrHighCritical}).`,
        metric: 'Heart Rate',
        value: `${hr} BPM`,
        timestamp: latest.timestamp,
        acknowledged: false,
      });
    } else if (hr > thresholds.hrHighWarning || hr < thresholds.hrLowWarning) {
      out.push({
        id: `med_hr_warn_${latest.timestamp}`,
        category: 'medical',
        severity: hr > thresholds.hrHighWarning + 15 || hr < thresholds.hrLowWarning - 10 ? 'HIGH RISK' : 'WARNING',
        title: hr > thresholds.hrHighWarning ? 'ارتفاع معدل ضربات القلب' : 'انخفاض معدل ضربات القلب',
        detail: `سجّل المستشعر ${hr} BPM (النطاق المعتاد ${thresholds.hrLowWarning}–${thresholds.hrHighWarning}).`,
        metric: 'Heart Rate',
        value: `${hr} BPM`,
        timestamp: latest.timestamp,
        acknowledged: false,
      });
    }
  }

  if (typeof latest.systolic === 'number' && typeof latest.diastolic === 'number') {
    const { systolic, diastolic } = latest;
    if (systolic >= thresholds.sysCritical || diastolic >= 120 || systolic < 80) {
      out.push({
        id: `med_bp_crit_${latest.timestamp}`,
        category: 'medical',
        severity: 'CRITICAL',
        title: systolic < 80 ? 'هبوط حرج في ضغط الدم' : 'ارتفاع حرج في ضغط الدم',
        detail: `القراءة المسجلة ${systolic}/${diastolic} mmHg تستدعي تقييماً طبياً إسعافياً.`,
        metric: 'Blood Pressure',
        value: `${systolic}/${diastolic}`,
        timestamp: latest.timestamp,
        acknowledged: false,
      });
    } else if (systolic >= thresholds.sysWarning || diastolic >= thresholds.diaWarning || systolic < 90) {
      out.push({
        id: `med_bp_warn_${latest.timestamp}`,
        category: 'medical',
        severity: systolic >= thresholds.sysHighRisk || diastolic >= thresholds.diaHighRisk ? 'HIGH RISK' : 'WARNING',
        title: systolic < 90 ? 'انخفاض ضغط الدم' : 'ارتفاع ضغط الدم',
        detail: `القراءة المسجلة ${systolic}/${diastolic} mmHg.`,
        metric: 'Blood Pressure',
        value: `${systolic}/${diastolic}`,
        timestamp: latest.timestamp,
        acknowledged: false,
      });
    }
  }

  if (latest.motion) {
    const mag = Math.sqrt(latest.motion.x ** 2 + latest.motion.y ** 2 + latest.motion.z ** 2);
    if (mag >= 2.4) {
      out.push({
        id: `med_motion_${latest.timestamp}`,
        category: 'medical',
        severity: 'WARNING',
        title: 'رصد حركة مفاجئة عالية التسارع (MPU6050)',
        detail: `وصل مقدار التسارع الكلي إلى ${mag.toFixed(2)} g — يُرجى الاطمئنان على توازن المريض أو التحقق من ثبات الجهاز.`,
        metric: 'Motion',
        value: `${mag.toFixed(2)} g`,
        timestamp: latest.timestamp,
        acknowledged: false,
      });
    }
  }

  return out;
}

export function formatTimeAr(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString('ar-SA', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatDateTimeAr(ts: number | null): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('ar-SA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
