/*
  CHAKRAVIEW vehicle unit: HC-SR04 + ADXL345 + motors + AWS IoT Core
  Board: NodeMCU 1.0 (ESP-12E Module). Library: PubSubClient (Nick O'Leary).
  Fill in secrets.h first (copy secrets.example.h). Same wiring as vehicle_full_test.
  Uploading: 9V off, L298N +5V wire out.   Running: USB in, L298N +5V wire out, 9V on.

  The car takes the STRICTEST of:
    - the cloud command (RUN / SLOW / STOP), which must be fresh (the backend repeats it every second)
    - its own rules: obstacle < 20 cm = STOP, < 50 cm = SLOW, no distance sensor = STOP
  No AWS connection or no fresh command = STOP. Keep the HC-05 powered but NOT connected to a phone,
  so the worker band can find it.

  Serial Monitor: 115200 baud (output only, the RX pin drives the motors).
*/

#include <ESP8266WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <Wire.h>
#include <time.h>
#include <sys/time.h>
#include "secrets.h"

// ---------- AWS ----------
#define CLIENT_ID  "CHAKRA_Vehicle_1"
#define NODE_ID    "vehicle-1"
#define DATA_TOPIC "chakraview/" NODE_ID "/telemetry"
#define CMD_TOPIC  "chakraview/" NODE_ID "/cmd"
const int AWS_PORT = 8883;

// ---------- Pins (same as vehicle_full_test) ----------
const int LED_R = D0;
const int LED_G = D7;
const int LED_B = D8;
const int MOTOR = 3;  // RX pin to L298N IN2 and IN4. HIGH = stop, LOW = run
const int TRIG = D1;
const int ECHO = D2;
const int SDA_PIN = D3;
const int SCL_PIN = D4;

// ---------- Driving ----------
const float STOP_CM = 20;
const float SLOW_CM = 50;
const int RUN_SPEED = 220;   // 0 to 255
const int SLOW_SPEED = 130;  // lowest speed where both wheels turn
const uint32_t CMD_FRESH_MS = 3000;
const uint32_t SEND_MS = 500;

const float NO_SENSOR = -1;
const float OUT_OF_RANGE = 999;

enum { STOPPED, SLOW, RUNNING };
const char *const LEVEL_NAMES[] = {"STOP", "SLOW", "RUN"};

BearSSL::WiFiClientSecure net;
PubSubClient mqtt(net);
BearSSL::X509List *caCert;
BearSSL::X509List *deviceCert;
BearSSL::PrivateKey *deviceKey;

volatile unsigned long echoStart = 0;
volatile unsigned long echoUs = 0;
volatile bool echoHigh = false;
volatile bool echoDone = false;

float distanceCm = NO_SENSOR;
int missed = 0;
int stuckHigh = 0;
int level = STOPPED;
int clearCount = 0;
int speedNow = 0;

int cloudLevel = STOPPED;
unsigned long cloudAt = 0;
bool cloudSeen = false;

int adxlAddress = 0x53;
bool adxlReady = false;
float restAcc[3] = {0, 0, 0};
float acc[3] = {0, 0, 0};

unsigned long lastPing = 0;
unsigned long lastSend = 0;
unsigned long lastTry = 0;
unsigned long sentCount = 0;

// ---------- Outputs ----------

void led(bool r, bool g, bool b) {
  digitalWrite(LED_R, r);
  digitalWrite(LED_G, g);
  digitalWrite(LED_B, b);
}

// 0 = stop, 255 = full speed
void setMotors(int speed) {
  speedNow = speed;
  analogWrite(MOTOR, 255 - speed);
}

// ---------- HC-SR04 ----------

void IRAM_ATTR onEcho() {
  if (digitalRead(ECHO)) {
    echoStart = micros();
    echoHigh = true;
  } else if (echoHigh) {
    echoUs = micros() - echoStart;
    echoHigh = false;
    echoDone = true;
  }
}

void readPing() {
  noInterrupts();
  bool done = echoDone;
  bool high = echoHigh;
  unsigned long us = echoUs;
  echoDone = false;
  interrupts();

  stuckHigh = high ? stuckHigh + 1 : 0;

  if (stuckHigh >= 3) {
    stuckHigh = 3;
    distanceCm = NO_SENSOR;
  } else if (done && us > 100) {
    if (us > 23500) distanceCm = OUT_OF_RANGE;
    else distanceCm = us * 0.0343 / 2;
    missed = 0;
  } else if (high) {
    missed = 0;
  } else if (++missed >= 3) {
    missed = 3;
    distanceCm = NO_SENSOR;
  }
}

void sendPing() {
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
}

// ---------- ADXL345 ----------

