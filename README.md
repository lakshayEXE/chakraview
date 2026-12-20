# CHAKRAVIEW – Worker–Vehicle Proximity Safety

```
frontend/   React (Vite) dashboard for the plant manager
backend/    Node.js on EC2: subscribes to AWS IoT Core, safety engine, Socket.IO for the dashboard
ml/         Python on EC2: AI fall-detection service (6-axis model, 50 Hz), called by the backend on 127.0.0.1:8001
firmware/   Arduino sketches for the real hardware: worker band (ESP32) and vehicle unit (NodeMCU)
../sender/  Local script (not deployed): publishes the CSV datasets row by row to AWS IoT Core
```

## How it works

```
LOCAL LAPTOP                                      AWS
sender/send.js (CHAKRA_Sender) ──► vehicles 2–4, workers 2–4 ─┐
NodeMCU vehicle (CHAKRA_Vehicle_1) ──► vehicle-1 ──────────────┼──► IoT Core ──► EC2 backend (CHAKRA_Simulator)
ESP32 band (CHAKRA_Worker_1) ──► worker-1 ─────────────────────┘                  safety engine → RUN / SLOW / STOP
                                                                                   band alerts → NONE / WARN / DANGER
            chakraview/vehicle-1/cmd, chakraview/worker-1/cmd ◄────────────────────┤
                                                                                   ▼
                                                                       dashboard (served by EC2)
```

- Every device publishes to `chakraview/<node-id>/telemetry`; the backend does not care who sent it, only the topic.
- **Real pair:** `vehicle-1` (NodeMCU + HC-05) and `worker-1` (ESP32 band) are `"source": "hardware"` in
  `backend/config.json`. **Simulated:** vehicles 2–4 and workers 2–4 come from the sender's CSVs.
- Real and simulated nodes are only paired with their own kind: the real band measures the real HC-05, a simulated
  vehicle has no radio.
- The CSV files never go to the cloud: only the sender publishes their rows over MQTT.

### Safety logic: three zones around each vehicle
| Zone | Radius | Detected by | Vehicle | Worker band |
|---|---|---|---|---|
| Blue – Bluetooth range | fixed 6 m | Bluetooth RSSI | `RUN` | silent |
| Yellow – warning | stop zone + speed × 1 s + 0.5 m | Bluetooth RSSI | `SLOW` (50%) | `WARN` (bursts) |
| Red – stop | base + speed × reaction time + speed² / (2 × deceleration) | ultrasonic confirms the worker is **in front** | `STOP` | `DANGER` (continuous) |
| Fail-safe | – | vehicle sends no data for 5 s | `STOP` | – |

