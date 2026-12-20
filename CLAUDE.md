# CHAKRAVIEW – project context

This file supersedes `~/Downloads/CLAUDE.md`, which describes an older design (TF-Luna LiDAR, SAFE/WARN/DANGER states,
`status`/`event` topics, RDS/Redis). Ignore that file for this repo.

## 1. Project
Worker–vehicle proximity safety system for warehouses. Group 15 "Team Cognix", TCS IAE, Cluster C – Human Robot Collaboration.
Team: Lakshay (cloud + data flow, owns this code), Rishav (cloud + data flow), Sujal (UI/UX), Ranit and Jeet (CAD + MVP circuit).

- Worker **band**: ESP32 + MPU6050 + vibration motor, Bluetooth + Wi-Fi. Firmware (2026-12-17) scans the vehicles' HC-05s with a classic Bluetooth inquiry for `rssi_v1..4`.
- **Vehicle unit** (user, 2026-12-17; `firmware/vehicle_full_test/`): NodeMCU ESP8266 (no Bluetooth) + HC-05 (only so the band
  can measure RSSI; must stay unconnected to stay discoverable) + HC-SR04 (TRIG D1, ECHO D2 via divider; cm, 999 = nothing within
  4 m, -1 = no sensor) + ADXL345 accelerometer only, no gyro (SDA D3, SCL D4, ±16 g) + L298N with ONE PWM pin on RX/GPIO3 to IN2+IN4
  (inverted: analogWrite(255 - speed); Serial is TX-only) + RGB LED D0/D7/D8 + 9 V (6×AA), no battery sensing. Wheels start at
  PWM ~130; `vehicle_unit` uses SLOW 180, RUN 255 (2026-12-20). Test sketch has local rules: STOP < 20 cm, SLOW < 50 cm, no sensor = STOP.
- Band wiring: ESP32 DevKit V1 USB-powered, MPU6050 (SDA D21, SCL D22, AD0 GND), motor via 2N2222 on D26 + 1N4007, LED R D23 / G D19.
- **Cloud backend** decides RUN / SLOW / STOP per vehicle and sends commands back.
- **Dashboard**: live bird's-eye view of vehicles and workers.

Demo requirements: 4 vehicles + 4 workers, only one real hardware set (vehicle-1 + worker-1). No VDA 5050 in the MVP.

**Teacher's rule (review 11 Dec 2026):** CSVs stay on the LOCAL system; a local script sends them row by row at a fixed
interval to AWS IoT Core with timestamps; the cloud processes them; the dashboard shows processed insights. Uploading datasets
to the cloud (S3, console, dashboard upload) is rejected. Processing on EC2 is accepted by the user; DynamoDB is deferred.
300–500 rows per dataset, covering normal / abnormal / boundary / fault cases.

Hard constraints:
- **x,y (decided 2026-12-14):** CSVs now carry dummy floor coordinates (metres) for the bird's-eye factory map, standing in
  for UWB / AMR localisation of the full vision. Sensor data stays: IMU, ultrasonic distance, Bluetooth RSSI, battery, motor PWM.
- AWS region **ap-southeast-2**.

## 2. Architecture
```
LOCAL: ../sender/send.js (client ID CHAKRA_Sender) ──► AWS IoT Core ──► EC2 backend (client ID CHAKRA_Simulator)
       reads ../sender/data/<pack>/*.csv, 0.5 s/step      chakraview/<node-id>/telemetry   engine.js → RUN/SLOW/STOP + band WARN/DANGER
ESP32s later (own certs) ──────────────────────────►                                     publishes chakraview/<vehicle>/cmd
                                                                                         Socket.IO → dashboard
```
- Backend: Node.js CommonJS, Express 5, Socket.IO, mqtt.js v5, csv-parse, multer.
- Frontend: React + Vite + react-router-dom + socket.io-client, plain CSS.
- In production the backend serves `frontend/dist` on the same port.
- Sender and backend use the same certificate with different client IDs (policy allows `client/CHAKRA_*`).
- Mock mode (`MOCK=1`): backend starts a local aedes broker on 1883; `npm run local` in sender publishes there.
- The sender lives in `/Users/lakshay/Downloads/chakraview-v3/sender/`, OUTSIDE this project folder, so it is never zipped to EC2.

