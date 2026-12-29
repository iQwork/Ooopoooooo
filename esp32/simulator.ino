/*
 * ============================================================================
 * SMART MEDICAL MONITORING SYSTEM - Wokwi ESP32 Simulator (simulator.ino)
 * ----------------------------------------------------------------------------
 * الغرض:
 *   محاكاة جهاز ESP32 على منصة Wokwi لإرسال قراءات طبية اختبارية كل 3 ثوانٍ
 *   إلى واجهة الاستقبال POST /api/esp32/ingest دون الحاجة إلى حساسات حقيقية.
 *
 * ملاحظة مهمة:
 *   كل حزمة تُوسَم تلقائياً بـ "data_source": "test_simulation" حتى لا تُعامَل
 *   البيانات الافتراضية على أنها قراءات مريض حقيقية.
 *
 * إعدادات Wokwi المطلوبة:
 *   1. اختر لوحة: ESP32 DevKit V1
 *   2. أضف مكتبة: ArduinoJson (من تبويب Library Manager في Wokwi)
 *   3. لا تحتاج لأي أسلاك أو حساسات إضافية.
 *   4. ضع مفتاح الجهاز الذي ولّدته من صفحة "دليل ربط ESP32" داخل DEVICE_KEY.
 * ============================================================================
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <time.h>
#include <math.h>
#include <ArduinoJson.h>

// ===================== 1. إعدادات الشبكة والخادم =====================
const char* WIFI_SSID     = "Wokwi-GUEST";
const char* WIFI_PASSWORD = "";

// عنوان API استقبال بيانات ESP32
const char* INGEST_URL = "https://ais-dev-uvjky7zb6wxbxgillvhzro-926889340996.europe-west2.run.app/api/esp32/ingest";

// مفتاح المصادقة X-Device-Key (ولّده من داخل الموقع: دليل ربط ESP32 -> توليد مفتاح ربط الجهاز)
const char* DEVICE_KEY = "PUT_YOUR_GENERATED_DEV_KEY_HERE";

// معرّفات المريض والجهاز
const char* PATIENT_ID = "patient_001";
const char* DEVICE_ID  = "device_001";

// الفاصل الزمني بين الإرسالات (3 ثوانٍ)
const unsigned long SEND_INTERVAL_MS = 3000;
unsigned long lastSendMs = 0;
unsigned long packetIndex = 0;

// ===================== 2. دوال الاتصال والوقت =====================
void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.print("[WiFi] Connecting to ");
  Serial.println(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD, 6); // قناة 6 تسرّع الاتصال داخل Wokwi

  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000) {
    delay(300);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("[WiFi] Connected! IP: ");
    Serial.println(WiFi.localIP());
    configTime(0, 0, "pool.ntp.org", "time.nist.gov");
    Serial.println("[NTP] Time sync requested...");
  } else {
    Serial.println("[WiFi] Connection failed, retrying on next loop.");
  }
}

// يعيد الطابع الزمني بملّي ثانية (أو 0 ليعتمد الخادم وقت الاستقبال تلقائياً قبل اكتمال NTP)
uint64_t getTimestampMs() {
  time_t now = time(nullptr);
  if (now < 1700000000) {
    return 0;
  }
  return (uint64_t)now * 1000ULL + (millis() % 1000);
}

// ===================== 3. توليد موجة ECG اختبارية =====================
void fillSimulatedEcg(JsonArray& arr, int sampleCount, unsigned long phase) {
  for (int i = 0; i < sampleCount; i++) {
    float t = fmodf((float)(i + phase), 28.0f) / 28.0f;
    float v = 2048.0f;
    v += 130.0f  * expf(-powf((t - 0.16f) / 0.035f, 2.0f)); // P wave
    v -= 170.0f  * expf(-powf((t - 0.30f) / 0.012f, 2.0f)); // Q dip
    v += 1150.0f * expf(-powf((t - 0.34f) / 0.016f, 2.0f)); // R spike
    v -= 300.0f  * expf(-powf((t - 0.38f) / 0.014f, 2.0f)); // S dip
    v += 280.0f  * expf(-powf((t - 0.62f) / 0.055f, 2.0f)); // T wave
    v += sinf((float)(i + phase) * 0.25f) * 16.0f;          // ضوضاء خط أساس خفيفة
    int adc = (int)roundf(constrain(v, 0.0f, 4095.0f));
    arr.add(adc);
  }
}

// ===================== 4. بناء وإرسال حزمة JSON =====================
void sendSimulatedReading() {
  packetIndex++;

  // قيم اختبارية متغيرة ضمن النطاقات المقبولة في الخادم
  int heartRate = 74 + (int)roundf(sinf(packetIndex * 0.45f) * 6.0f);
  int spo2      = (packetIndex % 10 == 0) ? 93 : 98; // انخفاض اختباري كل 10 حزم للتحقق من التنبيهات
  int systolic  = 122 + (int)roundf(sinf(packetIndex * 0.30f) * 8.0f);
  int diastolic = 80  + (int)roundf(cosf(packetIndex * 0.30f) * 5.0f);
  int battery   = max(20, 92 - (int)(packetIndex / 15));

  float motionX = roundf(sinf(packetIndex * 0.50f) * 8.0f) / 100.0f;
  float motionY = roundf(cosf(packetIndex * 0.40f) * 6.0f) / 100.0f;
  float motionZ = roundf((0.98f + sinf(packetIndex * 0.30f) * 0.02f) * 100.0f) / 100.0f;

  JsonDocument doc;
  doc["device_id"]   = DEVICE_ID;
  doc["patient_id"]  = PATIENT_ID;
  uint64_t ts = getTimestampMs();
  if (ts > 0) {
    doc["timestamp"] = ts;
  }

  doc["heart_rate"]  = heartRate;
  doc["spo2"]        = spo2;
  doc["systolic"]    = systolic;
  doc["diastolic"]   = diastolic;

  JsonArray ecgArr = doc["ecg"].to<JsonArray>();
  fillSimulatedEcg(ecgArr, 40, packetIndex * 6);

  JsonObject motion = doc["motion"].to<JsonObject>();
  motion["x"] = motionX;
  motion["y"] = motionY;
  motion["z"] = motionZ;

  doc["battery"] = battery;

  // حالة الجهاز والمستشعرات (Device Status)
  JsonObject sensorsStatus = doc["sensors_status"].to<JsonObject>();
  sensorsStatus["device_status"]  = "online_simulator";
  sensorsStatus["ad8232"]         = "simulated";
  sensorsStatus["max30102"]       = "simulated";
  sensorsStatus["blood_pressure"] = "simulated";
  sensorsStatus["mpu6050"]        = "simulated";

  // وسم إلزامي واضح لمنع اعتبار بيانات المحاكاة قراءات مريض حقيقية
  doc["data_source"] = "test_simulation";

  String payload;
  serializeJson(doc, payload);

  Serial.println("\n--------------------------------------------");
  Serial.printf("[Packet #%lu] Sending to %s\n", packetIndex, INGEST_URL);
  Serial.println(payload);

  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[HTTP] Skipped: WiFi not connected.");
    return;
  }

  if (String(DEVICE_KEY).indexOf("PUT_YOUR_") >= 0 || strlen(DEVICE_KEY) < 10) {
    Serial.println("[AUTH] WARNING: Replace DEVICE_KEY with the key generated inside the website.");
  }

  WiFiClientSecure client;
  client.setInsecure(); // للاستخدام داخل محاكي Wokwi فقط (لجهاز حقيقي ثبّت شهادة Root CA)

  HTTPClient https;
  https.setTimeout(10000);

  if (!https.begin(client, INGEST_URL)) {
    Serial.println("[HTTP] Failed to initialize HTTPS connection.");
    return;
  }

  https.addHeader("Content-Type", "application/json");
  https.addHeader("X-Device-Key", DEVICE_KEY);

  int httpCode = https.POST(payload);
  String response = https.getString();

  Serial.printf("[HTTP] Status: %d\n", httpCode);
  Serial.print("[HTTP] Response: ");
  Serial.println(response);

  https.end();
}

void setup() {
  Serial.begin(115200);
  delay(400);
  Serial.println("============================================");
  Serial.println("SMART MEDICAL MONITORING - Wokwi Simulator");
  Serial.printf("Patient: %s | Device: %s\n", PATIENT_ID, DEVICE_ID);
  Serial.println("Data Source: test_simulation (NOT real data)");
  Serial.println("============================================");
  connectWiFi();
  lastSendMs = millis();
}

void loop() {
  connectWiFi();

  unsigned long now = millis();
  if (now - lastSendMs >= SEND_INTERVAL_MS) {
    lastSendMs = now;
    sendSimulatedReading();
  }
}
