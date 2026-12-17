// CHAKRAVIEW vehicle unit - FULL TEST
// Board: NodeMCU 1.0 (ESP-12E Module). KEEP THE WHEELS OFF THE GROUND.
// Uploading: 9V off, L298N +5V wire out.
// Testing:   USB in, L298N +5V wire out, 9V on.

#include <Wire.h>
#include <ESP8266WiFi.h>
#include <SoftwareSerial.h>

const int LED_R = D0;
const int LED_G = D7;
const int LED_B = D8;
const int MOTOR = 3;  // RX pin to L298N IN2 and IN4. HIGH = stop, LOW = run
const int TRIG = D1;
const int ECHO = D2;
const int SDA_PIN = D3;
const int SCL_PIN = D4;
const int BT_RX = D5;  // from HC-05 TXD
const int BT_TX = D6;  // to HC-05 RXD

const float STOP_CM = 20;
const float SLOW_CM = 50;
const int RUN_SPEED = 220;   // 0 to 255
const int SLOW_SPEED = 130;  // must be higher than the speed where the wheels start

const float NO_SENSOR = -1;
const float OUT_OF_RANGE = 999;

enum { STOPPED, SLOW, RUNNING };
enum { T_ADXL, T_GRAVITY, T_SONAR, T_RAMP, T_RUN, T_SLOW, T_STOP, T_AGAIN, T_TILT, T_PHONE, T_FAULT, TESTS };

const char *const TEST_NAMES[TESTS] = {
  "ADXL345 replies",
  "ADXL345 reads gravity",
  "HC-SR04 replies",
  "Motor ramp finished (did both wheels turn?)",
  "RUN: keep the front clear",
  "SLOW: hold your hand at 30 to 40 cm",
  "STOP: move your hand closer than 20 cm",
  "RUN AGAIN: take your hand away",
  "TILT: tilt the ADXL345",
  "PHONE: send any letter over Bluetooth",
  "FAULT: pull the ECHO wire while the wheels run"
};

SoftwareSerial bt(BT_RX, BT_TX);

volatile unsigned long echoStart = 0;
volatile unsigned long echoUs = 0;
volatile bool echoHigh = false;
volatile bool echoDone = false;

bool passed[TESTS];
bool allDone = false;
bool live = false;
bool autoMode = true;

float distanceCm = NO_SENSOR;
int missed = 0;
int stuckHigh = 0;
int level = STOPPED;
int clearCount = 0;
int speedNow = 0;

int adxlAddress = 0x53;
bool adxlReady = false;
float restAcc[3] = {0, 0, 0};
int tiltCount = 0;

unsigned long lastPing = 0;
unsigned long lastReport = 0;
unsigned long lastTodo = 0;

// ---------- Output ----------

void say(const char *text) {
  Serial.println(text);
  bt.println(text);
}

void pass(int test) {
  if (passed[test]) return;
  passed[test] = true;
  char line[90];
  snprintf(line, sizeof(line), "*** PASS  %s", TEST_NAMES[test]);
  say(line);
}

void fail(int test, const char *hint) {
  char line[140];
  snprintf(line, sizeof(line), "!!! FAIL  %s. %s", TEST_NAMES[test], hint);
  say(line);
}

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

// ---------- Live driving: slow down smoothly, stop at once ----------

void drive() {
  int wanted = RUNNING;
  if (!autoMode || distanceCm == NO_SENSOR || distanceCm <= STOP_CM) wanted = STOPPED;
  else if (distanceCm <= SLOW_CM) wanted = SLOW;

  if (wanted <= level) {
    level = wanted;
    clearCount = 0;
  } else if (++clearCount >= 5) {
    level = wanted;
    clearCount = 0;
  }

  int before = speedNow;
  int target = level == RUNNING ? RUN_SPEED : level == SLOW ? SLOW_SPEED : 0;
  int next = target;
  if (target > 0 && before > target) {
    next = before - 15;
    if (next < target) next = target;
  } else if (target > 0 && before < target) {
    next = before + 15;
    if (next < SLOW_SPEED) next = SLOW_SPEED;
    if (next > target) next = target;
  }
  setMotors(next);

  if (autoMode) {
    if (distanceCm == NO_SENSOR) led(0, 0, 1);
    else led(level != RUNNING, level != STOPPED, 0);
  }

  bool justStopped = before > 0 && speedNow == 0 && autoMode;
  if (level == RUNNING && speedNow == RUN_SPEED) {
    pass(T_RUN);
    if (passed[T_STOP]) pass(T_AGAIN);
  }
  if (level == SLOW && speedNow == SLOW_SPEED) pass(T_SLOW);
  if (justStopped && distanceCm == NO_SENSOR) pass(T_FAULT);
  else if (justStopped) pass(T_STOP);
}

