# CHAKRAVIEW – project context

This file supersedes `~/Downloads/CLAUDE.md`, which describes an older design (TF-Luna LiDAR, SAFE/WARN/DANGER states,
`status`/`event` topics, RDS/Redis). Ignore that file for this repo.

## 1. Project
Worker–vehicle proximity safety system for warehouses. Group 15 "Team Cognix", TCS IAE, Cluster C – Human Robot Collaboration.
Team: Lakshay (cloud + data flow, owns this code), Rishav (cloud + data flow), Sujal (UI/UX), Ranit and Jeet (CAD + MVP circuit).

- Worker **band**: ESP32 + MPU6050 + vibration motor, Bluetooth + Wi-Fi.
- **Vehicle unit**: ESP32 + ultrasonic + MPU6050 + motors + RGB LED.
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
       reads ../sender/data/*.csv, 1 step / 0.5 s       chakraview/<node-id>/telemetry   engine.js → RUN/SLOW/STOP + band WARN/DANGER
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
  interactions, events, stats, `snapshot()`), `routes.js` (`/api/health` only).
- `../sender/`: `send.js` (flags `--interval --loop --nodes --local`), `config.json`, `generate-data.js` (401 rows/node,
  200 s @ 0.5 s, hidden positions + injected faults), `data/`, `certs/`, `README.md` (scenario timeline).
- `backend/certs/AmazonRootCA1.pem`, `backend/certs/CHAKRA_Simulator/{certificate.pem.crt,private.pem.key}` (never commit/print).
- `frontend/src/`: `pages/` (Home, Vehicle, Worker), `components/`, `context/LiveData.jsx`, `lib/format.js`, `index.css`.
  `VITE_API_URL` points the frontend at a remote backend. The Simulation page and CSV upload were removed.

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
- Downgrades (vehicle command and band alert) wait `commandHoldSec` (1.5 s); upgrades immediate. Echo of `cmd` measures response time.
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
  `motor_pwm/255 × pwmMaxSpeed`; 0 when pwm = 0 and |ax| < `stillAccel`. Generator's PWM = target speed (actual speed lags).
  Tested vs hidden true speed: mean error ≈ 0.08 m/s, max ≈ 0.5 m/s (overestimates while accelerating).
- Fail-safe/offline check runs on arrival time; for simulated nodes only while a sender session is active.
- Sensor faults: required fields missing, non-numeric or outside `config.limits` → `fault` event, value treated as null;
  a vehicle with any fault is at least SLOW. Fall clears the motion window (so the spike doesn't count as movement).

## 5. Contracts
- CSV / hardware JSON fields – vehicle: `timestamp, ax, ay, az, gx, gy, gz, ultrasonic_distance, motor_pwm, battery` (no `speed`);
  band: `timestamp, ax, ay, az, gx, gy, gz, battery, rssi_v1..rssi_v4`. Units m/s, m/s², rad/s, m, %, dBm. `-100`/empty = out of range.
  Band `ax..gz` are PACKED: 25 readings at 50 Hz per 0.5 s row (space-separated in CSV, JSON arrays in MQTT). Sample i gets
  `sequence_id = round(t0/20)+i`, `timestamp_ms = t0 + 20i` (t0 = row timestamp). Engine keeps the last value in `reading` + `imu_samples`.
- MQTT: `chakraview/<node-id>/telemetry` (node → cloud, CSV fields + `nodeId, seq`);
  `chakraview/sender/session` (`{event:"start",steps,intervalSec}` resets the engine / `{event:"end"}`);
  `chakraview/<vehicle-id>/cmd` (`vehicleId, action, speedLimit, reason, envelope, t, triggerSentAt`). `nodeId` falls back to topic.
- Node IDs `vehicle-1..4`, `worker-1..4`; all `source: "simulated"` now (set vehicle-1/worker-1 to `hardware` when ESP32s join).
- REST `/api`: `GET /health`.
- Socket.IO `state` (250 ms): `vehicles, workers, interactions{active,history}, events, stats, feed, nodes, settings`
  (`feed` = `{active, startedAt, endedAt, steps, intervalSec, received}`; nodes/workers carry `faults`).

## 6. Dashboard design
Minimalist light UI: white cards, hairline borders, soft tinted badges (red stop/danger, amber slow/warning, green run,
blue vehicle, purple worker). Home: SOS banner, stat tiles (incl. band alerts), 2×2 vehicle radar cards with blue Bluetooth
ring + dashed blue link lines to connected bands, yellow warning ring, red stop ring (LOS worker straight ahead, others at
fixed angles, "direction approximate"), live interactions, worker list (Vibrating badge), events. Vehicle page with
red/yellow/blue zone bar + formulas + sparklines. Worker page shows vibration state.
Worker page. Header pills: cloud connection, "Receiving sensor data". No Simulation page (removed). Rejected: 4×4 distance matrix.
**Keep this look exactly (user, 2026-12-13): new pages reuse Card/StatTile/Badge/lists, no redesign, no sidebar.**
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
- Sender → local broker → backend → dashboard tested end to end (2026-12-10): all scenarios in `../sender/README.md` fire.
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