## 3. Layout
- `backend/config.json` – all tunables (nodes, thresholds, endpoint, ports, `ml`). Env overrides: `IOT_ENDPOINT`, `PORT`, `MOCK`, `ML_URL`.
- `ml/`: `service.py` (http.server on 127.0.0.1:`ML_PORT` 8001; `GET /health`, `POST /ingest {band_id, samples[]}` → `{predictions}`),
  `fall_inference.py` (user's code, unchanged), `models/fall_model.joblib`, `requirements.txt`. Backend client: `backend/src/fall-model.js`.
- `backend/src/`: `index.js` (Express + Socket.IO, `state` every 250 ms, sender session start/end, stamps `receivedAt`),
  `mqtt.js` (AWS on 443 + ALPN `x-amzn-mqtt-ca`, or local aedes broker in mock), `engine.js` (safety logic, sensor-fault checks,
  interactions, events, stats, `snapshot()`), `routes.js`, `auth.js` (login, see 16).
- `../sender/`: see section 13 (send.js, sim/, packs/, generate-data.js, validate.js, data/<pack>/, certs/).
- `backend/certs/AmazonRootCA1.pem`, `backend/certs/CHAKRA_Simulator/{certificate.pem.crt,private.pem.key}` (never commit/print).
- `frontend/src/`: `pages/` (Dashboard, Overview, Vehicles, Vehicle, Workers, Worker, Incidents, Report, Equipment), `components/`, `context/LiveData.jsx`, `lib/format.js`, `index.css`.
  The backend always serves the frontend (`VITE_API_URL` and CORS were removed with the login). The Simulation page and CSV upload were removed.

## 4. Safety logic (engine.js)
- RSSI (`rssi_v1..4` from band) → which worker is near: `d = 10^((txPower − rssi) / (10 × pathLoss))`, EMA smoothing.
- Ultrasonic → exact distance to whatever is in front.
- LOS: nearest Bluetooth-near worker is in front if `|ultrasonic − rssiEstimate| ≤ losTolerance`.

3 zones (decided with the user 2026-12-11; BYPASS removed):

| Zone key | Colour | Condition | Vehicle | Band (`chakraview/<worker>/cmd`) |
|---|---|---|---|---|
| clear | – | RSSI estimate > `bluetoothRange` (6 m) | RUN | NONE |
| detected | blue | within 6 m | RUN | NONE |
| warning | yellow | distance ≤ warnLimit (incl. red-but-not-in-LOS) | SLOW 50% | WARN |
| danger | red | **LOS (ultrasonic confirms) and ultrasonic ≤ stop limit** | STOP | DANGER |
| obstacle | – | no worker in LOS, ultrasonic ≤ envelope | STOP "Obstacle ahead" | – |
| fail-safe | – | vehicle silent > `offlineAfterSec` (5 s) | STOP | – |

- Envelope (red) = `baseRadius + speed × reactionTime + speed² / (2 × deceleration)`; worker radius = `baseRadius +
  activityRadius[activity]`; stop limit = envelope + worker radius.
- Yellow `warningFor(warnSpeed)` = envelope + speed × `warningTime` (2 s) + `warningGap` (0.5), capped at 6 m; warnLimit = yellow +
  worker radius. `warnSpeed` is frozen (max) while the command isn't RUN, so the ring doesn't shrink when slowing (anti-flicker).
- Generator vehicles follow the same rules on true positions (cruise 1.2 m/s, slow 0.6).
- Events: stop (near-miss), slow (once per interaction), obstacle, resume ("moving again" after STOP), vehicle-battery
  (< `vehicle.lowBattery` 10%, danger). Interactions open at warning. Worker view has `alert`, `alertReason`, `alertVehicleId`.
- Dashboard: `AlertPopup` (global, in App) pops a modal + beep for event types fall / sos / vehicle-battery that arrive after
  page load (key = id+at, since ids restart each sender run); SOS replaces the same worker's fall item; live status per item.
  `Vibration` badge (WARN = buzz bursts, DANGER = continuous shake + ripple) in worker list/page; radar worker dots get a ripple
  ring + shake when that worker's band vibrates because of this vehicle. Animations off under prefers-reduced-motion.
- Data: vehicle-1 battery starts 12.892 → exactly 10% at 120 s.
- Downgrades (vehicle command and band alert) wait `commandHoldSec` (1.25 s, counted from the last stronger demand – see 13); upgrades immediate. Echo of `cmd` measures response time.
- Hardware and simulated nodes only pair with their own `source`.
- Activity from band |a| std over the last 100 samples (2 s @ 50 Hz; `walkStd` 0.5, `runStd` 3.5).
- AI fall (see 9b): candidate when model score ≥ `ml.threshold` (0.2) for exactly `ml.windows` (2) windows in a row (rising edge,
  so a long high-score run like jogging arms only once), outside `ml.cooldownSec` after a recovery; confirmed if the last
  `fallStillSec` (2 s) of |a| has std < walkStd within `fallConfirmSec` (3 s), else dropped. Backup when the ML service is down:
  peak ≥ `fallThreshold` 30 m/s², same confirmation. Then still `sosAfterSec` 10 s → SOS; moving ≥ `recoverMoveSec` 1 s after
  `recoverGraceSec` 3 s → "is moving again". Low band battery < 20%.
- Interactions open when a pair leaves clear, close after `clearHoldSec` (2 s) clear; < 1 s not kept.
- Engine time = arrival time (`receivedAt`) for all nodes; the CSV `timestamp` is kept in the reading.
- Vehicle speed is ESTIMATED in engine.js (`estimateSpeed`): prev + ax·dt, blended (`speedBlend`) towards
  `motor_pwm/255 × pwmMaxSpeed`; 0 when pwm = 0 and |ax| < `stillAccel` (hardware: pwm = 0 is enough, 2026-12-20). Generator's PWM = target speed (actual speed lags).
  Tested vs hidden true speed: mean error ≈ 0.08 m/s, max ≈ 0.5 m/s (overestimates while accelerating).
- Fail-safe/offline check runs on arrival time; for simulated nodes only while a sender session is active.
- Sensor faults: required fields missing, non-numeric or outside `config.limits` → `fault` event, value treated as null;
  a vehicle with any fault is at least SLOW. Fall clears the motion window (so the spike doesn't count as movement).

## 5. Contracts
- CSV / hardware JSON fields – vehicle: `timestamp, x, y, heading, ax, ay, az, gx, gy, gz, ultrasonic_distance, motor_pwm, battery`
  (no `speed`); band: `timestamp, x, y, ax, ay, az, gx, gy, gz, battery, rssi_v1..rssi_v4` (x,y map only, optional). Units m/s, m/s², rad/s, m, %, dBm. `-100`/empty = out of range.
  Band `ax..gz` are PACKED: 25 readings at 50 Hz per 0.5 s row (space-separated in CSV, JSON arrays in MQTT). Sample i gets
  `sequence_id = round(t0/20)+i`, `timestamp_ms = t0 + 20i` (t0 = row timestamp). Engine keeps the last value in `reading` + `imu_samples`.
- MQTT: `chakraview/<node-id>/telemetry` (node → cloud, CSV fields + `nodeId, seq`);
  `chakraview/sender/session` (`{event:"start",pack,steps,intervalSec,speed}` resets the engine / `{event:"end"}`);
  `chakraview/<vehicle-id>/cmd` (`vehicleId, action, speedLimit, reason, envelope, t, triggerSentAt`). `nodeId` falls back to topic.
- Node IDs `vehicle-1..4`, `worker-1..4`; all `source: "simulated"` now (set vehicle-1/worker-1 to `hardware` when ESP32s join).
- REST `/api`: `GET /health`.
- Socket.IO `state` (250 ms): `vehicles, workers, interactions{active,history}, events, stats, feed, nodes, settings`
  (`feed` = `{active, startedAt, endedAt, steps, intervalSec, received}`; nodes/workers carry `faults`).

## 6. Dashboard design
Minimalist light UI: white cards, hairline borders, soft tinted badges (red stop/danger, amber slow/warning, green run,
blue vehicle, purple worker). Home (2026-12-14: radar grid replaced by the factory map, see 13; radar now on the vehicle page): SOS banner, stat tiles, radar cards with blue Bluetooth
ring + dashed blue link lines to connected bands, yellow warning ring, red stop ring (LOS worker straight ahead, others at
fixed angles, "direction approximate"), live interactions, worker list (Vibrating badge), events. Vehicle page with
red/yellow/blue zone bar + formulas + sparklines. Worker page shows vibration state.
Worker page. Header pills: cloud connection, "Receiving sensor data". No Simulation page (removed). Rejected: 4×4 distance matrix.
**UI revamp (user, 2026-12-16, branch `ui-revamp`, uncommitted): "minimal, a million-dollar product, no AI slop". Left sidebar (`Sidebar.jsx`, Monitor / Fleet & people / Operations, footer = one Online/Offline line (socket + AWS IoT together, never name AWS there) + account, user 2026-12-21) replaces the header; landing `/` = `Dashboard.jsx` (KPI strip, incident chart, fleet + workforce rows with battery `Meter`, needs action, recent activity); the animated map lives only on `/overview` (`Overview.jsx`, was Home). Restrained light theme, colour only for status. Sidebar collapses to a 64 px icon rail (toggle button, `[` shortcut, saved in localStorage, hover labels). Dashboard + Report chart = `TimelineChart.jsx`: stacked bars of near-misses / slowdowns / falls per `report.bucketSec` (merged to ≤ 30 bars), fixed axis of ≥ 20 slots that fills as the shift runs, legend with totals, per-bar hover (user found the earlier line + lanes chart hard to read, 2026-12-16). Shift times use `stats.startT` / `stats.elapsed` / `e.t` (scenario seconds), never wall clock. Incidents table is paginated (`Pager.jsx`, 10/25/50 rows, filter chips with counts). Micro-animations: staggered rise, count-up stats, badge pop on change, list slide-in, line draw, bar/meter width transitions, skeleton loader; all off under prefers-reduced-motion. This supersedes the 2026-12-13 "keep this look, no sidebar" rule.**
Plant-manager pages (2026-12-13), nav links in the header: Overview (`/`, + safety score tile + "Needs action" card),
Vehicles (`/vehicles` fleet table), Workers (`/workers` workforce table), Incidents (`/incidents`: type chips, severity and
node selects, CSV export), Shift report (`/report`: score, timeline stacked bars, by vehicle / by worker, print),
Equipment (`/equipment`: devices online, battery, health). **Only show what a plant manager needs (user, 2026-12-13):**
no technical details (no broker/client ID, AI model internals/score, formulas, raw readings, message counts, pairs,
response ms). Header shows one pill "Connected to AWS IoT Core" (pulsing dot; "local test broker" in mock) + "Shift running".
Event texts are plain language ("Worker 3 has fallen", "Vehicle 2: distance sensor not working"); sensor fields map to
parts via `partName` in engine.js; views carry `problems` (part names).
Engine computes per shift: vehicle `stateTime{RUN,SLOW,STOP}`, `distance`, `nearMisses`, `slowdowns`, `faultCount`,
`messages`, `batteryEtaMin`; worker `activityTime`, `exposure{warning,danger}`, `alertsReceived`, `nearMisses`, `falls`,
`sosCount`, `batteryEtaMin`; stats `slowdowns, sos, faults, score, timeline` (per `report.bucketSec`).
Score = 100 − `report.score` weights × (near-misses, falls, SOS); good ≥ `scoreGood` 80, fair ≥ `scoreFair` 50.
Chart palette validated with the dataviz validator (danger/warning/worker pass CVD; amber needs legend + tooltip + tables).

## 7. Conventions
- Keep code simple, **no extra comments**, clean structure.
- Backend Node.js CommonJS; frontend React + Vite, plain CSS; stay consistent with existing UI.
- All thresholds in `backend/config.json`.
- Never commit or print certificates/private keys.

## 8. AWS state
- IoT endpoint `a24gh9u8593c5l-ats.iot.ap-southeast-2.amazonaws.com`. Things `CHAKRA_Vehicle_1..4`, `CHAKRA_Worker_1..4`, `CHAKRA_Simulator`.
- Policy `chakraview-policy` (v3): Connect `*`; Publish/Receive `topic/chakraview/*` + shadow; Subscribe `topicfilter/chakraview/*` + shadow.
- Cert files in `backend/certs/CHAKRA_Simulator/` are certificate **`3ecb0375…`** (checked 2026-12-10; key matches cert,
  valid to 2049). It must be Active, attached to `chakraview-policy`, and ideally attached to Thing `CHAKRA_Simulator`.
- IoT CloudWatch logging ON (Info, `AWSIotLogsV2`) – turn off after debugging.
- DynamoDB `chakraview_telemetry` (`nodeId` S + `sentAt` N) + IoT Rule `SELECT * FROM 'chakraview/+/telemetry'` – planned.

## 9. Status
- Sender → local broker → backend → dashboard tested end to end (2026-12-10). Since 2026-12-14 scenarios are packs, see 13.
- Not yet tested: sender → real AWS IoT Core from the lab network (proxy risk), and redeploy of the new backend to EC2.
- **Solved (2026-12-10):** the AWS IoT connection failures were caused by the lab proxy/network, not the certificate.
  The backend on EC2 connects to AWS IoT fine. Old symptoms for reference: laptop couldn't connect to AWS IoT (8883 → ETIMEDOUT; 443+ALPN → ECONNRESET, also on phone hotspot;
  company laptop, possible Zscaler/VPN; lab forces a proxy, GitHub blocked). Decisive test: run on EC2.
- **EC2 deployed (2026-12-10):** the whole project folder (frontend + backend) was zipped, uploaded to a private S3 bucket and
  pulled onto the EC2 instance (Ubuntu 24.04, ap-southeast-2, **8 GB memory**, SG 22 + 80, accessed via EC2 Instance Connect). Node 22, frontend
  built, backend run with pm2 on `PORT=80`; dashboard served at `http://<EC2-public-IP>`.
- Deploy via GitHub (2026-12-13): local git repo (`main`) → private GitHub repo → EC2 `~/chakraview-v3` pulls with a read-only
  deploy key; `./deploy.sh` on EC2 = git pull, npm install, frontend build, uv venv, `pm2 restart chakraview-ml chakraview`.
  Certs are gitignored (only AmazonRootCA1.pem is committed); EC2 keeps its own copy. GitHub is blocked in the lab network,
  so push from home/hotspot (fallback: old zip → S3 route).
- Only one process may use client ID `CHAKRA_Simulator` at a time – don't run the backend on the laptop (non-mock) while EC2 runs.

## 9b. AI fall-detection model (done 2026-12-11)
- User's model (trained elsewhere, folder `CHAKRAVIEW_trained_models (1)`): RandomForest, 6-axis, **50 Hz**, window 150, hop 25,
  threshold 0.2, sklearn 1.6.1, WEDA-FALL with test subjects U05, U08, U11, U27, U28. User chose 0.2 × 2 windows.
- A 5 Hz variant (5 Hz data linearly upsampled to 50 Hz, threshold 0.25) was tested and REJECTED: event recall 77% vs 100%,
  4 false falls on our data vs 0. Keep the 50 Hz model.
- Packed rows keep 300–500 rows/CSV without retraining. Worker CSVs use real WEDA-FALL test-subject clips (walk D01, jog D02
  active parts only, table D09, falls F01/F03), crossfaded.
- Raw 0.2×2 gave false falls (jogging, table hit, walk→stop) → added stillness confirmation (1–1.5 s still windows were not enough).
- Live end-to-end result (sender → broker → backend → ML): falls worker-3 @60 s (SOS 70, moving 73) and worker-1 @180 s
  (moving 183.5), 0 false falls, all other scenarios fire.
- Dashboard: header pill "AI fall model · online/offline", worker page "AI fall score" tile + sparkline with threshold line.
- EC2 runs Ubuntu 26.04 "resolute" with Python 3.14: pandas 2.2.3 / sklearn 1.6.1 have no cp314 wheels and there is no compiler →
  use `uv venv --python 3.13 ml/.venv` + `uv pip install --python ml/.venv/bin/python -r ml/requirements.txt` (model trained on 3.13.18);
  `pm2 start ml/service.py --name chakraview-ml --interpreter ~/chakraview-v3/ml/.venv/bin/python`.

## 10. Hardware (later)
Each ESP32 has its own cert, client ID = Thing name, same policy. Band: MPU6050 ±16 g / ±2000 °/s at 50 Hz, m/s² + rad/s,
25 readings per axis per 0.5 s message. Publish JSON with CSV field names to
`chakraview/vehicle-1/telemetry` / `chakraview/worker-1/telemetry`; vehicle subscribes to `chakraview/vehicle-1/cmd`.
`speed_estimator.ino` sketch exists (untested); wheel encoder (LM393) recommended.

## 11. Security to-dos
- Simulator private key was shared in a chat → deactivate and rotate the cert before the final demo.
- Delete the project zip from S3 after EC2 setup. Turn off IoT CloudWatch logging. Narrow `iot:Connect` to `client/CHAKRA_*`.

## 12. Next steps
1. ~~EC2 deploy + AWS connection~~ done. 2. Delete S3 zip, turn off IoT CloudWatch logging. 3. DynamoDB + IoT Rule (+ history view). 4. Rotate cert. 5. Connect real ESP32s. 6. Elastic IP, GitHub.

## 13. Factory map, scenario packs, new rules (2026-12-14/15)

### Goal (user)
Overview is a bird's-eye view of the factory with 4 vehicles + 4 workers, and vehicle and worker behaviour must be
CONSISTENT with what the dashboard decides (a vehicle the dashboard stops really stops in the data; workers react to their
band). x,y are only for drawing the map; safety decisions still use only Bluetooth RSSI + ultrasonic (+ IMU for falls).

### Floor (`backend/config.json` → `floor`, sent to the dashboard as `settings.floor`)
40 × 26 m, origin top-left, y down. Walkway y 0–3, Charging [34,0,6,3], Loading dock y 23–26.
Racks [8,3,24,2], [8,8,24,2], [8,13,24,2], [8,18,24,2]. Aisle centre lines A 6.5, B 11.5, C 16.5, D 21.5.
Rack-face picking spots: A 5.4/7.6, B 10.4/12.6, C 15.4/17.6, D 20.4/22.6. Vehicles shuttle x 7 ↔ 33 in their own aisle
(vehicle-1 A … vehicle-4 D), U-turn = 2 ticks of +90°. Pedestrian lanes x 1.2 and 38.8, walkway y 1.5, dock y 24.8,
charger (37, 1.5). heading in degrees: 0 = +x, 90 = +y (down).

### CSV columns (now)
- Vehicle: `timestamp,x,y,heading,ax,ay,az,gx,gy,gz,ultrasonic_distance,motor_pwm,battery`
- Worker: `timestamp,x,y,ax,ay,az,gx,gy,gz,battery,rssi_v1,rssi_v2,rssi_v3,rssi_v4` (ax..gz = 25 packed samples at 50 Hz)
- Engine stores `pos {x,y,heading}` per node (`position(msg)`); missing x,y → node simply not drawn on the map.

### Sender folder (`/Users/lakshay/Downloads/chakraview-v3/sender/`, NOT in git, never on EC2)
- `send.js`: `npm run local -- <pack>` (local broker) / `npm start -- <pack>` (AWS IoT Core). Pack = first positional
  arg or `--pack`, default `normal`; reads `data/<pack>/*.csv`. Flags: `--local --url <mqtt url> --interval --loop
  --nodes --speed N`. Session start message carries `pack` and `speed`.
- `--speed N` (added 2026-12-15): sends N× faster; backend `index.js` scales its clock (`simNow()`: `receivedAt` and
  `checkHealth` use scenario time) during the session so hold timers/hysteresis stay correct. Verified: `normal` at 2× gives
  the same 11 events at the same scenario times. Above ~3× map motion looks jumpy (CSS transitions are 0.5 s).
- `lib/rows.js` (`loadTicks`, `toMessage`), `lib/backend.js` (requires `../chakraview-v3/backend/src/{config,engine,
  fall-model}`, `T0` = 2026-12-14 10:00:00, `stamp`).
- `sim/world.js` – closed-loop factory simulation, 0.5 s ticks:
  - Vehicles: cruise 1.2 m/s, obey the engine's command on the next tick (SLOW 50%, STOP decel 2.6, normal decel 1.0,
    accel 0.8, `sudden` 2.4). Plan events `{at, cruise, sudden}`, `{at, park}`, `{at, charge}`; `faults` (`set` fields /
    `drop` = silent → on-device fail-safe STOP).
  - Workers: plan steps walk, run (3 m/s), wait, until, do (activity clip), fall, stepIn, lead, standAhead, approach, follow,
    afterPass, waitAlert, bandDies. Focused steps (fall, do, bandDies, stepIn, lead, approach, standAhead, follow,
    waitAlert, afterPass) don't react to alerts. Otherwise after ≥1 s of band alert, a worker in the vehicle corridor
    (ahead > −0.5 m, |lateral| < 1.0 m) steps aside to 1.35 m; leaves when alert NONE ≥1 s or the vehicle is yielding.
    `ignore: [[from,to]]` disables reactions. Runs slow to walking for the last 1.5 m, and the IMU shows walking steps for
    1.5 s after running (no instant 3 m/s → still). `follow` ends when the vehicle starts a U-turn. `lead` triggers only
    when the vehicle is between (within − 3) and within metres behind.
  - RSSI = −59 − 22·log10(d) − 8 dB per rack crossed (Liang–Barsky) + noise ±2.5; lying worker −6 dB; clamp ≥ −100;
    −100 beyond 15 m. Ultrasonic = narrow corridor (lateral ≤ 0.5 + 0.08·ahead + r·0.5), capped at 4 m; fallen workers seen 50%.
