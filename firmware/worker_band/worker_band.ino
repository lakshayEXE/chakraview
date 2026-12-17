/*
  CHAKRAVIEW worker band: IMU + RSSI + motor + AWS IoT Core
  Board: "ESP32 Dev Module"    Partition Scheme: "Huge APP"
  Edit secrets.h first. No extra libraries needed.

  Serial Monitor: 115200 baud. Type a letter and press Enter:
    t = AWS round-trip test      s = status
    m = motor 1 second           p = 3 motor pulses
    n = nearby Bluetooth (HC-05) d = live data on / off
*/

#include <Arduino.h>
#include <WiFi.h>
#include <Wire.h>
#include <sys/time.h>
#include <esp_bt.h>
#include <esp_idf_version.h>
#include <mqtt_client.h>
#include "bt_memory.h"
#include "secrets.h"

// ---------- AWS ----------
#define CLIENT_ID  "CHAKRA_Worker_1"
#define NODE_ID    "worker-1"
#define DATA_TOPIC "chakraview/" NODE_ID "/telemetry"
#define PING_TOPIC "chakraview/" NODE_ID "/ping"
#define CMD_TOPIC  "chakraview/" NODE_ID "/cmd"
#define USE_PORT_443 1                             // 0 = port 8883
#define SCAN_BLUETOOTH 1                           // 0 = turn RSSI off

// ---------- Vehicles: HC-05 Bluetooth address (faster, from the 'n' command) or name ----------
const char* VEHICLES[4] = {"vehicle-1", "vehicle-2", "vehicle-3", "vehicle-4"};

// ---------- Pins ----------
const int PIN_SDA = 21, PIN_SCL = 22, PIN_RED = 23, PIN_GREEN = 19, PIN_MOTOR = 26;

const uint32_t SAMPLE_MS = 20;
const int BATCH = 25;                    // 25 samples = 0.5 s
const uint32_t RSSI_TIMEOUT_MS = 6000;   // older readings count as "not seen"
const uint32_t BT_REST_MS = 2000;        // leaves radio time for Wi-Fi between scans; raise it if AWS keeps dropping
const uint8_t SCAN_LENGTH = 1;           // x 1.28 s

// ---------- State ----------
uint8_t imuAddr = 0x68;
bool imuOk = false, showData = true, motorOn = false;
float samples[BATCH][6];
int sampleCount = 0, pulsesLeft = 0;
uint32_t motorNext = 0, pulseMs = 0, sentCount = 0;

esp_mqtt_client_handle_t mqtt = nullptr;
volatile bool awsUp = false, pingWaiting = false;
volatile uint32_t pingSentAt = 0;
volatile int pendingCmd = -1;            // 0 clear, 1 warn, 2 danger
int alertLevel = 0;

struct Seen {
  uint8_t addr[6];
  char name[32];
  int rssi;
  uint32_t at;
  uint8_t tries;
  uint8_t pageMode;
  uint16_t clock;
};
const int MAX_SEEN = 16;
Seen seen[MAX_SEEN];
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
bool btOk = false;
volatile bool btBusy = false;
volatile uint32_t btBusySince = 0, btIdleSince = 0;
volatile uint16_t hciDoneOp = 0;
volatile uint8_t hciStatus = 0;

// ---------- IMU ----------
bool writeReg(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(imuAddr);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool startImu() {
  for (uint8_t a = 0x68; a <= 0x69; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() != 0) continue;
    imuAddr = a;
    bool ok = writeReg(0x6B, 0x01);
    delay(50);
    ok &= writeReg(0x1A, 0x03);
    ok &= writeReg(0x1B, 0x18);
    ok &= writeReg(0x1C, 0x10);
    return ok;
  }
  return false;
}

bool readImu(float* out) {
  Wire.beginTransmission(imuAddr);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((int)imuAddr, 14) != 14) return false;
  int16_t v[7];
  for (int i = 0; i < 7; i++) {
    uint8_t hi = Wire.read();
    uint8_t lo = Wire.read();
    v[i] = (int16_t)((hi << 8) | lo);
  }
  const float A = 9.80665f / 4096.0f;
  const float G = (PI / 180.0f) / 16.4f;
  for (int i = 0; i < 3; i++) { out[i] = v[i] * A; out[i + 3] = v[i + 4] * G; }
  return true;
}

// ---------- Motor ----------
void setMotor(bool on) {
  motorOn = on;
  digitalWrite(PIN_MOTOR, on ? HIGH : LOW);
}