bool writeReg(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(adxlAddress);
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool readRegs(uint8_t reg, int count) {
  Wire.beginTransmission(adxlAddress);
  Wire.write(reg);
  if (Wire.endTransmission() != 0) return false;
  return Wire.requestFrom(adxlAddress, count) == count;
}

bool startAdxl() {
  const int addresses[] = {0x53, 0x1D};
  for (int address : addresses) {
    adxlAddress = address;
    if (readRegs(0x00, 1) && Wire.read() == 0xE5) {
      return writeReg(0x31, 0x0B) && writeReg(0x2D, 0x08);
    }
  }
  return false;
}

int16_t read16() {
  uint8_t lo = Wire.read();
  uint8_t hi = Wire.read();
  return (int16_t)((hi << 8) | lo);
}

bool readAdxl(float a[3]) {
  if (!readRegs(0x32, 6)) return false;
  for (int i = 0; i < 3; i++) a[i] = read16() / 256.0 * 9.81;
  return a[0] != 0 || a[1] != 0 || a[2] != 0;
}

// Car must stand still at power-on: the resting reading is the tilt/gravity offset.
void calibrateAdxl() {
  adxlReady = startAdxl();
  if (!adxlReady) {
    Serial.println("ADXL345: NOT FOUND. Check SDA D3, SCL D4, 3V3, GND, CS to 3V3");
    return;
  }
  int good = 0;
  float a[3];
  for (int n = 0; n < 20; n++) {
    if (readAdxl(a)) {
      for (int i = 0; i < 3; i++) restAcc[i] += a[i];
      good++;
    }
    delay(20);
  }
  if (good) for (int i = 0; i < 3; i++) restAcc[i] /= good;
  Serial.printf("ADXL345: OK, resting %.2f %.2f %.2f\n", restAcc[0], restAcc[1], restAcc[2]);
}

void updateAdxl() {
  if (!adxlReady) {
    adxlReady = startAdxl();
    return;
  }
  if (!readAdxl(acc)) adxlReady = false;
}

// ---------- Driving: slow down smoothly, stop at once ----------

bool cloudFresh() {
  return mqtt.connected() && cloudSeen && millis() - cloudAt < CMD_FRESH_MS;
}

int localLevel() {
  if (distanceCm == NO_SENSOR || distanceCm <= STOP_CM) return STOPPED;
  if (distanceCm <= SLOW_CM) return SLOW;
  return RUNNING;
}

void drive() {
  int wanted = min(localLevel(), cloudFresh() ? cloudLevel : (int)STOPPED);

  if (wanted <= level) {
    level = wanted;
    clearCount = 0;
  } else if (++clearCount >= 5) {
    level = wanted;
    clearCount = 0;
  }

  int target = level == RUNNING ? RUN_SPEED : level == SLOW ? SLOW_SPEED : 0;
  int next = target;
  if (target > 0 && speedNow > target) {
    next = max(speedNow - 15, target);
  } else if (target > 0 && speedNow < target) {
    next = min(max(speedNow + 15, SLOW_SPEED), target);
  }
  setMotors(next);

  if (distanceCm == NO_SENSOR) led(0, 0, 1);
  else if (!cloudFresh()) led(1, 0, 1);
  else led(level != RUNNING, level != STOPPED, 0);
}

// ---------- AWS ----------

void onMessage(char *topic, byte *payload, unsigned int length) {
  if (strcmp(topic, CMD_TOPIC) != 0) return;
  char msg[320];
  unsigned int n = min(length, (unsigned int)sizeof(msg) - 1);
  memcpy(msg, payload, n);
  msg[n] = 0;
  int cmd = -1;
  if (strstr(msg, "\"action\":\"STOP\"")) cmd = STOPPED;
  else if (strstr(msg, "\"action\":\"SLOW\"")) cmd = SLOW;
  else if (strstr(msg, "\"action\":\"RUN\"")) cmd = RUNNING;
  if (cmd < 0) return;
  if (!cloudSeen || cmd != cloudLevel) Serial.printf("AWS command: %s\n", LEVEL_NAMES[cmd]);
  cloudLevel = cmd;
  cloudAt = millis();
  cloudSeen = true;
}

bool timeReady() { return time(nullptr) > 1700000000; }

void updateNetwork() {
  static bool wifiWas = false;
  bool up = WiFi.status() == WL_CONNECTED;
  if (up != wifiWas) {
    wifiWas = up;
    if (up) {
      Serial.printf("Wi-Fi: CONNECTED, IP %s, signal %d dBm\n", WiFi.localIP().toString().c_str(), WiFi.RSSI());
      configTime(0, 0, "pool.ntp.org", "time.google.com");
    } else {
      Serial.println("Wi-Fi: not connected");
    }
  }
  if (!up || !timeReady() || mqtt.connected() || millis() - lastTry < 5000) return;

  lastTry = millis();
  setMotors(0);
  level = STOPPED;
  led(1, 0, 1);
  Serial.printf("AWS: connecting to %s:%d as %s, free memory %u\n", AWS_ENDPOINT, AWS_PORT, CLIENT_ID, ESP.getFreeHeap());
  net.setX509Time(time(nullptr));
  if (mqtt.connect(CLIENT_ID)) {
    mqtt.subscribe(CMD_TOPIC, 1);
    Serial.println("AWS: CONNECTED, waiting for commands");
  } else {
    char err[80] = "";
    net.getLastSSLError(err, sizeof(err));
    Serial.printf("AWS: FAILED (state %d) %s. Check the certificate is Active with chakraview-policy, and the network allows port 8883.\n", mqtt.state(), err);
  }
}

void publishTelemetry() {
  if (!mqtt.connected() || !timeReady()) return;
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  char dist[16];
  if (distanceCm == NO_SENSOR) strcpy(dist, "null");
  else if (distanceCm == OUT_OF_RANGE) strcpy(dist, "4.0");
  else snprintf(dist, sizeof(dist), "%.2f", max(distanceCm / 100.0, 0.02));
  char buf[220];
  int n;
  if (adxlReady) {
    n = snprintf(buf, sizeof(buf), "{\"timestamp\":%lu%03lu,\"ax\":%.2f,\"ay\":%.2f,\"az\":%.2f,\"ultrasonic_distance\":%s,\"motor_pwm\":%d}",
                 (unsigned long)tv.tv_sec, (unsigned long)(tv.tv_usec / 1000), acc[0] - restAcc[0], acc[1] - restAcc[1], acc[2], dist, speedNow);
  } else {
    n = snprintf(buf, sizeof(buf), "{\"timestamp\":%lu%03lu,\"ax\":null,\"ay\":null,\"az\":null,\"ultrasonic_distance\":%s,\"motor_pwm\":%d}",
                 (unsigned long)tv.tv_sec, (unsigned long)(tv.tv_usec / 1000), dist, speedNow);
  }
  if (mqtt.publish(DATA_TOPIC, (const uint8_t *)buf, n)) sentCount++;
}

void printStatus() {
  const char *cloud = !mqtt.connected() ? "AWS DOWN" : !cloudSeen ? "no command yet" : cloudFresh() ? LEVEL_NAMES[cloudLevel] : "command too old";
  char dist[20];
  if (distanceCm == NO_SENSOR) strcpy(dist, "no distance");
  else if (distanceCm == OUT_OF_RANGE) strcpy(dist, ">4 m");
  else snprintf(dist, sizeof(dist), "%.1f cm", distanceCm);
  Serial.printf("%s | speed %d | %s | cloud %s | acc %s | sent %lu\n", LEVEL_NAMES[level], speedNow, dist, cloud,
                adxlReady ? "OK" : "LOST", sentCount);
}

// ---------- Main ----------

void setup() {
  Serial.begin(115200, SERIAL_8N1, SERIAL_TX_ONLY);  // frees RX for the motors
  digitalWrite(MOTOR, HIGH);
  pinMode(MOTOR, OUTPUT);
  digitalWrite(MOTOR, HIGH);
  analogWriteRange(255);
  analogWriteFreq(1000);

  pinMode(LED_R, OUTPUT);
  pinMode(LED_G, OUTPUT);
  pinMode(LED_B, OUTPUT);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  digitalWrite(TRIG, LOW);
  led(1, 0, 0);

  delay(300);
  Serial.println("\n=== CHAKRAVIEW vehicle unit ===");
  Wire.begin(SDA_PIN, SCL_PIN);
  calibrateAdxl();
  attachInterrupt(digitalPinToInterrupt(ECHO), onEcho, CHANGE);

  caCert = new BearSSL::X509List(AWS_ROOT_CA);
  deviceCert = new BearSSL::X509List(AWS_CERT);
  deviceKey = new BearSSL::PrivateKey(AWS_PRIVATE_KEY);
  net.setTrustAnchors(caCert);
  net.setClientRSACert(deviceCert, deviceKey);
  mqtt.setServer(AWS_ENDPOINT, AWS_PORT);
  mqtt.setCallback(onMessage);
  mqtt.setBufferSize(512);

  if (strncmp(WIFI_SSID, "YOUR_", 5) == 0) {
    Serial.println("STOP: fill in the Wi-Fi name and password in secrets.h. The car stays stopped.");
  } else {
    Serial.printf("Wi-Fi: connecting to %s\n", WIFI_SSID);
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
  }
}

void loop() {
  updateNetwork();
  mqtt.loop();

  if (millis() - lastPing >= 100) {
    readPing();
    updateAdxl();
    drive();
    sendPing();
    lastPing = millis();
  }
  if (millis() - lastSend >= SEND_MS) {
    lastSend = millis();
    publishTelemetry();
    printStatus();
  }
}