- `sim/imu.js` – real WEDA-FALL clips (test subjects U05 U08 U11 U27 U28; D01 walk, D02 run, D04 sit, D06 crouch, D07 stumble,
  D08 jump, D09 table, F01/F03 falls); still periods continue the last wrist orientation.
- `generate-data.js` – runs each pack through the REAL engine + ML service (needs ML running; `ML_URL` env), writes
  `data/<pack>/<node>.csv` (401 rows, 200 s). `--events` prints the event timeline; positional args pick packs.
- `validate.js` – replays packs through engine + ML, checks each pack's `expect` list, writes `data/TEST-REPORT.md`.
- `packs/*.js` (+ `checks.js` helpers: event, noEvent, lasts, never, sometime, changes, all, pair). 5 packs:
  - `normal` (seed 101): free running, in range but far, yellow zone (slow), red zone stop at ~65 s + resume, no false falls.
  - `abnormal` (202): sudden approach stop 32 s, harsh acceleration 40 s (after a short park), worker kept in yellow 33–51 s,
    worker stays in red 96–127 s, pallet obstacle slow→stop ~118–120 s, fall 165 s, band battery low 100 s.
  - `extreme` (303): sudden red zone 8 s, two vehicles near one worker 15–16 s, surrounded vehicle 41 s, fall in front of
    vehicle 84 s (vehicle held) + SOS 94 s, max-speed obstacle 115 s, all 4 vehicles busy ~161 s, two falls 185 s.
  - `edge` (404): zone boundary (no flicker), noisy BLE, brief signal block (bad news fast/good news slow), worker leads /
    follows vehicle, worker behind rack ignored, crouch/stumble/jump/run/table (no false fall), long sit, leaves range.
  - `faults` (505): ultrasonic empty / −1 / 99.9, band IMU 'ERR', RSSI +12 dBm (fault) vs −95 (out of range, not fault),
    vehicle-4 drops 100–115 s, band battery low, band dies next to vehicle-2 (kept slow), vehicle-1 battery critical → charger.
