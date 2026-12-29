import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { computeStatisticalSummary, type RawVitalReading } from './server/analysisEngine.ts';

const PORT = Number(process.env.PORT || 3000);
const DEVICE_ID = 'device_001';
const PATIENT_ID = 'patient_001';
const ADMIN_EMAIL = 'yaser62as@gmail.com';
const MAX_HISTORY_BUFFER = 300;
const MAX_ALERTS_BUFFER = 150;

let FIREBASE_PROJECT_ID = 'gen-lang-client-0044792264';
let FIREBASE_DATABASE_ID = '';
try {
  const fbCfgRaw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
  const fbCfg = JSON.parse(fbCfgRaw) as { projectId?: string; firestoreDatabaseId?: string };
  if (typeof fbCfg.projectId === 'string' && fbCfg.projectId.trim()) {
    FIREBASE_PROJECT_ID = fbCfg.projectId.trim();
  }
  if (typeof fbCfg.firestoreDatabaseId === 'string' && fbCfg.firestoreDatabaseId.trim()) {
    FIREBASE_DATABASE_ID = fbCfg.firestoreDatabaseId.trim();
  }
} catch {
  // Keep defaults if config file is unavailable
}

// Cache Google public JWKs for Firebase ID token verification (no IAM needed)
let cachedJwks: Record<string, crypto.JsonWebKey> = {};
let jwksFetchedAt = 0;
const JWKS_TTL_MS = 60 * 60 * 1000;

