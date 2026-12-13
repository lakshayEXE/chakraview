# CHAKRAVIEW – Worker–Vehicle Proximity Safety

```
frontend/   React (Vite) dashboard: Home, Vehicle, Worker screens
backend/    Node.js on EC2: subscribes to AWS IoT Core, safety engine, Socket.IO for the dashboard
ml/         Python on EC2: AI fall-detection service (trained 6-axis model, 50 Hz), called by the backend on 127.0.0.1:8001
../sender/  Local script (not deployed): reads the CSV datasets and publishes them row by row to AWS IoT Core
```

## How it works

```
LOCAL SYSTEM                                AWS
sender/send.js ──MQTT, 1 row per node──►  IoT Core ──► EC2 backend (CHAKRA_Simulator cert)
(CHAKRA_Sender cert, data/*.csv)  every 0.5 s     │      safety engine → RUN / SLOW / STOP
                                                  │      sensor-fault checks, falls/SOS, near-misses
ESP32 vehicle / band (own cert, later) ───────────┘            │
                                       chakraview/<vehicle-id>/cmd ◄─┤
                                                               ▼
                                                   dashboard (served by EC2)
```

The CSV files never go to the cloud: only the sender publishes their rows over MQTT.
All 8 nodes are `simulated` in `backend/config.json`. Set a node's `source` to `hardware` when a real ESP32 replaces it
(real and simulated nodes are only paired with their own kind).

### Safety logic: three zones around each vehicle
| Zone | Radius | Detected by | Vehicle | Worker band |
|---|---|---|---|---|
| Blue – Bluetooth range | fixed 6 m | Bluetooth RSSI | `RUN` | silent |
| Yellow – warning | stop zone + speed × 2 s + 0.5 m | Bluetooth RSSI | `SLOW` (50%) | vibrates `WARN` |
| Red – stop | base + speed × reaction time + speed² / (2 × deceleration) | ultrasonic confirms the worker is **in front** | `STOP` | vibrates `DANGER` |
| Fail-safe | – | vehicle sends no data for 5 s | `STOP` | – |