void startMotor(int pulses, uint32_t ms) {
  pulsesLeft = pulses;
  pulseMs = ms;
  setMotor(true);
  motorNext = millis() + ms;
}

// WARN: short bursts until NONE. DANGER: continuous until NONE.
void updateAlert() {
  int cmd = pendingCmd;
  if (cmd >= 0) {
    pendingCmd = -1;
    alertLevel = cmd;
    pulsesLeft = 0;
    setMotor(cmd == 2);
  }
  if (alertLevel == 1) {
    bool on = millis() % 800 < 200;
    if (on != motorOn) setMotor(on);
  }
}

void updateMotor() {
  if (alertLevel > 0 || pulsesLeft == 0 || (int32_t)(millis() - motorNext) < 0) return;
  if (motorOn) {
    setMotor(false);
    pulsesLeft--;
  } else {
    setMotor(true);
  }
  motorNext = millis() + pulseMs;
}

// ---------- Classic Bluetooth scan (HC-05), sent straight to the radio to save memory ----------
void saveDevice(const uint8_t* addr, int rssi, uint8_t pageMode, uint16_t clock) {
  uint32_t now = millis();
  portENTER_CRITICAL(&mux);
  int slot = 0;
  bool found = false;
  for (int i = 0; i < MAX_SEEN; i++) {
    if (seen[i].at != 0 && memcmp(seen[i].addr, addr, 6) == 0) { slot = i; found = true; break; }
    if (seen[i].at < seen[slot].at) slot = i;
  }
  if (!found) {
    memset(&seen[slot], 0, sizeof(Seen));
    memcpy(seen[slot].addr, addr, 6);
  }
  seen[slot].rssi = rssi;
  seen[slot].at = now;
  seen[slot].pageMode = pageMode;
  seen[slot].clock = clock;
  portEXIT_CRITICAL(&mux);
}

void saveName(const uint8_t* addr, const uint8_t* name, int len) {
  portENTER_CRITICAL(&mux);
  for (int i = 0; i < MAX_SEEN; i++) {
    if (seen[i].at == 0 || memcmp(seen[i].addr, addr, 6) != 0) continue;
    int n = min(len, (int)sizeof(seen[i].name) - 1);
    memcpy(seen[i].name, name, n);
    seen[i].name[n] = 0;
  }
  portEXIT_CRITICAL(&mux);
}

void btDone() {
  btIdleSince = millis();
  btBusy = false;
}

int onHci(uint8_t* d, uint16_t len) {
  if (len < 3 || d[0] != 0x04) return 0;
  uint8_t event = d[1];
  uint8_t* p = d + 3;
  int n = min((int)d[2], (int)len - 3);
  uint8_t addr[6];
  if (event == 0x0E && n >= 4) {                 // command complete
    hciStatus = p[3];
    hciDoneOp = p[1] | (p[2] << 8);
  } else if (event == 0x0F && n >= 4) {          // command status
    hciStatus = p[0];
    hciDoneOp = p[2] | (p[3] << 8);
  } else if (event == 0x22 && n >= 1) {          // device found, with RSSI
    for (int i = 0; i < p[0] && 1 + (i + 1) * 14 <= n; i++) {
      uint8_t* r = p + 1 + i * 14;
      for (int k = 0; k < 6; k++) addr[k] = r[5 - k];
      saveDevice(addr, (int8_t)r[13], r[6], r[11] | (r[12] << 8));
    }
  } else if (event == 0x01) {                    // scan finished
    btDone();
  } else if (event == 0x07 && n >= 7) {          // device name
    for (int k = 0; k < 6; k++) addr[k] = p[6 - k];
    if (p[0] == 0) saveName(addr, p + 7, n - 7);
    btDone();
  }
  return 0;
}

void onHciReady() {}

bool hciCommand(uint16_t op, const uint8_t* params, uint8_t len) {
  uint8_t b[16] = {0x01, (uint8_t)(op & 0xFF), (uint8_t)(op >> 8), len};
  memcpy(b + 4, params, len);
  uint32_t t = millis();
  while (!esp_vhci_host_check_send_available()) {
    if (millis() - t > 200) return false;
    delay(1);
  }
  hciDoneOp = 0;
  esp_vhci_host_send_packet(b, len + 4);
  while (hciDoneOp != op) {
    if (millis() - t > 500) return false;
    delay(1);
  }
  return hciStatus == 0;
}

void stopBluetooth() {
  esp_bt_controller_disable();
  esp_bt_controller_deinit();
  btOk = false;
  btBusy = false;
}