async function getFirebaseJwks(forceRefresh = false): Promise<Record<string, crypto.JsonWebKey>> {
  const now = Date.now();
  if (!forceRefresh && Object.keys(cachedJwks).length > 0 && now - jwksFetchedAt < JWKS_TTL_MS) {
    return cachedJwks;
  }
  const resp = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  if (!resp.ok) throw new Error('Failed to fetch Firebase public keys');
  const data = (await resp.json()) as { keys?: Array<crypto.JsonWebKey & { kid?: string }> };
  const map: Record<string, crypto.JsonWebKey> = {};
  for (const key of data.keys || []) {
    if (key.kid) map[key.kid] = key;
  }
  cachedJwks = map;
  jwksFetchedAt = now;
  return map;
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function verifyFirebaseAdminToken(token: string): Promise<{ uid: string; email: string } | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8')) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) return null;

    let jwks = await getFirebaseJwks(false);
    let jwk = jwks[header.kid];
    if (!jwk) {
      jwks = await getFirebaseJwks(true);
      jwk = jwks[header.kid];
    }
    if (!jwk) return null;

    const pubKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const signature = decodeBase64Url(parts[2]);
    if (!verifier.verify(pubKey, signature)) return null;

    const payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      exp?: number;
      iat?: number;
      sub?: string;
      email?: string;
      email_verified?: boolean;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (!payload.sub || payload.email_verified !== true || payload.email !== ADMIN_EMAIL) return null;

    return { uid: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

// In-memory store for optional ESP32 direct-to-server relay mode (never alters raw values)
const readingsHistory: RawVitalReading[] = [];
const serverAlerts: Array<{
  id: string;
  category: 'medical' | 'technical';
  severity: 'NORMAL' | 'WARNING' | 'HIGH RISK' | 'CRITICAL';
  title: string;
  detail: string;
  metric: string;
  value: string;
  timestamp: number;
  acknowledged: boolean;
}> = [];

// Local non-Firebase single-admin credential state (scrypt-hashed, never plaintext)
let claimedAdminHash: { salt: string; hash: string } | null = null;
// Server-side SHA-256 hash of the in-app generated ESP32 device key (zero env vars required)
let esp32DeviceKeyHash: string | null = null;
let esp32DeviceKeyHint: string | null = null;
let esp32DeviceKeyUpdatedAt: number | null = null;
const activeSessions = new Map<string, { createdAt: number; role: 'admin' }>();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password: string, stored: { salt: string; hash: string }): boolean {
  const derived = crypto.scryptSync(password, stored.salt, 64);
  const expected = Buffer.from(stored.hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function issueSession(): string {
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, { createdAt: Date.now(), role: 'admin' });
  return token;
}

function isValidSession(req: Request): boolean {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const session = activeSessions.get(token);
  if (!session) return false;
  if (Date.now() - session.createdAt > SESSION_TTL_MS) {
    activeSessions.delete(token);
    return false;
  }
  return true;
}

async function isAuthorizedAdmin(req: Request): Promise<boolean> {
  if (isValidSession(req)) return true;
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const fbUser = await verifyFirebaseAdminToken(token);
  return fbUser !== null;
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  void isAuthorizedAdmin(req).then((ok) => {
    if (!ok) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول بحساب المسؤول (Google أو المحلي) للوصول إلى هذه العملية.' });
      return;
    }
    next();
  });
}

function validateNullableNumber(val: unknown, min: number, max: number): number | null | 'invalid' {
  if (val === null || val === undefined) return null;
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'invalid';
  if (val < min || val > max) return 'invalid';
  return val;
}

function validateEsp32Payload(body: unknown): { ok: true; reading: RawVitalReading } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'صيغة JSON غير صالحة.' };
  }
  const obj = body as Record<string, unknown>;
  if (obj.device_id !== DEVICE_ID) {
    return { ok: false, error: `معرف الجهاز غير مطابق. المتوقع: ${DEVICE_ID}` };
  }
  if (obj.patient_id !== undefined && obj.patient_id !== null && obj.patient_id !== PATIENT_ID) {
    return { ok: false, error: `معرف المريض غير مطابق. المتوقع: ${PATIENT_ID}` };
  }

  let ts = Date.now();
  if (typeof obj.timestamp === 'number' && Number.isFinite(obj.timestamp) && obj.timestamp > 0) {
    ts = obj.timestamp < 10_000_000_000 ? obj.timestamp * 1000 : obj.timestamp;
  }

  const heart_rate = validateNullableNumber(obj.heart_rate, 20, 260);
  if (heart_rate === 'invalid') return { ok: false, error: 'قيمة معدل النبض خارج النطاق المقبول (20–260).' };

  const spo2 = validateNullableNumber(obj.spo2, 40, 100);
  if (spo2 === 'invalid') return { ok: false, error: 'قيمة الأكسجين خارج النطاق المقبول (40–100).' };

  const systolic = validateNullableNumber(obj.systolic, 40, 300);
  if (systolic === 'invalid') return { ok: false, error: 'قيمة الضغط الانقباضي خارج النطاق المقبول (40–300).' };

  const diastolic = validateNullableNumber(obj.diastolic, 20, 200);
  if (diastolic === 'invalid') return { ok: false, error: 'قيمة الضغط الانبساطي خارج النطاق المقبول (20–200).' };

  const battery = validateNullableNumber(obj.battery, 0, 100);
  if (battery === 'invalid') return { ok: false, error: 'قيمة البطارية خارج النطاق المقبول (0–100).' };

  let ecg: number[] = [];
  if (obj.ecg !== undefined && obj.ecg !== null) {
    if (!Array.isArray(obj.ecg) || obj.ecg.length > 500) {
      return { ok: false, error: 'مصفوفة ECG يجب أن تكون قائمة لا تتجاوز 500 عينة.' };
    }
    ecg = obj.ecg.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= -10000 && v <= 10000);
  }

  let motion: { x: number; y: number; z: number } | null = null;
  if (obj.motion !== undefined && obj.motion !== null) {
    if (typeof obj.motion !== 'object' || Array.isArray(obj.motion)) {
      return { ok: false, error: 'بيانات الحركة motion غير صالحة.' };
    }
    const m = obj.motion as Record<string, unknown>;
    if (
      typeof m.x === 'number' && Number.isFinite(m.x) &&
      typeof m.y === 'number' && Number.isFinite(m.y) &&
      typeof m.z === 'number' && Number.isFinite(m.z)
    ) {
      motion = { x: m.x, y: m.y, z: m.z };
    } else {
      return { ok: false, error: 'إحداثيات الحركة x, y, z يجب أن تكون أرقاماً صالحة.' };
    }
  }

  const sensors_status: Record<string, string> = {};
  if (obj.sensors_status && typeof obj.sensors_status === 'object' && !Array.isArray(obj.sensors_status)) {
    for (const [k, v] of Object.entries(obj.sensors_status as Record<string, unknown>)) {
      if (typeof v === 'string' && k.length <= 40 && v.length <= 40) {
        sensors_status[k] = v;
      }
    }
  }

  const normalizedSource: RawVitalReading['data_source'] =
    obj.data_source === 'test_simulation'
      ? 'test_simulation'
      : obj.data_source === 'firebase'
      ? 'firebase'
      : 'real_sensor';

  return {
    ok: true,
    reading: {
      id: `srv_${ts}_${crypto.randomBytes(3).toString('hex')}`,
      device_id: DEVICE_ID,
      patient_id: PATIENT_ID,
      timestamp: ts,
      heart_rate,
      spo2,
      systolic,
      diastolic,
      ecg,
      motion,
      battery,
      sensors_status,
      data_source: normalizedSource,
    },
  };
}