- Result (2026-12-15, warningTime 1): **41/42 pass**. Known FAIL: edge "bends/stumbles/jumps/runs/table" – worker-4 flagged
  as fallen once (~29.5 s, jump straight into a sprint). This is a limit of the user's ML model at 0.2; the user accepted
  reporting it as a known limitation instead of tuning the data to hide it.
- Old top-level `sender/data/*.csv` (pre-pack dataset, no x,y) still exist – to be deleted.

### Engine changes (backend/src/engine.js, config.json)
- Decision order per vehicle: danger → STOP (reason "has fallen in its path" if held) · `heldFor` (fallen worker in its
  warning/danger zone) → STOP, event type `hold` · obstacle ≤ envelope → STOP "Obstacle ahead" · warning → SLOW ·
  obstacle ≤ warning → SLOW · `lostBands` → SLOW "Lost contact with X's band nearby" · sensor faults → SLOW · else RUN.
- LOS worker = the one whose RSSI estimate best matches the ultrasonic (within losTolerance); no match + reading = obstacle.
- Bad news fast, good news slow: asymmetric RSSI smoothing (`rssiSmoothing` closer 0.7 / further 0.35), sliding-min
  distance over `goodNewsSec` 2.25, zone hysteresis 0.3 m, `commandHoldSec` 1.25. The hold now counts from the LAST time
  the stronger command/alert was demanded (commandT / alertT refreshed while unchanged) – fixes a vehicle creeping up to a
  fallen worker when LOS flickered.