- A worker inside the red radius but beside or behind the vehicle (ultrasonic doesn't see them) counts as yellow: SLOW, not STOP.
- An object in front that is not a worker is an obstacle: STOP inside the red radius, SLOW inside the yellow one.
- Red and yellow grow with speed; the worker's own radius (bigger when running) is added to both.
- Bad news fast, good news slow: a stronger command is sent at once, a weaker one only after 1.25 s of calm, and the yellow
  zone keeps its size while slowed. This stops SLOW/RUN flicker.
- A vehicle next to a worker who has fallen stays stopped; a band that goes silent next to a vehicle keeps it slowed.
- Vehicle speed is estimated on the backend (no speed sensor): previous speed + `ax` × dt, blended towards
  `motor_pwm / 255 × pwmMaxSpeed` (per vehicle; `vehicle-1` is a toy car, 0.5 m/s – measure and update it).
- Falls are detected by the AI model (see below); no movement for 10 s after a fall raises an SOS.
- Sensor faults: missing, non-numeric or out-of-range values (`limits` in config) raise an alert; a vehicle with a faulty sensor is slowed.
- Vehicle battery below 10% raises a critical alert; band battery below 20% a warning.
- All thresholds are in `backend/config.json`.

Dataset columns and the scenario packs are in `../sender/README.md`.

### Dashboard pages (plant manager view)
| Page | Shows |
|---|---|
| Dashboard `/` | Safety score and live numbers, incidents over the shift (bar chart), fleet and workforce, needs action, recent activity |
| Overview `/overview` | Live factory-floor map: vehicles with their stop and slow-down zones, workers, live interactions |
| Incidents `/incidents` | Every alert of the shift with filters, pages and CSV export |
| Vehicles, Workers | Fleet and workforce tables; click a row for the vehicle or worker page |
| Shift report `/report` | Safety score, incidents over time, per-vehicle and per-worker tables; printable |
| Equipment `/equipment` | Cloud connection, fall detection, every vehicle unit and band: online, battery, health |

- Left sidebar, collapsible with the button or the `[` key.
- Real devices carry a **Hardware** tag. They have no positioning, so the map moves `vehicle-1` along aisle A by its
  estimated speed (motor power, not its real position: it also moves with the wheels raised) and turns it around at the ends of
  `path`. It stands still on STOP. `worker-1` is drawn in front of it at the measured distance (dashed ring: "direction approximate"), or parked on the walkway
  when no vehicle is near. The start spots (`pos`) and the route (`path`, metres) are in `backend/config.json`.
- All numbers are for the current shift and reset when a new sender run starts.
  Safety score = 100 − 3 × near-misses − 5 × falls − 10 × SOS (`report.score` in `backend/config.json`).

### AI fall detection
- Model: `ml/models/fall_model.joblib`, RandomForest trained on wrist IMU data (WEDA-FALL), all 6 axes (`ax..gz`),
  50 Hz, 3 s window (150 readings), a new prediction every 0.5 s (25 readings).
- Each band message carries 0.5 s of motion: `ax..gz` are lists of 25 readings at 50 Hz (m/s² and rad/s).
- The backend forwards the readings to the ML service (`ml/service.py`, `POST /ingest`), which keeps a 3 s window per band and returns a fall score 0–1.
- Fall = score ≥ 0.2 in 2 windows in a row, an impact ≥ 20 m/s² in the 1.5 s before, **then** 2 s of stillness (within 5 s).
  The impact and stillness checks remove false alarms from running, hitting a table, or stopping after walking.
- If the ML service is down, a backup rule is used: impact ≥ 30 m/s², then still.
- Settings: `ml` and `worker` in `backend/config.json`; `ML_URL` env overrides the url.

## 1. Run locally (no AWS needed)

```bash
python3 -m venv ml/.venv && ml/.venv/bin/pip install -r ml/requirements.txt
ml/.venv/bin/python ml/service.py              # AI fall model on 127.0.0.1:8001
cd backend && npm install && npm run mock     # backend on :3000 + local MQTT broker on :1883
cd frontend && npm install && npm run dev     # dashboard on http://localhost:5173
cd ../sender && npm install && npm run local -- normal   # stream a scenario pack to the local broker
```

The real devices only talk to AWS, so they don't show up in local mock mode.

### Sign-in
The dashboard needs a plant manager account. Accounts are written in `backend/users.json` on the computer that runs the backend:

```bash
cd backend
cp users.example.json users.json     # first time only, then edit it
```
```json
[
  { "username": "manager", "password": "change-this-password", "name": "Plant Manager" },
  { "username": "rishav", "password": "another-password", "name": "Rishav" }
]
```

- Add a line to add a person, remove it to lock them out. Changes work at once, no restart. With a typing mistake in the file, the last good version stays in use.
- The file is **not in git**, so the laptop and EC2 each have their own. Passwords in it are readable, so don't share it or reuse a password from elsewhere.
- **My account** in the sidebar changes your name or password in the same file.
- You stay signed in for 12 hours, also after a backend restart. Five wrong tries block that username from that address for 5 minutes. Settings: `auth` in `backend/config.json`.
- Without signing in, the API and the live data are closed. Vehicles, bands and the sender don't use the login.
- EC2 is plain HTTP, so passwords travel unencrypted there. Add HTTPS before real use.

## 2. AWS IoT Core setup (ap-southeast-2)

1. **Policy** – `chakraview-policy` (or create one from `backend/iot-policy.json`): Connect, Publish/Receive on `chakraview/*`, Subscribe on `chakraview/*`.
2. **Backend Thing** – `CHAKRA_Simulator` with its own certificate, policy attached. Download the certificate, private key
   and Amazon Root CA 1 **before closing the window** (the private key can't be downloaded again). Place them as:
   ```
   backend/certs/AmazonRootCA1.pem
   backend/certs/CHAKRA_Simulator/certificate.pem.crt
   backend/certs/CHAKRA_Simulator/private.pem.key
   ```
3. **Endpoint** – `iotEndpoint` in `backend/config.json` (IoT Core → Settings → Device data endpoint).
4. **Sender** – copy the same three files into `../sender/certs/`. It connects as `CHAKRA_Sender`, so it doesn't clash with the backend.
5. **Devices** – one certificate per device, see [Real hardware](#4-real-hardware).
6. **Check** – IoT Core → MQTT test client → subscribe to `chakraview/#`.

Every connection needs its own client ID: only one connection per client ID is allowed at a time.

## 3. Deploy on EC2

EC2 (Ubuntu, ap-southeast-2, security group SSH 22 + HTTP 80) pulls this repo from GitHub with a read-only deploy key.
Certificates are not in git; EC2 keeps its own copy in `backend/certs/`.

```bash
cd ~/chakraview-v3
git checkout ui-revamp      # only while the new UI and hardware support are on this branch; main otherwise
./deploy.sh                 # git pull, npm install, frontend build, ML venv, pm2 restart chakraview-ml chakraview
pm2 logs chakraview         # expect: Connected as CHAKRA_Simulator
```

First-time setup of the ML service (EC2's Ubuntu has Python 3.14, where the model's libraries have no wheels):

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh && source $HOME/.local/bin/env
uv venv --python 3.13 ml/.venv && uv pip install --python ml/.venv/bin/python -r ml/requirements.txt
pm2 start ml/service.py --name chakraview-ml --interpreter $PWD/ml/.venv/bin/python
cd backend && PORT=80 pm2 start src/index.js --name chakraview && pm2 save
```

Open `http://<EC2_PUBLIC_IP>`. Check the model with `curl localhost:8001/health` (it stays on 127.0.0.1).

## 4. Real hardware

### Devices
| | Worker band | Vehicle unit |
|---|---|---|
| Board | ESP32 DevKit V1 (Partition Scheme "Huge APP") | NodeMCU 1.0 (ESP-12E Module) |
| Sketch | `firmware/worker_band/` | `firmware/vehicle_unit/` (wiring test: `firmware/vehicle_full_test/`) |
| Sensors | MPU6050 (SDA D21, SCL D22) | HC-SR04 (TRIG D1, ECHO D2), ADXL345 (SDA D3, SCL D4) |
| Outputs | vibration motor via 2N2222 on D26, LED D23 / D19 | L298N on the RX pin (inverted PWM), RGB LED D0 / D7 / D8 |
| Radio | scans the vehicles' HC-05 for Bluetooth signal strength | HC-05, powered only, **not connected to a phone** |
| AWS | client ID `CHAKRA_Worker_1`, port 443 | client ID `CHAKRA_Vehicle_1`, port 8883, library PubSubClient |

### Certificates (once per device)
1. IoT Core → Manage → Things → `CHAKRA_Worker_1` (or `CHAKRA_Vehicle_1`) → Certificates → Create certificate.
2. Download the `…-certificate.pem.crt` and `…-private.pem.key` files, **activate** the certificate, attach `chakraview-policy`.
3. In the sketch folder, copy `secrets.example.h` to `secrets.h` (gitignored) and fill in the Wi-Fi name and password,
   then paste both files' text between the matching `R"EOF(` … `)EOF"`. The root CA and endpoint are already filled in.
4. The band also needs your `bt_memory.h` in `firmware/worker_band/`.

### What each device sends and receives
- Band → `chakraview/worker-1/telemetry` every 0.5 s:
  `{"timestamp":<ms>,"ax":[25 readings],"ay":[…],"az":[…],"gx":[…],"gy":[…],"gz":[…],"rssi_v1":-62,"rssi_v2":null,…}`
  (`rssi_vN` = signal strength of vehicle N's HC-05, `null` = not seen; set the HC-05 address in `VEHICLES` in the sketch).
- Vehicle → `chakraview/vehicle-1/telemetry` every 0.5 s:
  `{"timestamp":<ms>,"ax":0.12,"ay":0.03,"az":9.81,"ultrasonic_distance":1.42,"motor_pwm":220}`
  (metres; 4.0 = nothing within 4 m, `null` = distance sensor not working; `ax` = forward).
- The backend repeats each real device's current command every second on `chakraview/<node-id>/cmd`.
  - Band: `WARN` → short bursts, `DANGER` → continuous vibration, both until `NONE`.
  - Vehicle: takes the strictest of the cloud command (must be under 3 s old) and its own rules
    (obstacle < 20 cm STOP, < 50 cm SLOW, no distance sensor STOP). No AWS connection = STOP.
- A real device silent for 5 s shows offline on the dashboard; a silent vehicle gets STOP.
- Compile check without the IDE: `arduino-cli compile --fqbn esp8266:esp8266:nodemcuv2 vehicle_unit` and
  `arduino-cli compile --fqbn esp32:esp32:esp32 --board-options PartitionScheme=huge_app worker_band`.

### Demo run (real pair + simulation)
```bash
cd ../sender
npm start -- normal
```
Don't use `--speed` while real devices are live: it speeds up the backend clock for every message.

The sender leaves out `vehicle-1` and `worker-1` (`hardwareNodes` in its `config.json`). Use `--all` only when the real pair is off,
otherwise simulated and real readings mix on the same topics. Run only one sender and one backend at a time.

### Table mode (demo on a small table)
Press **Shift + T** on the dashboard to switch it on or off. No label is shown: it is on when the Vehicle 1 page
shows its safety zones on a 1 m scale. It only affects the real pair.
Bluetooth then only tells whether the band is nearby; the distance sensor decides the zone. Values: `tableMode` in `backend/config.json`.
A backend restart always returns to the normal zones. Only a signed-in manager can switch it.

### Bring-up order
1. Band alone: Worker 1 comes online, activity changes when you move.
2. Band `n` command: copy the HC-05 address into `VEHICLES[0]`, flash again.
3. Vehicle alone (wheels off the ground): LED goes magenta → green, a box in front gives "Obstacle ahead" and STOP.
4. Calibrate: note the band's `v1:` value at 1, 2 and 4 m → `zones.txPower` and `zones.pathLoss`; time the car over 2 m → `pwmMaxSpeed` of `vehicle-1`.
5. Together: walk towards the car → bursts + SLOW, then continuous vibration + STOP.
6. Unplug the vehicle → offline and STOP within 5 s.

## Topics

| Topic | Direction | Payload |
|---|---|---|
| `chakraview/<node-id>/telemetry` | device or sender → cloud | sensor fields (CSV column names) |
| `chakraview/sender/session` | sender → cloud | `{"event":"start", pack, steps, intervalSec, speed}` / `{"event":"end"}` |
| `chakraview/<vehicle-id>/cmd` | cloud → vehicle | `vehicleId, action (RUN/SLOW/STOP), speedLimit, reason` (+ `repeat: true` on the 1 s repeats) |
| `chakraview/<worker-id>/cmd` | cloud → band | `workerId, action (NONE/WARN/DANGER), vehicleId, reason` (+ `repeat: true`) |

## Troubleshooting
- **`connect ETIMEDOUT …:8883`** – the network blocks port 8883 (the lab network does). Use a phone hotspot; the backend and band use 443.
- **ENOTFOUND for the AWS endpoint** – the lab network can't resolve it. Use a phone hotspot.
- **AWS IoT · not connected** – wrong file names in `certs/`, certificate inactive, policy not attached, or wrong endpoint/region.
- **Keeps disconnecting** – two connections use the same client ID. Don't run the backend (non-mock) locally while EC2 runs.
- **Band connects but Worker 1 stays offline** – wrong topic (must be `/telemetry`) or EC2 still runs an old version.
- **Band shows `v1:--`** – the HC-05 is off, connected to a phone, or `VEHICLES[0]` doesn't match its address.
- **Band keeps losing AWS** – Bluetooth scanning leaves Wi-Fi too little radio time: raise `BT_REST_MS` in the sketch.
- **Vehicle LED stays magenta** – no AWS connection or no commands: check `secrets.h`, the certificate, and that EC2 is running.
