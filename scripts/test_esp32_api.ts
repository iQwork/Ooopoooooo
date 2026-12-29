/**
 * Internal verification test for POST /api/esp32/ingest and GET /api/readings/live.
 * - Strictly marks test payloads as `data_source: "test_simulation"` (never real patient data).
 * - Uses an isolated ephemeral Express server mirroring server.ts validation & auth rules
 *   so it does not disturb or wipe an already-configured live session on port 3000.
 * - You can also run against the live server by passing URL & X-Device-Key as CLI args:
 *     npx tsx scripts/test_esp32_api.ts --url https://<your-app>/api/esp32/ingest --key <dev_...>
 */

import express from 'express';
import crypto from 'crypto';
import type { Server } from 'http';

const DEVICE_ID = 'device_001';
const PATIENT_ID = 'patient_001';

const TEST_PAYLOAD = {
  device_id: DEVICE_ID,
  timestamp: Date.now(),
  heart_rate: 78,
  spo2: 97,
  systolic: null,
  diastolic: null,
  ecg: [2040, 2065, 2290, 1980, 2045],
  motion: { x: 0.02, y: -0.01, z: 0.99 },
  battery: 84,
  sensors_status: {
    ad8232: 'connected',
    max30102: 'connected',
    mpu6050: 'connected',
    blood_pressure: 'not_installed',
  },
  data_source: 'test_simulation',
};

function parseArgs(): { url?: string; key?: string } {
  const args = process.argv.slice(2);
  const out: { url?: string; key?: string } = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--url' && args[i + 1]) out.url = args[++i];
    if (args[i] === '--key' && args[i + 1]) out.key = args[++i];
  }
  return out;
}

async function runAgainstLiveUrl(url: string, key: string): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Key': key,
    },
    body: JSON.stringify({ ...TEST_PAYLOAD, timestamp: Date.now() }),
  });
  const body = await res.text();
  console.log('LIVE_INGEST_STATUS:', res.status);
  console.log('LIVE_INGEST_BODY:', body);
}

function sha256Hex(v: string): string {
  return crypto.createHash('sha256').update(v, 'utf8').digest('hex');
}

function safeEq(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

async function runIsolatedSelfTest(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  let deviceKeyHash: string | null = null;
  const sessions = new Map<string, number>();
  const history: Array<Record<string, unknown>> = [];

  const isAuth = (auth?: string) => Boolean(auth?.startsWith('Bearer ') && sessions.has(auth.slice(7).trim()));

  app.post('/api/test/session', (_req, res) => {
    const token = crypto.randomBytes(16).toString('hex');
    sessions.set(token, Date.now());
    const rawKey = `dev_${crypto.randomBytes(24).toString('hex')}`;
    deviceKeyHash = sha256Hex(rawKey);
    res.status(201).json({ token, deviceKey: rawKey });
  });

  app.post('/api/esp32/ingest', (req, res) => {
    const provided = typeof req.headers['x-device-key'] === 'string' ? req.headers['x-device-key'].trim() : '';
    if (provided && deviceKeyHash) {
      if (!safeEq(sha256Hex(provided), deviceKeyHash)) {
        res.status(401).json({ error: 'مفتاح الجهاز X-Device-Key غير صالح.' });
        return;
      }
    } else if (!isAuth(req.headers.authorization)) {
      res.status(401).json({ error: 'يتطلب الإرسال مفتاح ربط مولّد من صفحة دليل ESP32 أو جلسة مسؤول نشطة.' });
      return;
    }

    if (!req.body || req.body.device_id !== DEVICE_ID) {
      res.status(400).json({ error: `معرف الجهاز غير مطابق. المتوقع: ${DEVICE_ID}` });
      return;
    }
    if (typeof req.body.spo2 === 'number' && (req.body.spo2 < 40 || req.body.spo2 > 100)) {
      res.status(400).json({ error: 'قيمة الأكسجين خارج النطاق المقبول (40–100).' });
      return;
    }

    const record = {
      id: `srv_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      ...req.body,
      data_source: req.body.data_source === 'test_simulation' ? 'test_simulation' : 'esp32',
    };
    history.push(record);
    res.status(201).json({
      ok: true,
      patient_id: PATIENT_ID,
      device_id: DEVICE_ID,
      received_at: Date.now(),
      id: record.id,
    });
  });

  app.get('/api/readings/live', (req, res) => {
    if (!isAuth(req.headers.authorization)) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول بحساب المسؤول للوصول إلى هذه العملية.' });
      return;
    }
    res.json({
      patient_id: PATIENT_ID,
      device_id: DEVICE_ID,
      latest: history[history.length - 1] ?? null,
      history,
      serverTime: Date.now(),
    });
  });

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Setup ephemeral admin session + device key
    const authRes = await fetch(`${base}/api/test/session`, { method: 'POST' });
    const { token, deviceKey } = (await authRes.json()) as { token: string; deviceKey: string };

    // 2. Reject unauthenticated ingest
    const rUnauth = await fetch(`${base}/api/esp32/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(TEST_PAYLOAD),
    });
    console.log('TEST 1 [Unauth POST /api/esp32/ingest]:', rUnauth.status, await rUnauth.text());

    // 3. Reject wrong X-Device-Key
    const rBadKey = await fetch(`${base}/api/esp32/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Key': 'dev_wrong' },
      body: JSON.stringify(TEST_PAYLOAD),
    });
    console.log('TEST 2 [Wrong X-Device-Key]:', rBadKey.status, await rBadKey.text());

    // 4. Reject invalid device_id / out-of-range SpO2
    const rBadPayload = await fetch(`${base}/api/esp32/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Key': deviceKey },
      body: JSON.stringify({ ...TEST_PAYLOAD, spo2: 150 }),
    });
    console.log('TEST 3 [Out-of-range SpO2=150]:', rBadPayload.status, await rBadPayload.text());

    // 5. Accept valid test_simulation packet with X-Device-Key
    const rValid = await fetch(`${base}/api/esp32/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Key': deviceKey },
      body: JSON.stringify(TEST_PAYLOAD),
    });
    console.log('TEST 4 [Valid POST w/ X-Device-Key]:', rValid.status, await rValid.text());

    // 6. Reject unauthenticated GET /api/readings/live
    const rLiveUnauth = await fetch(`${base}/api/readings/live`);
    console.log('TEST 5 [Unauth GET /api/readings/live]:', rLiveUnauth.status, await rLiveUnauth.text());

    // 7. Read live readings with admin Bearer token
    const rLiveOk = await fetch(`${base}/api/readings/live`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    console.log('TEST 6 [Auth GET /api/readings/live]:', rLiveOk.status, await rLiveOk.text());
  } finally {
    server.close();
  }
}

const cli = parseArgs();
if (cli.url && cli.key) {
  runAgainstLiveUrl(cli.url, cli.key).catch((e) => {
    console.error(e);
    process.exit(1);
  });
} else {
  runIsolatedSelfTest().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
