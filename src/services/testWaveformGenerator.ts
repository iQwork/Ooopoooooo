import type { VitalReading } from '../types/medical';

/**
 * STRICTLY OPTIONAL DIAGNOSTIC TEST GENERATOR.
 * - OFF by default. Never runs automatically.
 * - Every generated reading is tagged `data_source: 'test_simulation'` so the UI
 *   explicitly warns that it is a technical simulation and NOT real patient data.
 */
export function generateSyntheticEcgWave(sampleCount = 60, phaseOffset = 0): number[] {
  const out: number[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const t = ((i + phaseOffset) % 28) / 28;
    let v = 2048;
    // P wave
    v += 130 * Math.exp(-Math.pow((t - 0.16) / 0.035, 2));
    // Q dip
    v -= 170 * Math.exp(-Math.pow((t - 0.30) / 0.012, 2));
    // R spike
    v += 1180 * Math.exp(-Math.pow((t - 0.34) / 0.016, 2));
    // S dip
    v -= 310 * Math.exp(-Math.pow((t - 0.38) / 0.014, 2));
    // T wave
    v += 290 * Math.exp(-Math.pow((t - 0.62) / 0.055, 2));
    // Mild baseline variation
    v += Math.sin((i + phaseOffset) * 0.25) * 18;
    out.push(Math.round(Math.max(0, Math.min(4095, v))));
  }
  return out;
}

export function createDiagnosticTestPacket(stepIndex: number): VitalReading {
  const now = Date.now();
  const hr = Math.round(74 + Math.sin(stepIndex * 0.4) * 6 + (stepIndex % 11 === 0 ? 18 : 0));
  const spo2 = Math.round(98 - (stepIndex % 13 === 0 ? 5 : stepIndex % 2 === 0 ? 1 : 0));
  const sys = Math.round(122 + Math.sin(stepIndex * 0.25) * 8);
  const dia = Math.round(79 + Math.cos(stepIndex * 0.25) * 5);

  return {
    id: `sim_${now}_${stepIndex}`,
    device_id: 'device_001',
    timestamp: now,
    heart_rate: hr,
    spo2,
    systolic: sys,
    diastolic: dia,
    ecg: generateSyntheticEcgWave(60, stepIndex * 7),
    motion: {
      x: Math.round((Math.sin(stepIndex * 0.5) * 0.08) * 100) / 100,
      y: Math.round((Math.cos(stepIndex * 0.4) * 0.06) * 100) / 100,
      z: Math.round((0.98 + Math.sin(stepIndex * 0.3) * 0.03) * 100) / 100,
    },
    battery: Math.max(25, 88 - Math.floor(stepIndex / 10)),
    sensors_status: {
      ad8232: 'connected',
      max30102: 'connected',
      mpu6050: 'connected',
      blood_pressure: 'connected',
    },
    data_source: 'test_simulation',
  };
}
