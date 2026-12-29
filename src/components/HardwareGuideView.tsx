import { useEffect, useState } from 'react';
import { Copy, Check, Download, Send, AlertTriangle, Cable, KeyRound } from 'lucide-react';
import {
  fetchDeviceKeyStatus,
  fetchProjectFile,
  generateEsp32DeviceKey,
  sendTestPacketToServer,
} from '../services/apiClient';
import { saveFirestoreDeviceKeyMeta } from '../services/firestoreService';
import type { VitalReading } from '../types/medical';

interface HardwareGuideViewProps {
  sessionToken: string | null;
  onPacketSent: (packet: VitalReading) => void;
}

const SAMPLE_JSON = `{
  "device_id": "device_001",
  "timestamp": 0,
  "heart_rate": 75,
  "spo2": 98,
  "systolic": null,
  "diastolic": null,
  "ecg": [1980, 2045, 2410, 1890, 2010],
  "motion": { "x": 0.02, "y": -0.01, "z": 0.99 },
  "battery": 86,
  "sensors_status": {
    "ad8232": "connected",
    "max30102": "connected",
    "mpu6050": "connected",
    "blood_pressure": "not_installed"
  }
}`;

const PINOUT_ROWS = [
  { sensor: 'AD8232 (ECG)', sensorPin: '3.3V', espPin: '3V3', note: 'تغذية 3.3V فقط — لا تصل بـ 5V إطلاقاً' },
  { sensor: 'AD8232 (ECG)', sensorPin: 'GND', espPin: 'GND', note: 'أرضي مشترك' },
  { sensor: 'AD8232 (ECG)', sensorPin: 'OUTPUT', espPin: 'GPIO 34', note: 'مدخل تناظري ADC1 يعمل بثبات مع Wi-Fi' },
  { sensor: 'AD8232 (ECG)', sensorPin: 'LO+', espPin: 'GPIO 32', note: 'كشف انفصال القطب الموجب' },
  { sensor: 'AD8232 (ECG)', sensorPin: 'LO-', espPin: 'GPIO 33', note: 'كشف انفصال القطب السالب' },
  { sensor: 'MAX30102 (النبض/الأكسجين)', sensorPin: 'VIN / GND', espPin: '3V3 / GND', note: 'تغذية 3.3V' },
  { sensor: 'MAX30102 (النبض/الأكسجين)', sensorPin: 'SDA / SCL', espPin: 'GPIO 21 / 22', note: 'ناقل I2C (العنوان 0x57)' },
  { sensor: 'MPU6050 (الحركة والتوازن)', sensorPin: 'VCC / GND', espPin: '3V3 / GND', note: 'تغذية 3.3V' },
  { sensor: 'MPU6050 (الحركة والتوازن)', sensorPin: 'SDA / SCL', espPin: 'GPIO 21 / 22', note: 'مشترك مع MAX30102 (العنوان 0x68)' },
  { sensor: 'مراقبة البطارية (اختياري)', sensorPin: 'مقسم 100k/100k', espPin: 'GPIO 35', note: 'قياس جهد LiPo 3.7V بأمان' },
];