bool startBluetooth() {
  static esp_vhci_host_callback_t callbacks = {onHciReady, onHci};
  static const uint8_t none[1] = {0}, rssiMode[1] = {1}, pageTimeout[2] = {0x00, 0x08};
  esp_bt_controller_config_t cfg = BT_CONTROLLER_INIT_CONFIG_DEFAULT();
  cfg.mode = ESP_BT_MODE_CLASSIC_BT;
  return esp_bt_controller_init(&cfg) == ESP_OK
      && esp_bt_controller_enable(ESP_BT_MODE_CLASSIC_BT) == ESP_OK
      && esp_vhci_host_register_callback(&callbacks) == ESP_OK
      && hciCommand(0x0C03, none, 0)
      && hciCommand(0x0C45, rssiMode, 1)
      && hciCommand(0x0C18, pageTimeout, 2);
}

// The AWS sign-in needs a lot of memory, so Bluetooth runs only while AWS is connected.
void updateBluetoothPower() {
  static uint32_t nextTry = 0, nextCheck = 0;
  static bool wasUp = false;
  if (!SCAN_BLUETOOTH) return;
  if (awsUp != wasUp) {
    wasUp = awsUp;
    nextTry = millis() + 5000;
  }
  if (!awsUp && btOk) {
    stopBluetooth();
    Serial.println("Bluetooth: paused until AWS reconnects");
  } else if (awsUp && !btOk && (int32_t)(millis() - nextTry) >= 0) {
    nextTry = millis() + 60000;
    btOk = startBluetooth();
    if (!btOk) stopBluetooth();
    Serial.printf("Bluetooth: %s, free memory %lu, largest block %lu\n", btOk ? "OK" : "FAILED",
                  (unsigned long)ESP.getFreeHeap(), (unsigned long)ESP.getMaxAllocHeap());
  } else if (btOk && (int32_t)(millis() - nextCheck) >= 0) {
    nextCheck = millis() + 1000;
    if (ESP.getMaxAllocHeap() < 4000) {
      stopBluetooth();
      nextTry = millis() + 60000;
      Serial.println("Bluetooth: stopped for 60 s, memory is low");
    }
  }
}

bool needNames() {
  for (int v = 0; v < 4; v++) if (!strchr(VEHICLES[v], ':')) return true;
  return false;
}

// Short scans with a rest after each. Names are read only when VEHICLES uses names instead of addresses.
void updateBluetooth() {
  static bool scanned = false;
  if (!btOk || !awsUp) return;
  if (btBusy && millis() - btBusySince < 8000) return;
  if (!btBusy && millis() - btIdleSince < BT_REST_MS) return;
  int pick = -1;
  uint8_t req[10] = {0};
  if (scanned && needNames()) {
    portENTER_CRITICAL(&mux);
    for (int i = 0; i < MAX_SEEN; i++) {
      if (seen[i].at == 0 || seen[i].name[0] || seen[i].tries >= 3 || millis() - seen[i].at > RSSI_TIMEOUT_MS) continue;
      pick = i;
      seen[i].tries++;
      for (int k = 0; k < 6; k++) req[k] = seen[i].addr[5 - k];
      req[6] = seen[i].pageMode;
      req[8] = seen[i].clock & 0xFF;
      req[9] = (seen[i].clock >> 8) | 0x80;
      break;
    }
    portEXIT_CRITICAL(&mux);
  }
  btBusy = true;
  btBusySince = millis();
  bool ok;
  if (pick >= 0) {
    scanned = false;
    ok = hciCommand(0x0419, req, 10);
  } else {
    static const uint8_t inquiry[5] = {0x33, 0x8B, 0x9E, SCAN_LENGTH, 0};
    scanned = true;
    ok = hciCommand(0x0401, inquiry, 5);
  }
  if (!ok) {
    Serial.println("Bluetooth: scan did not start, will retry");
    btDone();
  }
}

void addrText(const uint8_t* a, char* out) {
  sprintf(out, "%02x:%02x:%02x:%02x:%02x:%02x", a[0], a[1], a[2], a[3], a[4], a[5]);
}

void copySeen(Seen* out) {
  portENTER_CRITICAL(&mux);
  memcpy(out, seen, sizeof(seen));
  portEXIT_CRITICAL(&mux);
}