// ---------- Phone commands ----------

void handleCommand(char c) {
  if (!isalpha(c)) return;
  pass(T_PHONE);
  c = toupper(c);
  if (c == 'S') {
    autoMode = false;
    level = STOPPED;
    setMotors(0);
    led(1, 0, 0);
    say("> stopped, send A to continue or T to restart the test");
  } else if (c == 'A') {
    autoMode = true;
    say("> auto");
  } else if (c == 'T') {
    setMotors(0);
    say("> restarting test");
    delay(200);
    ESP.restart();
  }
}

// ---------- Background work ----------

void service() {
  while (bt.available()) handleCommand(bt.read());
  if (millis() - lastPing >= 100) {
    readPing();
    if (live) drive();
    sendPing();
    lastPing = millis();
  }
}

void waitMs(unsigned long ms) {
  unsigned long start = millis();
  while (millis() - start < ms) {
    service();
    delay(1);
  }
}

// ---------- Automatic tests ----------

void testLed() {
  say("");
  say("1. LED: watch for red, green, blue, yellow");
  led(1, 0, 0); waitMs(800);
  led(0, 1, 0); waitMs(800);
  led(0, 0, 1); waitMs(800);
  led(1, 1, 0); waitMs(800);
  led(0, 0, 0);
}

void testAdxl() {
  say("2. ADXL345: keep it still");
  adxlReady = startAdxl();
  if (!adxlReady) {
    fail(T_ADXL, "Check SDA D3, SCL D4, 3V3, GND, CS to 3V3");
    return;
  }
  pass(T_ADXL);
  waitMs(100);

  int good = 0;
  float a[3];
  for (int n = 0; n < 10; n++) {
    if (readAdxl(a)) {
      for (int i = 0; i < 3; i++) restAcc[i] += a[i];
      good++;
    }
    waitMs(50);
  }
  if (good == 0) {
    fail(T_GRAVITY, "No readings, check for loose wires");
    return;
  }
  for (int i = 0; i < 3; i++) restAcc[i] /= good;
  float total = sqrt(restAcc[0] * restAcc[0] + restAcc[1] * restAcc[1] + restAcc[2] * restAcc[2]);
  char line[60];
  snprintf(line, sizeof(line), "   total %.1f, should be about 9.8", total);
  say(line);
  if (total > 8 && total < 11.6) pass(T_GRAVITY);
  else fail(T_GRAVITY, "Keep it still and send T to retry");
}

void testSonar() {
  say("3. HC-SR04");
  waitMs(1500);
  if (distanceCm == NO_SENSOR) {
    fail(T_SONAR, "Check TRIG D1, ECHO to R1 to D2, 5V, GND");
    return;
  }
  char line[60];
  if (distanceCm == OUT_OF_RANGE) snprintf(line, sizeof(line), "   nothing within 4 m");
  else snprintf(line, sizeof(line), "   distance %.1f cm", distanceCm);
  say(line);
  pass(T_SONAR);
}

bool motorsAllowed() {
  return autoMode && distanceCm != NO_SENSOR && distanceCm > STOP_CM;
}

bool hold(unsigned long ms) {
  unsigned long start = millis();
  while (millis() - start < ms) {
    service();
    if (!motorsAllowed()) {
      setMotors(0);
      return false;
    }
    delay(1);
  }
  return true;
}