export function HardwareGuideView({ sessionToken, onPacketSent }: HardwareGuideViewProps) {
  const [copied, setCopied] = useState(false);
  const [customJson, setCustomJson] = useState(SAMPLE_JSON);
  const [sendResult, setSendResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [deviceKey, setDeviceKey] = useState<string | null>(null);
  const [keyMeta, setKeyMeta] = useState<{ configured: boolean; keyHint: string | null; updatedAt: number | null }>({
    configured: false,
    keyHint: null,
    updatedAt: null,
  });
  const [keyCopied, setKeyCopied] = useState(false);
  const [generatingKey, setGeneratingKey] = useState(false);

  const apiEndpoint =
    typeof window !== 'undefined' ? `${window.location.origin}/api/esp32/ingest` : '/api/esp32/ingest';

  useEffect(() => {
    if (!sessionToken) return;
    let active = true;
    fetchDeviceKeyStatus(sessionToken)
      .then((st) => {
        if (active) {
          setKeyMeta({
            configured: Boolean(st.configured),
            keyHint: st.keyHint ?? null,
            updatedAt: st.updatedAt ?? null,
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [sessionToken]);

  const handleGenerateKey = async () => {
    if (!sessionToken) {
      setSendResult({ ok: false, text: 'سجّل الدخول بحساب Google أو الدخول المحلي لتوليد مفتاح ربط الجهاز.' });
      return;
    }
    setGeneratingKey(true);
    setSendResult(null);
    try {
      const res = await generateEsp32DeviceKey(sessionToken);
      setDeviceKey(res.deviceKey);
      setKeyMeta({
        configured: true,
        keyHint: res.keyHint,
        updatedAt: res.updatedAt,
      });
      setKeyCopied(false);
      await saveFirestoreDeviceKeyMeta({
        device_id: 'device_001',
        keyHash: res.keyHash,
        keyHint: res.keyHint,
        updated_at: res.updatedAt,
      }).catch(() => {});
    } catch (err) {
      setSendResult({ ok: false, text: err instanceof Error ? err.message : 'تعذر توليد المفتاح.' });
    } finally {
      setGeneratingKey(false);
    }
  };

  const handleCopyKey = async () => {
    if (!deviceKey) return;
    await navigator.clipboard.writeText(deviceKey).catch(() => {});
    setKeyCopied(true);
    setTimeout(() => setKeyCopied(false), 1800);
  };

  const handleCopyJson = async () => {
    await navigator.clipboard.writeText(SAMPLE_JSON).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadSketch = async (file: 'esp32-sketch' | 'simulator-sketch' = 'esp32-sketch') => {
    if (!sessionToken) {
      setSendResult({ ok: false, text: 'سجّل الدخول بحساب Google أو الدخول المحلي لتحميل ملف الكود البرمجي.' });
      return;
    }
    try {
      const text = await fetchProjectFile(sessionToken, file);
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file === 'simulator-sketch' ? 'simulator.ino' : 'esp32_medical_monitor.ino';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setSendResult({ ok: false, text: err instanceof Error ? err.message : 'تعذر تحميل ملف Arduino.' });
    }
  };

  const handleSendTestPacket = async () => {
    setSendResult(null);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(customJson);
    } catch {
      setSendResult({ ok: false, text: 'صيغة JSON غير صحيحة. تحقق من الفواصل والأقواس.' });
      return;
    }
    parsed.timestamp = Date.now();
    parsed.data_source = 'test_simulation';

    if (!sessionToken) {
      setSendResult({ ok: false, text: 'يتطلب إرسال حزمة الاختبار تسجيل الدخول بحساب Google أو الدخول المحلي.' });
      return;
    }

    setSending(true);
    try {
      const res = await sendTestPacketToServer(sessionToken, parsed);
      if (res.ok) {
        onPacketSent({
          id: res.id,
          device_id: 'device_001',
          patient_id: 'patient_001',
          timestamp: parsed.timestamp as number,
          heart_rate: typeof parsed.heart_rate === 'number' ? parsed.heart_rate : null,
          spo2: typeof parsed.spo2 === 'number' ? parsed.spo2 : null,
          systolic: typeof parsed.systolic === 'number' ? parsed.systolic : null,
          diastolic: typeof parsed.diastolic === 'number' ? parsed.diastolic : null,
          ecg: Array.isArray(parsed.ecg) ? (parsed.ecg as number[]) : [],
          motion: (parsed.motion as VitalReading['motion']) ?? null,
          battery: typeof parsed.battery === 'number' ? parsed.battery : null,
          data_source: res.data_source ?? 'test_simulation',
        });
        setSendResult({ ok: true, text: 'تم التحقق من الحزمة واستقبالها عبر /api/esp32/ingest وحفظها في اللوحة (موسومة كـ test_simulation).' });
      } else {
        setSendResult({ ok: false, text: res.error || 'رُفضت الحزمة من الخادم.' });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Intro & Sketch Download */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Cable className="w-5 h-5 text-[#0F4C81]" />
            ما الذي تربطه بالعقل الإلكتروني (ESP32) لإرسال البيانات للموقع؟
          </h2>
          <p className="text-xs text-slate-500 max-w-2xl leading-relaxed">
            يتكون الجهاز من لوحة ESP32 متصلة بمستشعرات AD8232 وMAX30102 وMPU6050 عبر 3.3V، ثم ترسل حزمة JSON مشفّرة عبر HTTPS إلى <code className="font-mono text-slate-700">/api/esp32/ingest</code> ليتم التحقق منها وعرضها وحفظها في Cloud Firestore.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleDownloadSketch('simulator-sketch')}
            className="flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium text-[#0F4C81] border border-[#0F4C81]/30 hover:bg-[#0F4C81]/5 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            تحميل محاكي Wokwi (simulator.ino)
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadSketch('esp32-sketch')}
            className="flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            تحميل كود ESP32 (.ino)
          </button>
        </div>
      </section>

      {/* In-App ESP32 Device Key Generator (No env vars needed) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0F4C81]" />
              مفتاح ربط الجهاز <code className="font-mono text-[#0F4C81]">device_001</code> (<code className="font-mono text-xs">X-Device-Key</code>)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              ولّد مفتاح جهاز آمن هنا وضعه في <code className="font-mono text-slate-700">DEVICE_KEY</code> داخل كود المحاكي أو <code className="font-mono text-slate-700">SERVER_DEVICE_KEY</code> في ESP32. تُحفظ بصمة SHA-256 فقط في Firestore (<code className="font-mono">device_keys/device_001</code>).
            </p>
          </div>
          <button
            type="button"
            disabled={generatingKey}
            onClick={handleGenerateKey}
            className="px-4 py-2 text-xs font-medium border border-[#0F4C81]/30 text-[#0F4C81] hover:bg-[#0F4C81]/5 disabled:opacity-50 rounded-lg transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            {generatingKey ? 'جارٍ التوليد...' : keyMeta.configured || deviceKey ? 'توليد مفتاح جديد' : 'توليد مفتاح ربط الجهاز'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs font-mono text-slate-700" dir="ltr">
          <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2 break-all">
            POST {apiEndpoint}
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2 flex items-center justify-between gap-2">
            <span>Header: X-Device-Key</span>
            <span className={keyMeta.configured ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
              {keyMeta.configured ? `مفعّل (${keyMeta.keyHint ?? '...'})` : 'غير مولّد بعد'}
            </span>
          </div>
        </div>

        {deviceKey && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
              <code dir="ltr" className="text-xs font-mono text-emerald-950 break-all">
                {deviceKey}
              </code>
              <button
                type="button"
                onClick={handleCopyKey}
                className="flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline cursor-pointer shrink-0"
              >
                {keyCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {keyCopied ? 'تم النسخ' : 'نسخ المفتاح'}
              </button>
            </div>
            <p className="text-[11px] text-amber-800">
              احفظ هذا المفتاح الآن — لن يُعرض نصه الخام مرة أخرى بعد مغادرة الصفحة، وتُحفظ بصمته المشفّرة (SHA-256) فقط لأغراض التحقق.
            </p>
          </div>
        )}
      </section>

      {/* Electrical Safety Warning */}
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-xs text-amber-900 leading-relaxed">
        <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
        <div>
          <strong>تنبيه أمان كهربائي مهم:</strong> عند تثبيت أقطاب AD8232 على جسم الإنسان يجب تشغيل ESP32 عبر <strong>بطارية معزولة (LiPo 3.7V + TP4056)</strong> وعدم توصيله أبداً بشاحن حائط أو منفذ USB متصل بالكهرباء، وتغذية جميع الحساسات بجهد <strong>3.3V فقط</strong>.
        </div>
      </section>

      {/* Visual SVG Wiring Schematic */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">مخطط الربط المبسط (ESP32 ↔ المستشعرات ↔ Firebase)</h3>
        <div className="overflow-x-auto">
          <svg
            viewBox="0 0 860 280"
            className="w-full min-w-[640px] h-auto"
            role="img"
            aria-label="مخطط توصيل المستشعرات مع ESP32"
          >
            <rect x="0" y="0" width="860" height="280" rx="12" fill="#F8FAFC" />

            {/* Left Sensors Column */}
            <rect x="28" y="24" width="210" height="68" rx="8" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.5" />
            <text x="133" y="49" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">AD8232 (ECG)</text>
            <text x="133" y="70" textAnchor="middle" fontSize="11" fill="#475569">OUT · LO+ · LO- · 3.3V · GND</text>

            <rect x="28" y="108" width="210" height="68" rx="8" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.5" />
            <text x="133" y="133" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">MAX30102 (HR &amp; SpO2)</text>
            <text x="133" y="154" textAnchor="middle" fontSize="11" fill="#475569">I2C 0x57 · SDA · SCL · 3.3V</text>

            <rect x="28" y="192" width="210" height="68" rx="8" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.5" />
            <text x="133" y="217" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">MPU6050 (الحركة)</text>
            <text x="133" y="238" textAnchor="middle" fontSize="11" fill="#475569">I2C 0x68 · SDA · SCL · 3.3V</text>

            {/* Wiring Lines */}
            <path d="M238 58 L335 90" stroke="#0D9488" strokeWidth="2.2" fill="none" />
            <text x="284" y="64" textAnchor="middle" fontSize="10" fill="#0D9488" fontFamily="monospace">34 / 32 / 33</text>

            <path d="M238 142 L335 142" stroke="#0F4C81" strokeWidth="2.2" fill="none" />
            <text x="286" y="134" textAnchor="middle" fontSize="10" fill="#0F4C81" fontFamily="monospace">SDA 21 / SCL 22</text>

            <path d="M238 226 L335 190" stroke="#475569" strokeWidth="2.2" fill="none" />
            <text x="286" y="218" textAnchor="middle" fontSize="10" fill="#475569" fontFamily="monospace">I2C مشترك</text>

            {/* Center ESP32 Brain */}
            <rect x="335" y="54" width="190" height="172" rx="12" fill="#0F4C81" />
            <text x="430" y="102" textAnchor="middle" fontSize="16" fontWeight="700" fill="#FFFFFF">ESP32 DevKit</text>
            <text x="430" y="126" textAnchor="middle" fontSize="12" fill="#DBEAFE">device_001</text>
            <text x="430" y="156" textAnchor="middle" fontSize="11" fill="#E2E8F0">قراءة + فحص + NTP</text>
            <text x="430" y="176" textAnchor="middle" fontSize="11" fill="#E2E8F0">تغليف JSON + Wi-Fi</text>
            <text x="430" y="206" textAnchor="middle" fontSize="10" fill="#93C5FD" fontFamily="monospace">LiPo 3.7V / 3.3V</text>

            {/* Output Line */}
            <path d="M525 140 L622 140" stroke="#0D9488" strokeWidth="2.5" strokeDasharray="6 4" fill="none" />
            <text x="573" y="128" textAnchor="middle" fontSize="10" fontWeight="600" fill="#0D9488" fontFamily="monospace">HTTPS JSON</text>

            {/* Right Cloud Box */}
            <rect x="622" y="64" width="210" height="152" rx="10" fill="#FFFFFF" stroke="#0D9488" strokeWidth="1.8" />
            <text x="727" y="106" textAnchor="middle" fontSize="13" fontWeight="700" fill="#0F172A">API + Cloud Firestore</text>
            <text x="727" y="130" textAnchor="middle" fontSize="10.5" fill="#475569" fontFamily="monospace">POST /api/esp32/ingest</text>
            <text x="727" y="150" textAnchor="middle" fontSize="10.5" fill="#475569" fontFamily="monospace">/readings/{'{id}'}</text>
            <text x="727" y="170" textAnchor="middle" fontSize="10.5" fill="#475569" fontFamily="monospace">/device_keys/device_001</text>
            <text x="727" y="196" textAnchor="middle" fontSize="10" fill="#0D9488">RTDB اختياري كبديل</text>
          </svg>
        </div>
      </section>

      {/* Pinout Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">جدول التوصيل الدقيق (Pinout)</h3>
          <p className="text-xs text-slate-500 mt-0.5">وزّع أقطاب ECG الثلاثة: RA (أحمر) أسفل الترقوة اليمنى · LA (أصفر) أسفل الترقوة اليسرى · RL (أخضر) أسفل القفص الصدري الأيمن.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-right font-medium px-4 py-3">المستشعر</th>
                <th className="text-right font-medium px-4 py-3">منفذ المستشعر</th>
                <th className="text-right font-medium px-4 py-3">منفذ ESP32</th>
                <th className="text-right font-medium px-4 py-3">ملاحظات فنية</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {PINOUT_ROWS.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{row.sensor}</td>
                  <td className="px-4 py-2.5 font-mono text-slate-700" dir="ltr">{row.sensorPin}</td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-[#0F4C81]" dir="ltr">{row.espPin}</td>
                  <td className="px-4 py-2.5 text-slate-600">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* JSON Format + Live Test Sender */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">صيغة JSON النهائية المطلوبة</h3>
            <button
              type="button"
              onClick={handleCopyJson}
              className="flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'تم النسخ' : 'نسخ'}
            </button>
          </div>
          <pre dir="ltr" className="bg-slate-950 text-slate-100 text-xs font-mono rounded-lg p-4 overflow-x-auto leading-relaxed">
            {SAMPLE_JSON}
          </pre>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">اختبار استقبال JSON عبر الخادم (/api/esp32/ingest)</h3>
          <p className="text-xs text-slate-500">
            عدّل القيم أدناه واضغط إرسال لاختبار فحص البيانات وتحديث اللوحة. تُوسَم هذه الحزمة تلقائياً بأنها «فحص تقني».
          </p>
          <textarea
            dir="ltr"
            value={customJson}
            onChange={(e) => setCustomJson(e.target.value)}
            rows={10}
            className="w-full font-mono text-xs border border-slate-300 rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
          />
          {sendResult && (
            <div
              className={`rounded-lg px-3 py-2 text-xs border ${
                sendResult.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {sendResult.text}
            </div>
          )}
          <button
            type="button"
            disabled={sending}
            onClick={handleSendTestPacket}
            className="flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F4C81] hover:bg-[#0B3A63] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            {sending ? 'جارٍ الإرسال...' : 'إرسال حزمة اختبارية للخادم'}
          </button>
        </div>
      </section>
    </div>
  );
}