void getRssi(int* out) {
  static Seen list[MAX_SEEN];
  copySeen(list);
  for (int v = 0; v < 4; v++) {
    out[v] = 0;
    for (int i = 0; i < MAX_SEEN; i++) {
      if (list[i].at == 0 || millis() - list[i].at > RSSI_TIMEOUT_MS) continue;
      char addr[18];
      addrText(list[i].addr, addr);
      if (strcasecmp(addr, VEHICLES[v]) == 0 || strcasecmp(list[i].name, VEHICLES[v]) == 0) out[v] = list[i].rssi;
    }
  }
}

void printNearby() {
  static Seen list[MAX_SEEN];
  copySeen(list);
  Serial.println("--- Nearby classic Bluetooth devices ---");
  int count = 0;
  for (int i = 0; i < MAX_SEEN; i++) {
    if (list[i].at == 0 || millis() - list[i].at > 20000) continue;
    char addr[18];
    addrText(list[i].addr, addr);
    Serial.printf("%s  %4d dBm  %s\n", addr, list[i].rssi, list[i].name[0] ? list[i].name : "(name not read yet)");
    count++;
  }
  Serial.printf("--- %d found ---\n", count);
}

// ---------- AWS ----------
bool timeReady() { return time(nullptr) > 1700000000; }

void onMqtt(void*, esp_event_base_t, int32_t id, void* data) {
  esp_mqtt_event_handle_t e = (esp_mqtt_event_handle_t)data;
  if (id == MQTT_EVENT_CONNECTED) {
    awsUp = true;
    Serial.println("AWS: CONNECTED");
    esp_mqtt_client_subscribe(e->client, CMD_TOPIC, 1);
    esp_mqtt_client_subscribe(e->client, PING_TOPIC, 1);
    pingSentAt = millis();
    pingWaiting = true;
    esp_mqtt_client_enqueue(e->client, PING_TOPIC, "{\"ping\":\"" NODE_ID "\"}", 0, 1, 0, true);
  } else if (id == MQTT_EVENT_DISCONNECTED) {
    if (awsUp) Serial.println("AWS: DISCONNECTED. If this repeats right after connecting, the IoT policy may be blocking the topics, or another device uses the same client ID.");
    awsUp = false;
  } else if (id == MQTT_EVENT_DATA) {
    char msg[300];
    int n = min(e->data_len, (int)sizeof(msg) - 1);
    memcpy(msg, e->data, n);
    msg[n] = 0;
    if (e->topic_len == (int)strlen(PING_TOPIC) && strncmp(e->topic, PING_TOPIC, e->topic_len) == 0) {
      if (pingWaiting) Serial.printf("AWS: ROUND TRIP OK (%lu ms)\n", (unsigned long)(millis() - pingSentAt));
      pingWaiting = false;
    } else if (e->topic_len == (int)strlen(CMD_TOPIC) && strncmp(e->topic, CMD_TOPIC, e->topic_len) == 0) {
      Serial.printf("AWS command: %s\n", msg);
      if (strstr(msg, "\"action\":\"DANGER\"")) pendingCmd = 2;
      else if (strstr(msg, "\"action\":\"WARN\"")) pendingCmd = 1;
      else if (strstr(msg, "\"action\":\"NONE\"")) pendingCmd = 0;
    }
  } else if (id == MQTT_EVENT_ERROR && e->error_handle) {
    esp_mqtt_error_codes_t* er = e->error_handle;
    if (er->error_type == MQTT_ERROR_TYPE_CONNECTION_REFUSED) {
      Serial.printf("AWS: REFUSED (code %d). Check the certificate is Active and the policy allows this client ID.\n", er->connect_return_code);
    } else {
      Serial.printf("AWS: CONNECTION ERROR (esp 0x%x, tls 0x%x, socket %d). Check the endpoint, network, and that the certificate is Active with a policy attached.\n",
                    er->esp_tls_last_esp_err, er->esp_tls_stack_err, er->esp_transport_sock_errno);
    }
  }
}

