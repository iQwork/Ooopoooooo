import type { SensorPluginDefinition, VitalReading } from '../types/medical';

/**
 * Extensible Sensor Registry.
 * To add a new future sensor (e.g. body temperature MAX30205, respiratory rate, glucose CGM),
 * simply append a new SensorPluginDefinition object here without rebuilding the dashboard.
 */
export const SENSOR_REGISTRY: SensorPluginDefinition[] = [
  {
    key: 'ad8232',
    name: 'تخطيط القلب الكهربائي (ECG)',
    hardware: 'AD8232',
    interfaceType: 'Analog ADC1',
    pins: 'OUT→GPIO34, LO+→GPIO32, LO-→GPIO33',
    unit: 'ADC (0–4095)',
    description: 'قراءة الموجة الكهربائية للقلب أحادية القناة وكشف انفصال الأقطاب.',
    isInstalledByDefault: true,
    extractValue: (r: VitalReading | null) =>
      r && Array.isArray(r.ecg) && r.ecg.length > 0 ? `${r.ecg.length} عينة` : null,
    hasData: (r: VitalReading | null) => Boolean(r && Array.isArray(r.ecg) && r.ecg.length > 0),
  },
  {
    key: 'max30102_hr',
    name: 'معدل ضربات القلب',
    hardware: 'MAX30102',
    interfaceType: 'I2C (0x57)',
    pins: 'SDA→GPIO21, SCL→GPIO22',
    unit: 'BPM',
    description: 'قياس معدل النبض القلبي عبر البصريات الضوئية PPG.',
    isInstalledByDefault: true,
    extractValue: (r: VitalReading | null) =>
      r && typeof r.heart_rate === 'number' ? `${r.heart_rate} BPM` : null,
    hasData: (r: VitalReading | null) => Boolean(r && typeof r.heart_rate === 'number'),
  },
  {
    key: 'max30102_spo2',
    name: 'تشبع الأكسجين في الدم (SpO2)',
    hardware: 'MAX30102',
    interfaceType: 'I2C (0x57)',
    pins: 'SDA→GPIO21, SCL→GPIO22',
    unit: '%',
    description: 'نسبة تشبع الهيموغلوبين بالأكسجين عبر الأشعة الحمراء وتحت الحمراء.',
    isInstalledByDefault: true,
    extractValue: (r: VitalReading | null) =>
      r && typeof r.spo2 === 'number' ? `${r.spo2}%` : null,
    hasData: (r: VitalReading | null) => Boolean(r && typeof r.spo2 === 'number'),
  },
  {
    key: 'blood_pressure',
    name: 'ضغط الدم (انقباضي / انبساطي)',
    hardware: 'وحدة قياس ضغط متوافقة (مستقبلاً)',
    interfaceType: 'UART / BLE',
    pins: 'اختياري عند التوفر',
    unit: 'mmHg',
    description: 'يُرسل تلقائياً كـ null إلى حين ربط جهاز قياس ضغط متوافق مع ESP32.',
    isInstalledByDefault: false,
    extractValue: (r: VitalReading | null) =>
      r && typeof r.systolic === 'number' && typeof r.diastolic === 'number'
        ? `${r.systolic}/${r.diastolic} mmHg`
        : null,
    hasData: (r: VitalReading | null) =>
      Boolean(r && typeof r.systolic === 'number' && typeof r.diastolic === 'number'),
  },
  {
    key: 'mpu6050',
    name: 'الحركة والتسارع والتوازن',
    hardware: 'MPU6050',
    interfaceType: 'I2C (0x68)',
    pins: 'SDA→GPIO21, SCL→GPIO22',
    unit: 'g (X/Y/Z)',
    description: 'قياس التسارع ثلاثي المحاور لرصد السقوط المفاجئ أو فقدان التوازن أو الحركة غير الطبيعية.',
    isInstalledByDefault: true,
    extractValue: (r: VitalReading | null) => {
      if (!r || !r.motion) return null;
      const mag = Math.sqrt(r.motion.x ** 2 + r.motion.y ** 2 + r.motion.z ** 2);
      return `${mag.toFixed(2)} g`;
    },
    hasData: (r: VitalReading | null) => Boolean(r && r.motion !== null),
  },
  {
    key: 'battery',
    name: 'مراقبة بطارية الجهاز',
    hardware: 'مقسم جهد LiPo 100kΩ/100kΩ',
    interfaceType: 'Analog ADC1',
    pins: 'GPIO35 (اختياري)',
    unit: '%',
    description: 'عرض نسبة الشحن إذا أرسل الجهاز قراءة البطارية ضمن حزمة JSON.',
    isInstalledByDefault: false,
    extractValue: (r: VitalReading | null) =>
      r && typeof r.battery === 'number' ? `${Math.round(r.battery)}%` : null,
    hasData: (r: VitalReading | null) => Boolean(r && typeof r.battery === 'number'),
  },
];

export const RTDB_PATHS = {
  patientProfile: 'patients/patient_001/profile',
  deviceRoot: 'devices/device_001',
  deviceStatus: 'devices/device_001/status',
  deviceSensors: 'devices/device_001/sensors',
  deviceLastUpdate: 'devices/device_001/last_update',
  readingLatest: 'readings/patient_001/latest',
  readingHistory: 'readings/patient_001/history',
  alertsRoot: 'alerts/patient_001',
  aiLatest: 'ai_analysis/patient_001/latest',
  aiHistory: 'ai_analysis/patient_001/history',
  thresholds: 'config/thresholds',
} as const;