- A worker inside the red radius but beside or behind the vehicle (ultrasonic doesn't see them) counts as yellow: SLOW, not STOP.
- Red and yellow grow with speed; the worker's own radius (bigger when running) is added to both.
- While a vehicle is slowed, its yellow zone keeps the size it had before slowing, so the worker must really move away before
  it speeds up again; any speed-up also waits 1.5 s of calm. This stops SLOW/RUN flicker.
- Band commands: `chakraview/<worker-id>/cmd` → `{"workerId","action":"WARN"|"DANGER"|"NONE","vehicleId","reason","t"}`.

- Vehicle speed is estimated on the backend (no speed sensor): previous speed + `ax` × dt, blended towards `motor_pwm / 255 × pwmMaxSpeed`; 0 when PWM is 0 and the IMU is still
- Worker radius grows with activity (idle / walking / running), detected from the band IMU
- Falls are detected by the AI model (see below); no movement for 10 s after a fall raises an SOS
- Vehicle battery below 10% (`vehicle.lowBattery`) raises a critical alert
- Dashboard popup (with a beep) for worker fall, SOS and vehicle battery critical; stays until acknowledged
- Sensor faults: missing, non-numeric or out-of-range values (`limits` in config) raise an alert; a vehicle with a faulty sensor is slowed
- Fail-safe: a vehicle silent for 5 s while the sender is running gets STOP
- All thresholds are in `backend/config.json`

Dataset columns and the scenario list are in `../sender/README.md`.

### Dashboard pages (plant manager view)
| Page | Shows |
|---|---|
| Overview `/` | Safety score, live numbers, **Needs action** (SOS, falls, lost vehicles, low batteries, sensors not working), vehicle radars, live interactions, events |
| Vehicles `/vehicles` | Fleet table: status and reason, speed, battery with time to 10%, nearest worker, near-misses, time running / slowed / stopped |
| Workers `/workers` | Workforce table: activity, vibration, nearest vehicle, time in danger / warning zone, near-misses, battery with time to 20% |
| Incidents `/incidents` | Every alert of the shift with filters (type, severity, vehicle or worker) and CSV export |
| Shift report `/report` | Safety score, incidents over time, per-vehicle and per-worker tables; printable |
| Equipment `/equipment` | Cloud connection, every vehicle unit and band: online, battery, health (which sensor needs a check) |

All numbers are calculated by the backend on EC2 for the current shift (one sender run) and reset when a new run starts.
Safety score = 100 − 3 × near-misses − 5 × falls − 10 × SOS (weights in `report.score` in `backend/config.json`).

### AI fall detection
- Model: `ml/models/fall_model.joblib`, RandomForest trained on wrist IMU data (WEDA-FALL), all 6 axes (`ax..gz`),
  50 Hz, 3 s window (150 readings), a new prediction every 0.5 s (25 readings).
- Each band message carries 0.5 s of motion: `ax..gz` are lists of 25 readings at 50 Hz (m/s² and rad/s).
  The sender still sends one row every 0.5 s.
- The backend forwards the readings to the ML service (`ml/service.py`, `POST /ingest`), which keeps a 3 s window per band and returns a fall score 0–1.
- Fall = score ≥ 0.2 in 2 windows in a row, **then** the worker stays still for 2 s (within 3 s). The stillness check
  removes false alarms from running, hitting a table, or stopping after walking.
- If the ML service is down, the header shows "AI fall model · offline, backup rule" and a backup rule is used: impact ≥ 30 m/s², then still.
- Settings: `ml` (url, threshold, windows) and `worker` (`fallStillSec`, `fallConfirmSec`, `sosAfterSec`) in `backend/config.json`; `ML_URL` env overrides the url.

## 1. Run locally (no AWS needed)

```bash
python3 -m venv ml/.venv && ml/.venv/bin/pip install -r ml/requirements.txt
ml/.venv/bin/python ml/service.py              # AI fall model on 127.0.0.1:8001
cd backend && npm install && npm run mock     # backend on :3000 + local MQTT broker on :1883
cd frontend && npm install && npm run dev     # dashboard on http://localhost:5173
cd ../sender && npm install && npm run local  # stream the CSVs to the local broker
```

## 2. AWS IoT Core setup (ap-southeast-2)

1. **Policy** – use your existing policy, or create one from `backend/iot-policy.json`. It must allow Connect, Publish/Receive on `chakraview/*` and Subscribe on `chakraview/*`.
2. **Simulator Thing + certificate** – Things → Create things → Create single thing → name `CHAKRA_Simulator` → Auto-generate a new certificate → attach the policy → Create.
   Download the device certificate, private key and Amazon Root CA 1 **before closing the window** (the private key can't be downloaded again).
3. **Certificates** – rename and place them:
   ```
   backend/certs/AmazonRootCA1.pem
   backend/certs/CHAKRA_Simulator/certificate.pem.crt
   backend/certs/CHAKRA_Simulator/private.pem.key
   ```
4. **config.json** – set `iotEndpoint` (IoT Core → Settings → Device data endpoint, or `aws iot describe-endpoint --endpoint-type iot:Data-ATS`). Keep `"mock": false`.
5. **Sender** – copy the same three files into `../sender/certs/` (`AmazonRootCA1.pem`, `certificate.pem.crt`, `private.pem.key`).
   It connects as `CHAKRA_Sender`, so it doesn't clash with the backend.
6. **Check** – IoT Core → MQTT test client → subscribe to `chakraview/#` while the sender runs.

## 3. Deploy on EC2

1. Instance in **ap-southeast-2**: Ubuntu 24.04, 8 GB memory, security group SSH 22 + HTTP 80.
2. Zip this folder (without `node_modules` and `frontend/dist`), upload to a private S3 bucket, create a presigned URL.
3. On the instance (EC2 Instance Connect):
   ```bash
   curl -o chakraview.zip "<presigned-url>" && unzip -o chakraview.zip && cd <folder>
   # first time only: the model needs Python 3.13 (EC2's Ubuntu has 3.14, where pandas 2.2.3 / scikit-learn 1.6.1 have no wheels)
   curl -LsSf https://astral.sh/uv/install.sh | sh && source $HOME/.local/bin/env
   uv venv --python 3.13 ml/.venv && uv pip install --python ml/.venv/bin/python -r ml/requirements.txt
   pm2 start ml/service.py --name chakraview-ml --interpreter $PWD/ml/.venv/bin/python   # afterwards: pm2 restart chakraview-ml
   cd frontend && npm install && npm run build
   cd ../backend && npm install
   PORT=80 pm2 start src/index.js --name chakraview     # first time; afterwards: pm2 restart chakraview
   pm2 logs chakraview                                  # expect: Connected as CHAKRA_Simulator
   ```
4. Open `http://<EC2_PUBLIC_IP>`. The header shows **AWS IoT · connected**, **AI fall model · online**, and **Receiving sensor data** while the sender runs.
   Check the model: `curl localhost:8001/health` → `"ok": true, "hz": 50`. It stays on 127.0.0.1 (no port to open). Run `pm2 save` so both restart after a reboot.

## Topics

| Topic | Direction | Payload |
|---|---|---|
| `chakraview/<node-id>/telemetry` | node → cloud | CSV row fields + `nodeId, seq` |
| `chakraview/sender/session` | sender → cloud | `{"event":"start", steps, intervalSec}` / `{"event":"end"}` |
| `chakraview/<vehicle-id>/cmd` | cloud → vehicle | `vehicleId, action, speedLimit, reason, envelope, t, triggerSentAt` |

## Connecting the real hardware (later)

- Give each ESP32 its own certificate: Things → `CHAKRA_Vehicle_1` / `CHAKRA_Worker_1` → Certificates → Create certificate → attach the same policy.
- Client ID on the device = its Thing name (`CHAKRA_Vehicle_1`, `CHAKRA_Worker_1`).
- Publish JSON to `chakraview/vehicle-1/telemetry` or `chakraview/worker-1/telemetry` using the same field names as the CSV columns, e.g.
  `{"ax":0.1,"ay":0,"az":9.8,"gx":0,"gy":0,"gz":0,"ultrasonic_distance":2.4,"motor_pwm":120,"battery":91}`
  `{"ax":[0.2,0.3,…],"ay":[…],"az":[…],"gx":[…],"gy":[…],"gz":[…],"battery":80,"rssi_v1":-62}`
  Band: MPU6050 at ±16 g / ±2000 °/s, read at 50 Hz, converted to m/s² and rad/s; every 0.5 s send the last 25 readings per axis (oldest first).
  `nodeId` comes from the topic; the backend uses the arrival time.
- The vehicle subscribes to `chakraview/vehicle-1/cmd` and acts on `action` / `speedLimit`.
- If a device stops publishing for 5 s the dashboard shows it offline and the vehicle gets a fail-safe STOP.

## Troubleshooting
- **`connect ETIMEDOUT …:8883`** – your network blocks port 8883. Keep `"mqttPort": 443` in `config.json` (MQTT over 443 with ALPN), or use a mobile hotspot / EC2.
- **AWS IoT · not connected** – wrong file names in `certs/`, certificate inactive, policy not attached to the certificate, or wrong endpoint/region.
- **Connected but dashboard shows nothing** – policy is missing `iot:Subscribe` / `iot:Receive`.
- **Keeps disconnecting** – two processes are using the same client ID (AWS allows one connection per client ID). Don't run the backend (non-mock) locally while EC2 runs.
- **Sender never connects** – the network/proxy blocks MQTT to AWS. Check from another network or use the AWS MQTT test client to confirm the endpoint.