bool rampTo(int target, unsigned long stepMs) {
  while (speedNow != target) {
    int next = speedNow < target ? speedNow + 10 : speedNow - 10;
    if (abs(target - speedNow) < 10) next = target;
    setMotors(next);
    char line[30];
    snprintf(line, sizeof(line), "   speed %d", speedNow);
    say(line);
    if (!hold(stepMs)) return false;
  }
  return true;
}

void testMotors() {
  say("4. MOTORS start in 5 seconds. WHEELS OFF THE GROUND, 9V ON");
  for (int i = 0; i < 5; i++) {
    led(1, 0, 0); waitMs(500);
    led(0, 0, 0); waitMs(500);
  }
  if (!motorsAllowed()) {
    fail(T_RAMP, "Skipped: sensor fault, object within 20 cm, or S was sent");
    return;
  }
  led(0, 1, 0);
  say("   Speeding up. Note the speed where BOTH wheels start turning");
  bool ok = rampTo(RUN_SPEED, 400) && hold(2000);
  if (ok) {
    say("   Slowing down");
    led(1, 1, 0);
    ok = rampTo(SLOW_SPEED, 200) && hold(2000);
  }
  if (ok) {
    say("   Slowing to a stop");
    ok = rampTo(0, 200);
  }
  setMotors(0);
  led(1, 0, 0);
  if (ok) pass(T_RAMP);
  else fail(T_RAMP, "Stopped early: sensor fault, object within 20 cm, or S was sent");
}

// ---------- Live checklist ----------

void showTodo() {
  int left = 0;
  for (int i = 0; i < TESTS; i++) if (!passed[i]) left++;
  if (left == 0) {
    allDone = true;
    say("=== ALL TESTS PASSED ===");
    return;
  }
  say("--- STILL TO DO ---");
  for (int i = 0; i < TESTS; i++) {
    if (!passed[i]) say(TEST_NAMES[i]);
  }
  say("-------------------");
}

void report() {
  const char *state = "RUN";
  if (!autoMode) state = "MANUAL STOP";
  else if (distanceCm == NO_SENSOR) state = "FAULT STOP";
  else if (level == STOPPED) state = "STOP";
  else if (level == SLOW) state = "SLOW";

  char dist[20];
  if (distanceCm == NO_SENSOR) snprintf(dist, sizeof(dist), "no distance");
  else if (distanceCm == OUT_OF_RANGE) snprintf(dist, sizeof(dist), ">4 m");
  else snprintf(dist, sizeof(dist), "%.1f cm", distanceCm);

  char acc[48];
  float a[3];
  if (!adxlReady) {
    adxlReady = startAdxl();
    snprintf(acc, sizeof(acc), "no ADXL345");
  } else if (readAdxl(a)) {
    snprintf(acc, sizeof(acc), "acc %.1f %.1f %.1f", a[0], a[1], a[2]);
    bool moved = false;
    for (int i = 0; i < 3; i++) if (fabs(a[i] - restAcc[i]) > 4) moved = true;
    tiltCount = moved ? tiltCount + 1 : 0;
    if (tiltCount >= 2 && passed[T_GRAVITY]) pass(T_TILT);
  } else {
    adxlReady = false;
    snprintf(acc, sizeof(acc), "ADXL345 lost");
  }

  char line[110];
  snprintf(line, sizeof(line), "%s | speed %d | %s | %s", state, speedNow, dist, acc);
  say(line);
}

// ---------- Main ----------

void setup() {
  WiFi.mode(WIFI_OFF);
  Serial.begin(9600, SERIAL_8N1, SERIAL_TX_ONLY);  // frees RX for the motors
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
  led(0, 0, 0);

  bt.begin(9600);
  Wire.begin(SDA_PIN, SCL_PIN);
  attachInterrupt(digitalPinToInterrupt(ECHO), onEcho, CHANGE);

  say("");
  say("=== CHAKRAVIEW FULL TEST ===");
  testLed();
  testAdxl();
  testSonar();
  testMotors();

  say("5. LIVE TEST: do the steps below in any order");
  showTodo();
  lastTodo = millis();
  live = true;
}

void loop() {
  service();

  if (millis() - lastReport >= 500) {
    lastReport = millis();
    report();
  }
  if (!allDone && millis() - lastTodo >= 10000) {
    lastTodo = millis();
    showTodo();
  }
}
