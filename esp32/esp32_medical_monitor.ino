/*
 * ============================================================================
 * SMART MEDICAL MONITORING SYSTEM - ESP32 HTTPS FIRMWARE
 * Device ID : device_001
 * Patient ID: patient_001
 * ----------------------------------------------------------------------------
 * المستشعرات المدعومة:
 *  1. AD8232  (ECG - Analog)         -> OUTPUT: GPIO 34 | LO+: GPIO 32 | LO-: GPIO 33
 *  2. MAX30102 (HR & SpO2 - I2C)     -> SDA: GPIO 21 | SCL: GPIO 22 | ADDR: 0x57
 *  3. MPU6050 (Motion/Accel - I2C)   -> SDA: GPIO 21 | SCL: GPIO 22 | ADDR: 0x68
 *  4. Battery Divider (اختياري)      -> ADC: GPIO 35 (مقسم جهد 100k/100k لبطارية 3.7V LiPo)
 *  5. Blood Pressure Module (اختياري)-> يُرسل null تلقائياً عند عدم توفر حساس ضغط متوافق
 *
 * تنبيه أمان كهربائي مهم جداً:
 *  - قم بتغذية الحساسات بجهد 3.3V فقط (لا تصل AD8232 بجهد 5V).
 *  - يجب تشغيل ESP32 عبر بطارية معزولة أثناء توصيل أقطاب ECG بجسم الإنسان
 *    وعدم توصيله بشاحن حائط غير معزول لتجنب خطر الصعق الكهربائي.
 *  - هذا النظام للمراقبة البحثية والتعليمية وليس جهازاً طبياً تشخيصياً معتمداً.
 *
 * المكتبات المطلوبة في Arduino IDE:
 *  - ArduinoJson (v7 أو v6)
 *  - SparkFun MAX3010x Pulse and Proximity Sensor Library
 *  - Adafruit MPU6050 + Adafruit Unified Sensor
 * ============================================================================
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <time.h>
#include <ArduinoJson.h>
#include "MAX30105.h"
#include "spo2_algorithm.h"
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>

// ===================== 1. إعدادات الشبكة والنظام =====================
const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

// اختر وضع الإرسال:
// true  = الإرسال مباشرة إلى Firebase Realtime Database عبر HTTPS
// false = الإرسال إلى خادم الويب (/api/esp32/ingest) عبر HTTPS
const bool SEND_TO_FIREBASE = true;

// ---- إعدادات Firebase RTDB (عند SEND_TO_FIREBASE = true) ----
// ملاحظة: بدون .json في النهاية
const char* FIREBASE_DB_URL   = "https://YOUR-PROJECT-ID-default-rtdb.firebaseio.com";
const char* FIREBASE_API_KEY  = "YOUR_FIREBASE_WEB_API_KEY";
// حساب مخصص للجهاز تم إنشاؤه في Firebase Authentication (ومطابق لـ config/device_ingest_uid)
const char* DEVICE_AUTH_EMAIL = "device_001@your-domain.com";
const char* DEVICE_AUTH_PASS  = "STRONG_UNIQUE_DEVICE_PASSWORD";

// ---- إعدادات الخادم الوسيط (عند SEND_TO_FIREBASE = false) ----
const char* SERVER_INGEST_URL = "https://your-app-domain.run.app/api/esp32/ingest";
const char* SERVER_DEVICE_KEY = "YOUR_ESP32_DEVICE_KEY";

const char* DEVICE_ID  = "device_001";
const char* PATIENT_ID = "patient_001";

// ===================== 2. تعريف المنافذ (Pinout) =====================
#define ECG_ANALOG_PIN   34   // ADC1_CH6 (مناسب للاستخدام مع Wi-Fi)
#define ECG_LO_PLUS_PIN  32
#define ECG_LO_MINUS_PIN 33
#define BATTERY_ADC_PIN  35   // اختياري لمراقبة البطارية
#define I2C_SDA_PIN      21
#define I2C_SCL_PIN      22

// ===================== 3. إعدادات أخذ العينات =====================
const int ECG_BUFFER_SIZE = 50;            // 50 عينة في كل حزمة
const unsigned long ECG_SAMPLE_MS = 20;    // 50 Hz للبث الهادئ على الإنترنت (ارفعها للتحليل المحلي)
const unsigned long SEND_INTERVAL_MS = 2000;

MAX30105 particleSensor;
Adafruit_MPU6050 mpu;

bool max30102Ready = false;
bool mpu6050Ready  = false;

// مخازن MAX30102 (100 عينة)
const int32_t MAX_SAMPLES = 100;
uint32_t irBuffer[MAX_SAMPLES];
uint32_t redBuffer[MAX_SAMPLES];
int32_t spo2Value = 0;
int8_t  validSPO2 = 0;
int32_t heartRateValue = 0;
int8_t  validHeartRate = 0;
int maxIdx = 0;

// مخزن ECG
int ecgSamples[ECG_BUFFER_SIZE];
int ecgCount = 0;
unsigned long lastEcgMs  = 0;
unsigned long lastSendMs = 0;

// رمز Firebase ID Token
String firebaseIdToken = "";
unsigned long tokenAcquiredMs = 0;
const unsigned long TOKEN_REFRESH_MS = 50UL * 60UL * 1000UL; // تجديد كل 50 دقيقة

// ===================== 4. دوال مساعدة =====================
void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.print("Connecting to WiFi: ");
  Serial.println(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 20000) {
    delay(400);
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("WiFi Connected. IP: ");
    Serial.println(WiFi.localIP());
    configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  } else {
    Serial.println("WiFi connection failed, will retry.");
  }
}

uint64_t getUnixTimestampMs() {
  time_t now = time(nullptr);
  if (now < 1700000000) {
    return 0; // الوقت لم يُزامَن بعد عبر NTP
  }
  return (uint64_t)now * 1000ULL + (millis() % 1000);
}

// قراءة نسبة البطارية عبر مقسم جهد 100k/100k (أعد -1 إن لم تكن موصلة)
int readBatteryPercent() {
  int raw = analogRead(BATTERY_ADC_PIN);
  if (raw < 100) return -1;
  float voltage = (raw / 4095.0f) * 3.3f * 2.0f; // معامل المقسم = 2
  if (voltage < 2.8f) return -1;
  int pct = (int)((voltage - 3.3f) / (4.2f - 3.3f) * 100.0f);
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  return pct;
}

// مصادقة الجهاز عبر Firebase Auth (Email/Password) للحصول على idToken
bool authenticateFirebase() {
  if (strlen(FIREBASE_API_KEY) < 10) return false;
  WiFiClientSecure client;
  // تحذير للإنتاج: استبدل setInsecure() بشهادة Root CA (Google Trust Services)
  client.setInsecure();

  HTTPClient https;
  String url = String("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=") + FIREBASE_API_KEY;
  if (!https.begin(client, url)) return false;

  https.addHeader("Content-Type", "application/json");
  String body = String("{\"email\":\"") + DEVICE_AUTH_EMAIL + "\",\"password\":\"" + DEVICE_AUTH_PASS + "\",\"returnSecureToken\":true}";
  int code = https.POST(body);
  if (code == 200) {
    String resp = https.getString();
    JsonDocument doc;
    if (!deserializeJson(doc, resp) && doc["idToken"].is<const char*>()) {
      firebaseIdToken = doc["idToken"].as<String>();
      tokenAcquiredMs = millis();
      https.end();
      Serial.println("Firebase device auth succeeded.");
      return true;
    }
  }
  Serial.printf("Firebase auth failed. HTTP %d\n", code);
  https.end();
  return false;
}

bool sendHttpsRequest(const String& url, const String& method, const String& payload, bool isRelay = false) {
  if (WiFi.status() != WL_CONNECTED) return false;
  WiFiClientSecure client;
  // للإنتاج الطبي/البحثي: ثبّت شهادة الجذر عبر client.setCACert(ROOT_CA_CERT);
  client.setInsecure();

  HTTPClient https;
  if (!https.begin(client, url)) return false;
  https.addHeader("Content-Type", "application/json");
  if (isRelay && strlen(SERVER_DEVICE_KEY) > 0) {
    https.addHeader("X-Device-Key", SERVER_DEVICE_KEY);
  }

  int code = -1;
  if (method == "PUT") code = https.PUT(payload);
  else if (method == "PATCH") code = https.PATCH(payload);
  else code = https.POST(payload);

  bool ok = (code >= 200 && code < 300);
  if (!ok) {
    Serial.printf("HTTP %s %d -> %s\n", method.c_str(), code, https.getString().c_str());
  }
  https.end();
  return ok;
}

void initSensors() {
  Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);

  pinMode(ECG_LO_PLUS_PIN, INPUT);
  pinMode(ECG_LO_MINUS_PIN, INPUT);
  analogReadResolution(12);

  if (particleSensor.begin(Wire, I2C_SPEED_FAST)) {
    particleSensor.setup(60, 4, 2, 100, 411, 4096);
    max30102Ready = true;
    Serial.println("MAX30102 initialized.");
  } else {
    Serial.println("MAX30102 not detected on I2C (0x57).");
  }

  if (mpu.begin(0x68, &Wire)) {
    mpu.setAccelerometerRange(MPU6050_RANGE_4_G);
    mpu.setGyroRange(MPU6050_RANGE_250_DEG);
    mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);
    mpu6050Ready = true;
    Serial.println("MPU6050 initialized.");
  } else {
    Serial.println("MPU6050 not detected on I2C (0x68).");
  }
}

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("SMART MEDICAL MONITORING SYSTEM - ESP32 Boot");
  initSensors();
  connectWiFi();
  if (SEND_TO_FIREBASE && WiFi.status() == WL_CONNECTED) {
    authenticateFirebase();
  }
}

void loop() {
  connectWiFi();

  // 1. أخذ عينة ECG من AD8232
  unsigned long nowMs = millis();
  if (nowMs - lastEcgMs >= ECG_SAMPLE_MS && ecgCount < ECG_BUFFER_SIZE) {
    lastEcgMs = nowMs;
    bool leadOff = (digitalRead(ECG_LO_PLUS_PIN) == 1) || (digitalRead(ECG_LO_MINUS_PIN) == 1);
    if (!leadOff) {
      ecgSamples[ecgCount++] = analogRead(ECG_ANALOG_PIN);
    }
  }

  // 2. أخذ عينات MAX30102 (إن كان متصلاً)
  if (max30102Ready && particleSensor.available()) {
    redBuffer[maxIdx] = particleSensor.getRed();
    irBuffer[maxIdx]  = particleSensor.getIR();
    particleSensor.nextSample();
    maxIdx++;
    if (maxIdx >= MAX_SAMPLES) {
      maxim_heart_rate_and_oxygen_saturation(
        irBuffer, MAX_SAMPLES, redBuffer,
        &spo2Value, &validSPO2, &heartRateValue, &validHeartRate
      );
      maxIdx = 0;
    }
  }

  // 3. إرسال حزمة JSON كل SEND_INTERVAL_MS
  if (nowMs - lastSendMs >= SEND_INTERVAL_MS) {
    lastSendMs = nowMs;
    uint64_t ts = getUnixTimestampMs();
    if (ts == 0) {
      Serial.println("Waiting for NTP time sync...");
      return;
    }

    bool leadOff = (digitalRead(ECG_LO_PLUS_PIN) == 1) || (digitalRead(ECG_LO_MINUS_PIN) == 1);
    JsonDocument doc;
    doc["device_id"] = DEVICE_ID;
    doc["timestamp"] = ts;

    // Heart Rate & SpO2 (تُرسل null إذا لم تكن موثوقة أو لم يُرصد إصبع)
    if (max30102Ready && validHeartRate == 1 && heartRateValue >= 30 && heartRateValue <= 240) {
      doc["heart_rate"] = heartRateValue;
    } else {
      doc["heart_rate"] = nullptr;
    }

    if (max30102Ready && validSPO2 == 1 && spo2Value >= 50 && spo2Value <= 100) {
      doc["spo2"] = spo2Value;
    } else {
      doc["spo2"] = nullptr;
    }

    // Blood Pressure (يُرسل null حتى ربط حساس ضغط دم متوافق)
    doc["systolic"]  = nullptr;
    doc["diastolic"] = nullptr;

    // ECG Array
    JsonArray ecgArr = doc["ecg"].to<JsonArray>();
    if (!leadOff) {
      for (int i = 0; i < ecgCount; i++) {
        ecgArr.add(ecgSamples[i]);
      }
    }
    ecgCount = 0;

    // MPU6050 Motion (g-force approximated from m/s^2)
    if (mpu6050Ready) {
      sensors_event_t a, g, temp;
      mpu.getEvent(&a, &g, &temp);
      JsonObject motion = doc["motion"].to<JsonObject>();
      motion["x"] = roundf((a.acceleration.x / 9.80665f) * 100.0f) / 100.0f;
      motion["y"] = roundf((a.acceleration.y / 9.80665f) * 100.0f) / 100.0f;
      motion["z"] = roundf((a.acceleration.z / 9.80665f) * 100.0f) / 100.0f;
    } else {
      doc["motion"] = nullptr;
    }

    int batt = readBatteryPercent();
    if (batt >= 0) doc["battery"] = batt;
    else doc["battery"] = nullptr;

    // حالة الحساسات التشخيصية
    JsonObject sensors = doc["sensors_status"].to<JsonObject>();
    sensors["ad8232"] = leadOff ? "lead_off" : "connected";
    sensors["max30102"] = max30102Ready ? "connected" : "disconnected";
    sensors["mpu6050"] = mpu6050Ready ? "connected" : "disconnected";
    sensors["blood_pressure"] = "not_installed";

    String jsonPayload;
    serializeJson(doc, jsonPayload);

    if (SEND_TO_FIREBASE) {
      if (firebaseIdToken.length() == 0 || (nowMs - tokenAcquiredMs > TOKEN_REFRESH_MS)) {
        authenticateFirebase();
      }
      if (firebaseIdToken.length() > 0) {
        String authParam = "?auth=" + firebaseIdToken;
        String latestUrl = String(FIREBASE_DB_URL) + "/readings/" + PATIENT_ID + "/latest.json" + authParam;
        String histUrl   = String(FIREBASE_DB_URL) + "/readings/" + PATIENT_ID + "/history.json" + authParam;
        String devUrl    = String(FIREBASE_DB_URL) + "/devices/" + DEVICE_ID + ".json" + authParam;

        sendHttpsRequest(latestUrl, "PUT", jsonPayload);
        sendHttpsRequest(histUrl, "POST", jsonPayload);

        // تحديث حالة الجهاز
        JsonDocument devDoc;
        devDoc["status"] = "online";
        devDoc["last_update"] = ts;
        if (batt >= 0) devDoc["battery"] = batt;
        devDoc["sensors"] = doc["sensors_status"];
        String devPayload;
        serializeJson(devDoc, devPayload);
        sendHttpsRequest(devUrl, "PATCH", devPayload);
      }
    } else {
      sendHttpsRequest(String(SERVER_INGEST_URL), "POST", jsonPayload, true);
    }
  }
}