void startAws() {
  static char uri[160];
  static const char* alpn[] = {"x-amzn-mqtt-ca", NULL};
  snprintf(uri, sizeof(uri), "mqtts://%s:%d", AWS_ENDPOINT, USE_PORT_443 ? 443 : 8883);
  esp_mqtt_client_config_t cfg = {};
#if ESP_IDF_VERSION_MAJOR >= 5
  cfg.broker.address.uri = uri;
  cfg.broker.verification.certificate = AWS_ROOT_CA;
  if (USE_PORT_443) cfg.broker.verification.alpn_protos = alpn;
  cfg.credentials.client_id = CLIENT_ID;
  cfg.credentials.authentication.certificate = AWS_CERT;
  cfg.credentials.authentication.key = AWS_PRIVATE_KEY;
  cfg.session.keepalive = 30;
  cfg.buffer.size = 1024;
  cfg.buffer.out_size = 2048;
#else
  cfg.uri = uri;
  cfg.cert_pem = AWS_ROOT_CA;
  if (USE_PORT_443) cfg.alpn_protos = alpn;
  cfg.client_id = CLIENT_ID;
  cfg.client_cert_pem = AWS_CERT;
  cfg.client_key_pem = AWS_PRIVATE_KEY;
  cfg.keepalive = 30;
  cfg.buffer_size = 1024;
  cfg.out_buffer_size = 2048;
#endif
  Serial.printf("AWS: connecting to %s as %s, free memory %lu\n", uri, CLIENT_ID, (unsigned long)ESP.getFreeHeap());
  mqtt = esp_mqtt_client_init(&cfg);
  if (!mqtt) { Serial.println("AWS: could not start the MQTT client"); return; }
  esp_mqtt_client_register_event(mqtt, (esp_mqtt_event_id_t)ESP_EVENT_ANY_ID, onMqtt, nullptr);
  esp_mqtt_client_start(mqtt);
}