- Band lost near a vehicle: on band offline, every vehicle with that worker in warning/danger gets `lostBands[w]` and an
  event "<Vehicle>: lost contact with <Worker>'s band nearby, kept slow" (type `band`); cleared when the band is back.
- `warningTime` 1 (was 2) → smaller slow-down zones (≈3.3 m at 1.2 m/s). User asked for this.
- AI fall now = model score ≥ 0.2 for 2 windows (unchanged, user's choice) AND an impact |a| ≥ `worker.fallImpact` 20 m/s²
  within `fallImpactSec` 1.5 s before, AND 2 s stillness within `fallConfirmSec` 5 s (was 3; F03 clips keep moving ~3 s
  after impact). Real falls peak 32–57 m/s² right before the flag; walk→stop false alarms peak ~14.
- `ingest` returns the ML prediction promise (generator/validator await it); `fall-model.js` exports `check`.
- index.js: feed carries `pack`; settings carries `floor`; `simNow()` clock for `--speed`.

### Dashboard
- `components/FloorMap.jsx` (SVG from `settings.floor`): racks/areas/aisles; vehicles = body + arrow (colour by command,
  grey offline), concentric red stop circle (envelope) inside orange slow-down circle (warning) – outlines when idle, filled
  when a worker is inside / vehicle stopped; workers = dots (orange/red when band vibrates, red "!" when fallen, dashed when
  offline) with ripple; dashed links vehicle↔worker in warning/danger; 0.5 s CSS transitions, unwrapped rotation; hover card
  (vehicle: status, reason, speed, allowed %, acceleration, battery, zone sizes, nearby workers; worker: activity, band,
  battery); click → detail page; `focus` prop dims unrelated nodes; `compact` hides the legend.
- Home: "Factory floor" card replaces the radar grid (map max-height 66vh). Vehicle page: VehicleRadar (`link={false}`) +
  mini map side by side. Worker page: mini map beside "Nearby vehicles" + "Shift summary".
- `typeLabel.hold`; NeedsAction lists vehicles held for a fallen worker and vehicles slowed for a lost band.

### Running
- Local: `ml/.venv/bin/python ml/service.py` (local venv = Python 3.11, created 2026-12-15) · `cd backend && npm run mock`
  (:3000 + broker :1883; also serves `frontend/dist`) · `cd frontend && npm run dev` (:5173) ·
  `cd ../sender && npm run local -- <pack> [--speed 2]`.
- EC2: `cd ~/chakraview-v3 && ./deploy.sh`; laptop: `npm start -- <pack>` (needs a network that resolves the AWS endpoint –
  the lab network gives ENOTFOUND; use a hotspot). Stop the local backend and the old backup instance first (one
  `CHAKRA_Simulator` connection only).
- Pushed: `ecd623d` (map + rules), `6557cb3` (`--speed`). User deploys on EC2 themselves.
- Claude's test setup (don't disturb the user's :3000/:1883/:5173/:8001): test backend on 3100 + broker 1884
  (config override script), ML on 8101.

### Open work
1. Fail-safe handling for the teacher's fault table (proposed, waiting for the user's go-ahead):
   BLE lost near vehicle → STOP (now SLOW); ultrasonic not responding → STOP (now SLOW); backend re-sends each vehicle's
   command every 1 s with an expiry so the ESP32 can stop when commands expire (EC2 crash / AWS IoT down / Wi-Fi down →
   ESP32 watchdog stops after 2–3 s without a fresh command – firmware task for the hardware team); RDS is not used in this
   version (safety runs in memory; if a DB is added: catch write errors, keep safety running, show "History not being
   saved"). Add matching checks to the `faults` pack.
2. Update README.md and `../sender/README.md` (packs, map, x,y columns, rules, `--speed`, validate.js); add a `validate`
   npm script in sender.
3. Delete old top-level `sender/data/*.csv`.
4. **To do after the login page (user, 2026-12-20): Risk map page.** Where and when vehicles and workers get close, not vehicle density.
   a) save a location with every close call (`interactions`/`events` have none now) and show them on the floor map;
   b) simulate a full 8 h shift with deliveries, breaks and vehicles that change aisles, labelled as simulated (packs last 200 s and every
   vehicle stays in its own aisle, so there is no time or route pattern today); c) time slider + one plain suggestion ("send vehicles
   through Aisle B"), only with enough close calls; the manager decides, nothing reroutes by itself. The real pair has no positioning.
   Also open: geofencing (slow near the walkway, stop at no-go areas; simulated vehicles only) with a second login scene.
5. Not implemented (user did not choose them): "dropped band" and "unknown device" rules.

### User preferences (keep)
- Plan first for big changes; when the user says "fast", stop tuning and ship. Ask before commit/push (user then says
  "push it"); commit to `main` (EC2 pulls `main`).
- Simple code, no extra comments, all thresholds in `backend/config.json`.
- Keep the current UI look; plant-manager language only; no technical internals on the dashboard.
- Never commit/print certs or keys. CSVs stay local (teacher's rule). Delete S3 zips/presigned files after use.
- Be honest in the test report (known failures stay visible).

## 14. Real hardware integration (2026-12-17)
- Real pair = vehicle-1 (NodeMCU + HC-05) + worker-1 (ESP32 band, `firmware/worker_band/worker_band.ino`; `secrets.h` gitignored).
  `config.json`: both `"source": "hardware"`; simulated vehicles 2–4 + workers 2–4 come from the sender, which
  skips `hardwareNodes` by default (2026-12-20; `--all` sends all 8, only with the real pair off), and NO `--speed` (the session clock scales all messages).
  Same-source pairing stays (a real band cannot measure a simulated vehicle). CSVs unchanged.
- No positioning hardware: node `pos` in config = start spot used when a message has no x,y. vehicle-1 moves along `path` (x 10–30) by
  estimated speed × dt, turns at the ends, still when pwm = 0, keeps its place over a sender restart (`moveAlongPath`, 2026-12-20,
  `posEstimated`; an estimate, not a real position). Start (10, 6.5,
  heading 0) in aisle A; worker-1 parked at (26, 1.5) on the walkway, or drawn in front of the nearest non-clear vehicle at the
  pair distance (ultrasonic when in LOS, else RSSI estimate) with `posEstimated` (dashed ring, "direction approximate").
- `../sender/lib/backend.js` forces every node to `simulated` and drops `pos`, so generate-data/validate behave as before.
- Plan: phase 1 backend/dashboard DONE; phase 2 band firmware DONE, untested on hardware (`/telemetry`, WARN bursts / DANGER continuous until
  NONE, parse `"action"`, 1.28 s scan + 2 s rest, RSSI expires after 6 s, no name lookups when VEHICLES holds MAC addresses;
  own certificate per device recommended); phase 3 NodeMCU firmware DONE, untested on hardware
  (`firmware/vehicle_unit/`, port 8883, PubSubClient: ultrasonic cm/100, 999 -> 4.0, -1 -> null; ax/ay minus resting offset
  (+x = forward, assumed); no gyro/battery; speed = strictest of fresh cloud command (< 3 s) and local rules; AWS down = STOP).
  Backend re-sends each hardware node's current command every `health.resendSec` (1 s, `repeat: true`, no triggerSentAt).
  vehicle-1 `pwmMaxSpeed` 0.5 = GUESS until the car is timed. `firmware/*/secrets.example.h` (root CA + endpoint filled) ->
  copy to gitignored `secrets.h`, paste the device cert + key;
  phase 4 lab bring-up + RSSI calibration (`zones.txPower`, `zones.pathLoss`); phase 5 EC2 + demo.

- **Table mode (2026-12-20):** demo zones for a 90 cm table, hardware nodes only. Shift+T (`TableMode.jsx`) → `POST /api/table-mode {on}` →
  `engine.setTableMode`; values in `config.tableMode`; off after a restart. Reason: the band's RSSI varies 50–79 dBm at one spot (0.4–8 m), so
  Bluetooth = presence only and ultrasonic = distance (anything in front counts as the worker; beside/behind = detected, never WARN).
  `vehicle.range` = display scale of radar and zone bar. The switch needs a login.

## 15. Shift history in DynamoDB (2026-12-17, user chose DynamoDB + processed results only, no raw telemetry)
- Tables (ap-southeast-2, on-demand): `chakraview_shifts` (PK `shiftId` S = ISO start time) and `chakraview_events`
  (PK `shiftId` S, SK `id` N; `kind` = `event` | `interaction`). EC2 gets access through an IAM role, no keys on disk.
- `backend/src/history.js`: a shift opens on sender start (`source: sender`, `pack`) or on the first data without a sender
  (`source: live`); every `history.saveEverySec` (5 s) it upserts the shift row (summary, timeline ≤ `maxBuckets`, per-vehicle /
  per-worker figures) and batch-writes new events + closed interactions. Write errors never touch safety: rows stay queued and
  retry, `settings.history.ok` turns false → sidebar "History · Not saving" + notice. Off in mock mode unless `DYNAMO_ENDPOINT`.
  Env: `HISTORY=0|1`, `DYNAMO_ENDPOINT`. REST: `GET /api/shifts`, `GET /api/shifts/:id`.
- Dashboard: `/history` (list, totals, pager) and `/history/:id` (report-style page, incidents, close calls, CSV, print).
  Report's tables are shared as `VehicleTable` / `WorkerTable`.
- Tested locally against dynalite (scratchpad): stored rows = live rows; DB outage mid-shift → status false, safety unaffected,
  queued rows written after recovery.

## 16. Login (2026-12-20, user chose one account type = plant manager, stored in a file, no AWS tables)
- `backend/src/auth.js`: `backend/users.json` = list of `{username, password, name}` in plain text (the user wants to read and edit it by hand),
  read on every check, last good version kept on a JSON mistake; `data/sessions.json` (SHA-256 of the token). Both gitignored. Env: `USERS_FILE`, `SESSIONS_FILE`.
  HttpOnly SameSite=Strict cookie `chakraview_session`; a session is tied to the password, so a password change signs out every other device.
  Limits in `config.auth`. Sockets are checked on connect and every `checkEverySec`.
- Open: `/api/health`, `/api/session`, `/api/login`, `/api/logout`. Everything after `router.use(auth.requireLogin)` needs a session.
  `PUT /api/account/name`, `PUT /api/account/password`. No sign-up page.
- Frontend: `context/Auth.jsx` (shows `pages/Login.jsx` until signed in), `pages/Account.jsx`, `lib/api.js` `send()`; sign out in the sidebar,
  on phones only on the account page. `components/WarehouseScene.jsx` = animated bird's-eye scene of a blind spot, half warehouse, half factory
  (loud stamping press at the blind corner; the worker never reacts, the vehicle stops; conveyor, a packer who labels each carton, palletising arm; one loop = 4 cartons = 8 press strokes): the sight cone is
  ray-cast against the racks, three stacked SVG layers (floor, static racks, moving parts), illustration only, no live data.
  Sign-in transition: `lib/entry.js` + `entry` in `Auth.jsx` (the white panel grows over the scene, the logo moves to the sidebar, then the dashboard fades in).
  The app mounts underneath and the transition waits for the first live data (max 1.5 s); `html[data-entry]` holds the dashboard animations and is always cleared.
  Dashboard colours (user's choice 2026-12-21): dark forest green sidebar (`--side #133726`, same as the sign-in page), near-white page with a slight green tint, `--brand #1f7a52` buttons.
  Green = running/safe, amber = slowed, red = danger, also for vehicles on the map. No picture in the sidebar (tried, user disliked it).
  `components/StatusNow.jsx` = the big status on the front page (all clear / slowed / stopped / fallen / no connection / waiting).
  Vehicles and Workers pages = one small card each (`components/UnitCard.jsx`): status, reason, three numbers. Keep it short, the rest is on the detail page. Overview = big map (`FloorMap.jsx` live units over `FloorPlan.jsx` racks/areas from `config.json` floor), who is close to whom, map guide; no worker list there. Incidents = tabs with counts, one vehicle/worker filter, simple list (`IncidentList.jsx`, also on the shift page); full details stay in the CSV. Spacing on every page comes from `--space` / `--pad`; keep it airy (user, 2026-12-21).
  Sign-out plays the same transition in reverse (`lib/entry.js`, `entry === 'leaving'` in `Auth.jsx`); the server session is closed first.
  Font: Geist everywhere (bundled, imported in `main.jsx`). Login page only: forest green `--brand: #154d33`.
- Planned next: worker details (name, employee ID, emergency contact) and incident notes. HTTPS on EC2 is still missing.