function appendServerAlert(alert: Omit<(typeof serverAlerts)[number], 'id' | 'acknowledged'>): void {
  serverAlerts.unshift({
    ...alert,
    id: `alt_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    acknowledged: false,
  });
  if (serverAlerts.length > MAX_ALERTS_BUFFER) {
    serverAlerts.length = MAX_ALERTS_BUFFER;
  }
}

function evaluateIncomingAlerts(r: RawVitalReading): void {
  if (typeof r.spo2 === 'number' && r.spo2 < 94) {
    appendServerAlert({
      category: 'medical',
      severity: r.spo2 < 90 ? 'CRITICAL' : 'HIGH RISK',
      title: r.spo2 < 90 ? 'انخفاض حرج في تشبع الأكسجين' : 'انخفاض مقلق في تشبع الأكسجين',
      detail: `سجّل المستشعر قيمة SpO2 تبلغ ${r.spo2}% بتاريخ ${new Date(r.timestamp).toLocaleTimeString('ar-SA')}.`,
      metric: 'SpO2',
      value: `${r.spo2}%`,
      timestamp: r.timestamp,
    });
  }
  if (typeof r.heart_rate === 'number' && (r.heart_rate > 115 || r.heart_rate < 50)) {
    appendServerAlert({
      category: 'medical',
      severity: r.heart_rate > 130 || r.heart_rate < 45 ? 'CRITICAL' : 'HIGH RISK',
      title: r.heart_rate > 115 ? 'تسارع غير طبيعي في ضربات القلب' : 'تباطؤ غير طبيعي في ضربات القلب',
      detail: `سجّل MAX30102 معدل نبض ${r.heart_rate} BPM.`,
      metric: 'Heart Rate',
      value: `${r.heart_rate} BPM`,
      timestamp: r.timestamp,
    });
  }
  if (typeof r.systolic === 'number' && typeof r.diastolic === 'number' && (r.systolic >= 160 || r.diastolic >= 100 || r.systolic < 90)) {
    appendServerAlert({
      category: 'medical',
      severity: r.systolic >= 180 || r.diastolic >= 120 || r.systolic < 80 ? 'CRITICAL' : 'HIGH RISK',
      title: r.systolic < 90 ? 'انخفاض ضغط الدم' : 'ارتفاع مقلق في ضغط الدم',
      detail: `القراءة الواردة: ${r.systolic}/${r.diastolic} mmHg.`,
      metric: 'Blood Pressure',
      value: `${r.systolic}/${r.diastolic}`,
      timestamp: r.timestamp,
    });
  }
  if (r.heart_rate === null || r.spo2 === null || r.ecg.length === 0) {
    appendServerAlert({
      category: 'technical',
      severity: 'WARNING',
      title: 'حزمة بيانات غير مكتملة من الجهاز',
      detail: 'تم استقبال حزمة تفتقر إلى بعض قراءات المستشعرات (النبض أو الأكسجين أو ECG).',
      metric: 'Data Quality',
      value: 'ناقص',
      timestamp: r.timestamp,
    });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Basic security headers (do not set X-Frame-Options because AI Studio preview uses iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ==================== Auth Routes (In-App Local Admin Setup) ====================
  app.get('/api/auth/status', (req, res) => {
    const configured = claimedAdminHash !== null;
    res.json({
      configured,
      mode: claimedAdminHash ? 'claimed' : 'needs_setup',
      authenticated: isValidSession(req),
      aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0),
      firebaseProjectId: FIREBASE_PROJECT_ID,
      firestoreDatabaseId: FIREBASE_DATABASE_ID,
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    if (claimedAdminHash !== null) {
      res.status(409).json({ error: 'تم إنشاء حساب المسؤول الأولي مسبقاً. يرجى تسجيل الدخول.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.' });
      return;
    }
    claimedAdminHash = hashPassword(password);
    const token = issueSession();
    res.status(201).json({ token, role: 'admin' });
  });

  app.post('/api/auth/login', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!password) {
      res.status(400).json({ error: 'يرجى إدخال كلمة المرور.' });
      return;
    }
    if (!claimedAdminHash) {
      res.status(409).json({ error: 'لم يتم إعداد كلمة مرور المسؤول بعد. أنشئ كلمة المرور الأولية أولاً.' });
      return;
    }
    if (!verifyPassword(password, claimedAdminHash)) {
      res.status(401).json({ error: 'كلمة المرور غير صحيحة.' });
      return;
    }
    res.json({ token: issueSession(), role: 'admin' });
  });

  app.post('/api/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      activeSessions.delete(authHeader.slice(7).trim());
    }
    res.json({ ok: true });
  });

  // ==================== In-App ESP32 Device Key Management ====================
  app.get('/api/device-key/status', requireAdminAuth, (_req, res) => {
    res.json({
      configured: esp32DeviceKeyHash !== null,
      device_id: DEVICE_ID,
      keyHint: esp32DeviceKeyHint,
      updatedAt: esp32DeviceKeyUpdatedAt,
    });
  });

  app.post('/api/device-key/generate', requireAdminAuth, (_req, res) => {
    const rawKey = `dev_${crypto.randomBytes(24).toString('hex')}`;
    const keyHash = sha256Hex(rawKey);
    const keyHint = `...${rawKey.slice(-6)}`;
    const updatedAt = Date.now();
    esp32DeviceKeyHash = keyHash;
    esp32DeviceKeyHint = keyHint;
    esp32DeviceKeyUpdatedAt = updatedAt;
    res.status(201).json({
      deviceKey: rawKey,
      device_id: DEVICE_ID,
      keyHash,
      keyHint,
      updatedAt,
    });
  });

  app.post('/api/device-key/sync', requireAdminAuth, (req, res) => {
    const keyHash = typeof req.body?.keyHash === 'string' ? req.body.keyHash.trim().toLowerCase() : '';
    const keyHint = typeof req.body?.keyHint === 'string' ? req.body.keyHint.trim().slice(0, 16) : '';
    const updatedAt = typeof req.body?.updatedAt === 'number' && Number.isFinite(req.body.updatedAt) ? req.body.updatedAt : Date.now();
    if (!/^[a-f0-9]{64}$/.test(keyHash)) {
      res.status(400).json({ error: 'بصمة مفتاح الجهاز (SHA-256) غير صالحة.' });
      return;
    }
    if (esp32DeviceKeyHash === null) {
      esp32DeviceKeyHash = keyHash;
      esp32DeviceKeyHint = keyHint || '...synced';
      esp32DeviceKeyUpdatedAt = updatedAt;
    }
    res.json({
      configured: true,
      device_id: DEVICE_ID,
      keyHint: esp32DeviceKeyHint,
      updatedAt: esp32DeviceKeyUpdatedAt,
    });
  });

  // ==================== ESP32 HTTPS Relay Ingest ====================
  app.post('/api/esp32/ingest', (req, res) => {
    void (async () => {
      const providedKey = typeof req.headers['x-device-key'] === 'string' ? req.headers['x-device-key'].trim() : '';
      if (providedKey) {
        if (!esp32DeviceKeyHash || !safeEqualString(sha256Hex(providedKey), esp32DeviceKeyHash)) {
          res.status(401).json({ error: 'مفتاح الجهاز X-Device-Key غير صالح أو لم يُفعّل بعد من لوحة الإدارة.' });
          return;
        }
      } else {
        const adminOk = await isAuthorizedAdmin(req);
        if (!adminOk) {
          res.status(401).json({ error: 'يتطلب الإرسال مفتاح ربط مولّد من صفحة دليل ESP32 (X-Device-Key) أو جلسة مسؤول نشطة.' });
          return;
        }
      }

      const parsed = validateEsp32Payload(req.body);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }

      readingsHistory.push(parsed.reading);
      if (readingsHistory.length > MAX_HISTORY_BUFFER) {
        readingsHistory.splice(0, readingsHistory.length - MAX_HISTORY_BUFFER);
      }
      evaluateIncomingAlerts(parsed.reading);

      res.status(201).json({
        ok: true,
        patient_id: PATIENT_ID,
        device_id: DEVICE_ID,
        data_source: parsed.reading.data_source,
        received_at: Date.now(),
        id: parsed.reading.id,
      });
    })();
  });

  app.get('/api/readings/live', requireAdminAuth, (_req, res) => {
    const latest = readingsHistory[readingsHistory.length - 1] ?? null;
    res.json({
      patient_id: PATIENT_ID,
      device_id: DEVICE_ID,
      latest,
      history: readingsHistory.slice(-120),
      alerts: serverAlerts.slice(0, 60),
      serverTime: Date.now(),
    });
  });

  // ==================== Static Download Helpers (Fixed Safe Paths) ====================
  const projectRoot = process.cwd();
  app.get('/api/files/esp32-sketch', requireAdminAuth, (_req, res) => {
    const target = path.resolve(projectRoot, 'esp32', 'esp32_medical_monitor.ino');
    if (!target.startsWith(projectRoot + path.sep) || !fs.existsSync(target)) {
      res.status(404).json({ error: 'الملف غير متوفر.' });
      return;
    }
    res.type('text/plain; charset=utf-8').send(fs.readFileSync(target, 'utf8'));
  });

  app.get('/api/files/simulator-sketch', requireAdminAuth, (_req, res) => {
    const target = path.resolve(projectRoot, 'esp32', 'simulator.ino');
    if (!target.startsWith(projectRoot + path.sep) || !fs.existsSync(target)) {
      res.status(404).json({ error: 'الملف غير متوفر.' });
      return;
    }
    res.type('text/plain; charset=utf-8').send(fs.readFileSync(target, 'utf8'));
  });

  app.get('/api/files/database-rules', requireAdminAuth, (_req, res) => {
    const target = path.resolve(projectRoot, 'database.rules.json');
    if (!target.startsWith(projectRoot + path.sep) || !fs.existsSync(target)) {
      res.status(404).json({ error: 'الملف غير متوفر.' });
      return;
    }
    res.type('application/json; charset=utf-8').send(fs.readFileSync(target, 'utf8'));
  });

  // ==================== AI MEDICAL ANALYSIS ENGINE (Server-Side Only) ====================
  app.post('/api/ai/analyze', requireAdminAuth, async (req, res) => {
    const rawList = Array.isArray(req.body?.readings) ? req.body.readings : readingsHistory;
    if (!Array.isArray(rawList) || rawList.length === 0) {
      res.status(400).json({ error: 'لا توجد قراءات متاحة للتحليل بعد.' });
      return;
    }

    // Re-validate and cap incoming window without altering original numerical readings
    const cleanReadings: RawVitalReading[] = [];
    for (const item of rawList.slice(-120)) {
      const check = validateEsp32Payload(item);
      if (check.ok) cleanReadings.push(check.reading);
    }
    if (cleanReadings.length === 0) {
      res.status(400).json({ error: 'لم تتضمن الطلبية قراءات صالحة للتحليل.' });
      return;
    }

    const stats = computeStatisticalSummary(cleanReadings);
    const timeframeLabel = typeof req.body?.timeframeLabel === 'string' ? req.body.timeframeLabel.slice(0, 60) : 'الفترة المحددة';
    const isTestSimulation = Boolean(req.body?.isTestSimulation);

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey.trim().length === 0) {
      res.status(503).json({
        error: 'خدمة التحليل الذكي عبر الخادم غير مفعّلة لعدم ضبط مفتاح GEMINI_API_KEY في إعدادات الخادم.',
        stats,
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const systemInstruction = [
        'أنت محرك التحليل الطبي المساعد (AI MEDICAL ANALYSIS ENGINE) داخل نظام مراقبة حيوية لمريض واحد.',
        'التزم بالضوابط الطبية والأخلاقية التالية بصرامة:',
        '1. اكتب باللغة العربية الفصحى الطبية الواضحة والهادئة والمفهومة.',
        '2. لا تشخّص الجلطة القلبية أو السكتة الدماغية أبداً، ولا تدّعِ القدرة على التنبؤ المؤكد بهما.',
        '3. لا تخترع أي نسب دقة أو احتمالات رقمية أو بيانات مستشعرات غير موجودة في الملخص المرسل.',
        '4. لا تغيّر القراءات الأصلية المرفقة إطلاقاً.',
        '5. وضّح حدود البيانات المتاحة (مثل غياب جهاز ضغط الدم أو محدودية تخطيط ECG ذي القناة الواحدة).',
        '6. اربط المؤشرات ببعضها فقط عندما تكون القراءات متوفرة فعلياً، واستخدم مستويات التنبيه المعتمدة في النظام: NORMAL / WARNING / HIGH RISK / CRITICAL.',
        '7. أعد المخرجات حصراً وفق مخطط JSON المحدد.',
      ].join('\n');

      const promptPayload = JSON.stringify({
        timeframeLabel,
        isTestSimulation,
        statistics: stats,
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: `حلل الملخص الإحصائي التالي للقراءات القادمة من مستشعرات ESP32 وقدم تقريراً تحليلياً منظماً بالعربية:\n${promptPayload}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary_ar: { type: 'string', description: 'ملخص تحليلي واضح للحالة الحالية ومقارنتها بالفترة السابقة.' },
              abnormal_findings_ar: {
                type: 'array',
                items: { type: 'string' },
                description: 'التغيرات غير الطبيعية أو الاتجاهات المتدهورة المكتشفة من القراءات المتاحة فقط.',
              },
              sensor_correlation_ar: { type: 'string', description: 'الربط بين المؤشرات المتوفرة فقط دون اختلاق بيانات ناقصة.' },
              ecg_and_rhythm_note_ar: { type: 'string', description: 'ملاحظة فنية/سريرية حذرة حول تخطيط القلب وتغير معدل النبض.' },
              oxygen_and_bp_note_ar: { type: 'string', description: 'ملاحظة حول تشبع الأكسجين وضغط الدم مع ذكر غياب الضغط إن لم يتوفر.' },
              neurovascular_note_ar: { type: 'string', description: 'تقييم غير تشخيصي لما إذا كانت هناك مؤشرات تستدعي التقييم الطبي المختص.' },
              recommended_actions_ar: {
                type: 'array',
                items: { type: 'string' },
                description: 'خطوات متابعة عملية وآمنة دون إصدار تشخيص أو وصفات دوائية.',
              },
              data_limitations_ar: {
                type: 'array',
                items: { type: 'string' },
                description: 'حدود البيانات المتاحة والمستشعرات الغائبة.',
              },
            },
            required: [
              'summary_ar',
              'abnormal_findings_ar',
              'sensor_correlation_ar',
              'ecg_and_rhythm_note_ar',
              'oxygen_and_bp_note_ar',
              'neurovascular_note_ar',
              'recommended_actions_ar',
              'data_limitations_ar',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('لم يُعد النموذج استجابة نصية صالحة.');
      }

      const narrative = JSON.parse(rawText);
      res.json({
        id: `ai_${Date.now()}`,
        timestamp: Date.now(),
        timeframeLabel,
        isTestSimulation,
        modelUsed: 'gemini-helium',
        stats,
        narrative,
        disclaimer: 'هذا التحليل أداة مساعدة لمراجعة المؤشرات ولا يُعد تشخيصاً طبياً أو بديلاً عن تقييم الطبيب المختص.',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر إتمام التحليل عبر خدمة الذكاء الاصطناعي.';
      console.error('AI analysis error:', message);
      res.status(502).json({
        error: `تعذر الحصول على تقرير التحليل الذكي حالياً: ${message}`,
        stats,
      });
    }
  });

  // ==================== Vite Dev Middleware / Production Static ====================
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(projectRoot, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SMART MEDICAL MONITORING SYSTEM listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