void updateNetwork() {
  static bool wifiWas = false, started = false, watching = false;
  static uint32_t lastTry = millis();
  if (!watching) {
    watching = true;
    WiFi.onEvent([](arduino_event_id_t event, arduino_event_info_t info) {
      int r = info.wifi_sta_disconnected.reason;
      const char* why = r == 201 ? "hotspot not found" : (r == 15 || r == 202 || r == 204) ? "probably wrong password" : "see code";
      Serial.printf("Wi-Fi: not connected, code %d (%s)\n", r, why);
    }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  }
  bool up = WiFi.status() == WL_CONNECTED;
  if (up) lastTry = millis();
  if (!up && millis() - lastTry > 15000) {
    lastTry = millis();
    Serial.println("Wi-Fi: trying again");
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASS);
  }
  if (up != wifiWas) {
    wifiWas = up;
    if (up) {
      Serial.printf("Wi-Fi: CONNECTED, IP %s, signal %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
      configTime(0, 0, "pool.ntp.org", "time.google.com");
    }
  }
  if (up && !started) {
    started = true;
    startAws();
  }
}

void pingTest() {
  if (!awsUp) { Serial.println("AWS is not connected yet"); return; }
  pingSentAt = millis();
  pingWaiting = true;
  esp_mqtt_client_enqueue(mqtt, PING_TOPIC, "{\"ping\":\"" NODE_ID "\"}", 0, 1, 0, true);
}

void publishBatch(int count, const int* rssi) {
  static char buf[2048];
  static const char* names[6] = {"ax", "ay", "az", "gx", "gy", "gz"};
  if (!awsUp || !timeReady() || esp_mqtt_client_get_outbox_size(mqtt) > 8000) return;
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  size_t n = snprintf(buf, sizeof(buf), "{\"timestamp\":%lld", (long long)tv.tv_sec * 1000 + tv.tv_usec / 1000);
  for (int a = 0; a < 6; a++) {
    n += snprintf(buf + n, sizeof(buf) - n, ",\"%s\":[", names[a]);
    for (int i = 0; i < count; i++) n += snprintf(buf + n, sizeof(buf) - n, i ? ",%.2f" : "%.2f", samples[i][a]);
    n += snprintf(buf + n, sizeof(buf) - n, "]");
  }
  for (int v = 0; v < 4; v++) {
    if (rssi[v]) n += snprintf(buf + n, sizeof(buf) - n, ",\"rssi_v%d\":%d", v + 1, rssi[v]);
    else n += snprintf(buf + n, sizeof(buf) - n, ",\"rssi_v%d\":null", v + 1);
  }
  n += snprintf(buf + n, sizeof(buf) - n, "}");
  if (esp_mqtt_client_enqueue(mqtt, DATA_TOPIC, buf, n, 0, 0, true) >= 0) sentCount++;
}

void printStatus() {
  Serial.printf("IMU %s | Bluetooth %s | Wi-Fi %s | time %s | AWS %s | sent %lu | free memory %lu\n",
                imuOk ? "OK" : "NOT FOUND", btOk ? "OK" : "OFF", WiFi.status() == WL_CONNECTED ? "OK" : "DOWN",
                timeReady() ? "OK" : "WAITING", awsUp ? "CONNECTED" : "DOWN", (unsigned long)sentCount, (unsigned long)ESP.getFreeHeap());
}

void finishBatch() {
  int rssi[4];
  getRssi(rssi);
  if (showData) {
    if (imuOk && sampleCount) {
      float* s = samples[sampleCount - 1];
      Serial.printf("ACC %6.2f %6.2f %6.2f | GYRO %6.2f %6.2f %6.2f", s[0], s[1], s[2], s[3], s[4], s[5]);
    } else {
      Serial.print("IMU NOT FOUND");
    }
    Serial.printf(" | MOTOR %s | RSSI", motorOn ? "ON " : "off");
    for (int v = 0; v < 4; v++) {
      if (rssi[v]) Serial.printf(" v%d:%d", v + 1, rssi[v]);
      else Serial.printf(" v%d:--", v + 1);
    }
    Serial.printf(" | AWS %s sent %lu\n", awsUp ? "UP" : "DOWN", (unsigned long)sentCount);
  }
  publishBatch(sampleCount, rssi);
  sampleCount = 0;
}

void handleSerial() {
  while (Serial.available()) {
    switch (Serial.read()) {
      case 't': pingTest(); break;
      case 's': printStatus(); break;
      case 'm': Serial.println("Motor ON for 1 second"); alertLevel = 0; startMotor(1, 1000); break;
      case 'p': Serial.println("Motor: 3 pulses"); alertLevel = 0; startMotor(3, 200); break;
      case 'n': printNearby(); break;
      case 'd': showData = !showData; Serial.println(showData ? "Data ON" : "Data OFF"); break;
      default: break;
    }
  }
}

void setup() {
  pinMode(PIN_MOTOR, OUTPUT);
  digitalWrite(PIN_MOTOR, LOW);
  pinMode(PIN_RED, OUTPUT);
  pinMode(PIN_GREEN, OUTPUT);
  Serial.begin(115200);
  delay(500);
  Serial.println("\n=== CHAKRAVIEW worker band ===");
  if (esp_reset_reason() == ESP_RST_BROWNOUT) Serial.println("WARNING: last reset was a BROWNOUT (power dropped)");

  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(400000);
  imuOk = startImu();
  Serial.println(imuOk ? "MPU6050: OK" : "MPU6050: NOT FOUND. Check VCC, GND, SDA (D21), SCL (D22)");

  btStarted();
  esp_bt_controller_mem_release(ESP_BT_MODE_BLE);
  Serial.println("Bluetooth: starts after AWS connects");

  if (strncmp(WIFI_SSID, "YOUR_", 5) == 0 || strncmp(AWS_ENDPOINT, "YOUR_", 5) == 0) {
    Serial.println("STOP: fill in the Wi-Fi name, password and AWS endpoint in secrets.h. Running without AWS.");
  } else {
    Serial.printf("Wi-Fi: connecting to %s\n", WIFI_SSID);
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
  }
  Serial.println("Commands: t AWS test | s status | m motor | p pulses | n nearby | d data on/off");
}

void loop() {
  static uint32_t nextSample = 0, lastBatch = 0, lastRetry = 0;
  static int failures = 0;

  handleSerial();
  updateMotor();
  updateBluetoothPower();
  updateBluetooth();
  updateNetwork();

  updateAlert();

  if (pingWaiting && millis() - pingSentAt > 10000) {
    pingWaiting = false;
    Serial.println("AWS: no reply to the test message in 10 s. Check the policy allows Publish, Subscribe and Receive.");
  }

  uint32_t now = millis();
  if (imuOk && (int32_t)(now - nextSample) >= 0) {
    nextSample += SAMPLE_MS;
    if ((int32_t)(now - nextSample) > 100) nextSample = now + SAMPLE_MS;
    if (readImu(samples[sampleCount])) {
      failures = 0;
      if (++sampleCount == BATCH) { lastBatch = now; finishBatch(); }
    } else if (++failures >= 10) {
      imuOk = false;
      failures = 0;
      sampleCount = 0;
    }
  }
  if (!imuOk) {
    if (now - lastRetry >= 2000) { lastRetry = now; imuOk = startImu(); }
    if (now - lastBatch >= 500) { lastBatch = now; sampleCount = 0; finishBatch(); }
  }

  bool good = imuOk && awsUp && !motorOn;
  digitalWrite(PIN_GREEN, good);
  digitalWrite(PIN_RED, !good);
  delay(1);
}
