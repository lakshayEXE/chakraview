const config = require('./config');
const mqtt = require('./mqtt');
const fallModel = require('./fall-model');

const V = config.vehicle;
const W = config.worker;
const Z = config.zones;
const M = config.ml;
const R = config.report;
const T = config.tableMode;
const NORMAL = { vehicle: V, worker: W, zones: Z };
const TABLE = { vehicle: { ...V, ...T.vehicle }, worker: { ...W, ...T.worker }, zones: { ...Z, ...T.zones } };
const IMU = ['ax', 'ay', 'az', 'gx', 'gy', 'gz'];
const vehicleNodes = config.nodes.filter((n) => n.type === 'vehicle');
const workerNodes = config.nodes.filter((n) => n.type === 'worker');
const HISTORY = 75;
const ZONE_RANK = { clear: 0, detected: 1, warning: 2, danger: 3 };
const COMMAND_RANK = { RUN: 0, SLOW: 1, STOP: 2 };
const ALERT_RANK = { NONE: 0, WARN: 1, DANGER: 2 };
const ALERT_FOR_ZONE = { clear: 'NONE', detected: 'NONE', warning: 'WARN', danger: 'DANGER' };
const META = new Set(['nodeId', 'seq', 'receivedAt']);
const REQUIRED = { vehicle: ['ultrasonic_distance', 'ax', 'motor_pwm'], worker: IMU };
const PARTS = { ultrasonic_distance: 'distance sensor', motor_pwm: 'motor controller', battery: 'battery sensor' };

let vehicles = {};
let workers = {};
let active = {};
let history = [];
let events = [];
let stats = {};
let seq = 0;
let tableMode = false;

const onTable = (node) => tableMode && node.source === 'hardware';
const rulesFor = (node) => (onTable(node) ? TABLE : NORMAL);

const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const round = (v, d = 2) => (v == null ? null : Number(v.toFixed(d)));
const position = (msg) => {
  const x = num(msg.x);
  const y = num(msg.y);
  return x == null || y == null ? null : { x, y, heading: num(msg.heading) };
};
const reading = (msg) => {
  const out = Object.fromEntries(Object.entries(msg).filter(([k]) => !META.has(k)).map(([k, v]) => [k, Array.isArray(v) ? v[v.length - 1] : v]));
  if (Array.isArray(msg.ax)) out.imu_samples = msg.ax.length;
  return out;
};

function pushLimited(list, item, max) {
  list.push(item);
  if (list.length > max) list.shift();
}

function unshiftLimited(list, item, max) {
  list.unshift(item);
  if (list.length > max) list.pop();
}

function limitKey(field) {
  if (field.startsWith('rssi_')) return 'rssi';
  if (/^a[xyz]$/.test(field)) return 'accel';
  if (/^g[xyz]$/.test(field)) return 'gyro';
  return field;
}

function std(values) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
}

function reset() {
  const before = vehicles;
  vehicles = {};
  for (const n of vehicleNodes) {
    vehicles[n.id] = {
      id: n.id,
      name: n.name,
      source: n.source,
      rssiKey: n.rssiKey,
      maxSpeed: n.pwmMaxSpeed ?? V.pwmMaxSpeed,
      home: before[n.id]?.home ?? n.pos ?? null,
      path: n.path ?? null,
      posEstimated: false,
      lastSeen: 0,
      t: 0,
      offline: false,
      reading: {},
      pos: null,
      speed: 0,
      pwm: null,
      ax: 0,
      ultrasonic: null,
      battery: null,
      envelope: V.baseRadius,
      envelopeParts: { base: V.baseRadius, reaction: 0, braking: 0 },
      warning: V.baseRadius + Z.warningGap,
      warnSpeed: 0,
      command: 'RUN',
      commandT: -Infinity,
      reason: 'Waiting for data',
      speedLimit: 1,
      heldFor: null,
      lostBands: {},
      zones: {},
      pairs: [],
      history: { speed: [], accel: [] },
      accelEvents: [],
      commands: [],
      faults: {},
      lowBattery: false,
      lastHarshT: -Infinity,
      messages: 0,
      stateTime: { RUN: 0, SLOW: 0, STOP: 0 },
      distance: 0,
      nearMisses: 0,
      slowdowns: 0,
      faultCount: 0,
      batteryStart: null,
    };
  }
  workers = {};
  for (const n of workerNodes) {
    workers[n.id] = {
      id: n.id,
      name: n.name,
      source: n.source,
      home: n.pos ?? null,
      lastSeen: 0,
      t: 0,
      offline: false,
      reading: {},
      pos: null,
      battery: null,
      activity: 'idle',
      radius: W.baseRadius,
      motion: 0,
      accel: 0,
      window: [],
      rssi: {},
      recent: {},
      estimates: {},
      history: { accel: [] },
      pairs: [],
      fallT: null,
      fallScore: null,
      flagRun: 0,
      pendingFall: null,
      impactT: -Infinity,
      moveSince: null,
      recoveredT: -Infinity,
      sos: false,
      lowBattery: false,
      faults: {},
      alert: 'NONE',
      alertT: -Infinity,
      alertReason: null,
      alertVehicleId: null,
      messages: 0,
      activityTime: { idle: 0, walking: 0, running: 0, fall: 0 },
      exposure: { warning: 0, danger: 0 },
      alertsReceived: 0,
      nearMisses: 0,
      falls: 0,
      sosCount: 0,
      faultCount: 0,
      batteryStart: null,
    };
  }
  active = {};
  history = [];
  events = [];
  seq = 0;
  stats = { nearMisses: 0, falls: 0, bandAlerts: 0, slowdowns: 0, sos: 0, faults: 0, responseTimes: [], startT: null, timeline: [] };
}

function bump(key, t) {
  if (stats.startT == null) return;
  const i = Math.max(0, Math.floor((t - stats.startT) / R.bucketSec));
  while (stats.timeline.length <= i) stats.timeline.push({ nearMisses: 0, slowdowns: 0, alerts: 0, falls: 0 });
  stats.timeline[i][key]++;
}

function partName(field) {
  if (IMU.includes(field)) return 'motion sensor';
  if (field.startsWith('rssi_v')) return `Bluetooth link to Vehicle ${field.slice(6)}`;
  return PARTS[field] ?? field;
}

const partsOf = (fields) => [...new Set(fields.map(partName))];

function elapsed(node, t) {
  return node.t ? Math.min(Math.max(t - node.t, 0), 1) : 0;
}

function batteryEta(node, limit) {
  const start = node.batteryStart;
  if (!start || node.battery == null || node.t - start.t < 20) return null;
  const rate = (start.value - node.battery) / (node.t - start.t);
  return rate > 0 ? round(Math.max(node.battery - limit, 0) / rate / 60, 1) : null;
}

const rounded = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, round(v, 1)]));

function addEvent(level, type, text, t, refs = {}) {
  unshiftLimited(events, { id: ++seq, level, type, text, t: round(t, 1), at: Date.now(), ...refs }, 200);
}

function rssiToDistance(rssi) {
  if (rssi == null || rssi <= Z.rssiFloor) return null;
  return round(10 ** ((Z.txPower - rssi) / (10 * Z.pathLoss)));
}

function envelopeFor(speed, { vehicle } = NORMAL) {
  const s = Math.abs(speed);
  const parts = { base: vehicle.baseRadius, reaction: round(s * vehicle.reactionTime), braking: round((s * s) / (2 * vehicle.deceleration)) };
  return { total: round(parts.base + parts.reaction + parts.braking), parts };
}

function inspect(node, type, msg, t, refs) {
  const bad = {};
  for (const field of REQUIRED[type]) if (msg[field] == null || msg[field] === '') bad[field] = true;
  for (const [field, raw] of Object.entries(msg)) {
    const limit = config.limits[limitKey(field)];
    if (!limit || META.has(field) || raw == null || raw === '') continue;
    const invalid = (value) => !Number.isFinite(Number(value)) || value < limit[0] || value > limit[1];
    if ([].concat(raw).some(invalid)) bad[field] = true;
  }
  for (const part of partsOf(Object.keys(bad).filter((f) => !node.faults[f]))) {
    stats.faults++;
    node.faultCount++;
    addEvent('warning', 'fault', `${node.name}: ${part} not working`, t, refs);
  }
  for (const part of partsOf(Object.keys(node.faults).filter((f) => !bad[f]))) addEvent('info', 'fault', `${node.name}: ${part} working again`, t, refs);
  for (const field of Object.keys(bad)) msg[field] = null;
  node.faults = bad;
}

function estimateSpeed(v, dt) {
  const predicted = v.speed + v.ax * dt;
  const fromPwm = v.pwm == null ? null : (v.pwm / 255) * v.maxSpeed;
  let speed = fromPwm == null ? predicted : predicted + V.speedBlend * (fromPwm - predicted);
  if (v.pwm === 0 && (v.source === 'hardware' || Math.abs(v.ax) < V.stillAccel)) speed = 0;
  return round(Math.min(Math.max(speed, 0), v.maxSpeed));
}

function warningFor(speed, rules = NORMAL) {
  const { warningTime, warningGap, bluetoothRange } = rules.zones;
  return round(Math.min(envelopeFor(speed, rules).total + speed * warningTime + warningGap, bluetoothRange));
}

function updateZones(v) {
  const rules = rulesFor(v);
  const env = envelopeFor(v.speed, rules);
  v.envelope = env.total;
  v.envelopeParts = env.parts;
  v.warning = warningFor(v.warnSpeed, rules);
}

function updateRadius(w) {
  const { worker } = rulesFor(w);
  w.radius = round(worker.baseRadius + (worker.activityRadius[w.activity] ?? 0));
}

function moveAlongPath(v, dt) {
  if (!v.home || !v.path || !v.pwm) return v.home;
  const [from, to] = v.path;
  const { heading } = v.home;
  const x = v.home.x + (heading === 180 ? -1 : 1) * v.speed * dt;
  v.home = { ...v.home, x: round(Math.min(Math.max(x, from), to), 3), heading: x >= to ? 180 : x <= from ? 0 : heading };
  return v.home;
}

function updateVehicle(v, msg, t) {
  if (v.offline) {
    v.offline = false;
    addEvent('info', 'connection', `${v.name} back online`, t, { vehicleId: v.id });
  }
  const dt = elapsed(v, t);
  v.stateTime[v.command] += dt;
  v.distance += v.speed * dt;
  v.messages++;
  v.reading = reading(msg);
  inspect(v, 'vehicle', msg, t, { vehicleId: v.id });
  v.ax = num(msg.ax) ?? 0;
  v.pwm = num(msg.motor_pwm);
  v.speed = estimateSpeed(v, v.t ? Math.min(Math.max(t - v.t, 0), 1) : 0);
  const given = position(msg);
  v.pos = given ?? moveAlongPath(v, dt);
  v.posEstimated = !given && !!v.pos;
  v.ultrasonic = num(msg.ultrasonic_distance);
  v.battery = num(msg.battery);
  if (v.battery != null && !v.batteryStart) v.batteryStart = { t, value: v.battery };
  if (v.battery != null && !v.lowBattery && v.battery < V.lowBattery) {
    v.lowBattery = true;
    addEvent('danger', 'vehicle-battery', `${v.name}: battery critical (${Math.floor(v.battery)}%), send for charging`, t, { vehicleId: v.id });
  } else if (v.battery != null && v.lowBattery && v.battery >= V.lowBattery + 2) {
    v.lowBattery = false;
  }
  v.warnSpeed = v.command === 'RUN' ? v.speed : Math.max(v.warnSpeed, v.speed);
  updateZones(v);
  v.t = t;
  v.lastSeen = msg.receivedAt;
  pushLimited(v.history.speed, round(v.speed), HISTORY);
  pushLimited(v.history.accel, round(v.ax), HISTORY);
  if (Math.abs(v.ax) >= V.harshAccel && t - v.lastHarshT > 3) {
    v.lastHarshT = t;
    const kind = v.ax < 0 ? 'Harsh braking' : 'Harsh acceleration';
    unshiftLimited(v.accelEvents, { t: round(t, 1), at: Date.now(), kind, value: round(v.ax), speed: round(v.speed) }, 30);
    addEvent('warning', 'accel', `${v.name}: ${kind.toLowerCase()}`, t, { vehicleId: v.id });
  }
}

function samplesOf(msg) {
  const axes = IMU.map((k) => (msg[k] == null ? null : [].concat(msg[k]).map(Number)));
  if (axes.some((a) => !a || !a.every(Number.isFinite))) return null;
  const count = Math.min(...axes.map((a) => a.length));
  const step = 1000 / W.imuHz;
  const parsed = typeof msg.timestamp === 'number' ? msg.timestamp : Date.parse(String(msg.timestamp).replace(' ', 'T'));
  const t0 = Number.isFinite(parsed) ? parsed : msg.receivedAt;
  return Array.from({ length: count }, (_, i) => ({
    sequence_id: Math.round(t0 / step) + i,
    timestamp_ms: t0 + i * step,
    ...Object.fromEntries(IMU.map((k, j) => [k, axes[j][i]])),
  }));
}

function markFall(w, t) {
  w.fallT = t;
  w.sos = false;
  w.window = [];
  w.moveSince = null;
  w.pendingFall = null;
  stats.falls++;
  w.falls++;
  bump('falls', t);
  addEvent('danger', 'fall', `${w.name} has fallen`, t, { workerId: w.id });
}

function onPredictions(w, predictions, t) {
  for (const p of predictions) {
    if (p.fall_score == null) {
      w.flagRun = 0;
      continue;
    }
    w.fallScore = round(p.fall_score);
    w.flagRun = p.fall_score >= M.threshold ? w.flagRun + 1 : 0;
    if (w.flagRun === M.windows && w.fallT == null && !w.pendingFall && t - w.recoveredT >= M.cooldownSec && t - w.impactT <= W.fallImpactSec) w.pendingFall = { t };
  }
}

function updateWorker(w, msg, t) {
  if (w.offline) {
    w.offline = false;
    Object.values(vehicles).forEach((v) => delete v.lostBands[w.id]);
    addEvent('info', 'band', `${w.name}: band back online`, t, { workerId: w.id });
  }
  const dt = elapsed(w, t);
  w.activityTime[w.activity] += dt;
  if (w.alert !== 'NONE') w.exposure[w.alert === 'DANGER' ? 'danger' : 'warning'] += dt;
  w.messages++;
  w.reading = reading(msg);
  w.pos = position(msg);
  inspect(w, 'worker', msg, t, { workerId: w.id });
  for (const n of vehicleNodes) {
    const raw = num(msg[n.rssiKey]);
    const previous = w.rssi[n.rssiKey];
    if (raw == null || raw <= Z.rssiFloor) w.rssi[n.rssiKey] = null;
    else w.rssi[n.rssiKey] = previous == null ? raw : round(previous + Z.rssiSmoothing[raw > previous ? 'closer' : 'further'] * (raw - previous), 1);
    const recent = (w.recent[n.rssiKey] ??= []);
    recent.push({ t, d: rssiToDistance(w.rssi[n.rssiKey]) });
    while (t - recent[0].t >= Z.goodNewsSec) recent.shift();
    const known = recent.filter((r) => r.d != null).map((r) => r.d);
    w.estimates[n.rssiKey] = known.length ? Math.min(...known) : null;
  }
  w.t = t;
  w.lastSeen = msg.receivedAt;
  w.battery = num(msg.battery);
  if (w.battery != null && !w.batteryStart) w.batteryStart = { t, value: w.battery };
  if (w.battery != null && !w.lowBattery && w.battery < W.lowBattery) {
    w.lowBattery = true;
    addEvent('warning', 'battery', `${w.name}: band battery low (${Math.floor(w.battery)}%)`, t, { workerId: w.id });
  } else if (w.battery != null && w.lowBattery && w.battery >= W.lowBattery + 2) {
    w.lowBattery = false;
  }

  const samples = samplesOf(msg);
  if (!samples?.length) return null;
  const magnitudes = samples.map((s) => Math.hypot(s.ax, s.ay, s.az));
  magnitudes.forEach((m) => pushLimited(w.window, m, W.window));
  const peak = Math.max(...magnitudes);
  if (peak >= W.fallImpact) w.impactT = t;
  pushLimited(w.history.accel, round(peak), HISTORY);
  w.accel = round(magnitudes[magnitudes.length - 1]);
  w.motion = w.window.length > 2 ? round(std(w.window)) : 0;
  const moving = w.motion > W.walkStd;

  if (w.fallT == null) {
    if (!w.pendingFall && !fallModel.isAvailable() && peak >= W.fallThreshold) w.pendingFall = { t };
    const still = w.window.slice(-W.fallStillSec * W.imuHz);
    if (w.pendingFall && t > w.pendingFall.t && still.length === W.fallStillSec * W.imuHz && std(still) < W.walkStd) markFall(w, t);
    else if (w.pendingFall && t - w.pendingFall.t > W.fallConfirmSec) w.pendingFall = null;
  } else if (w.fallT != null) {
    w.moveSince = moving ? w.moveSince ?? t : null;
    if (t - w.fallT > W.recoverGraceSec && w.moveSince != null && t - w.moveSince >= W.recoverMoveSec) {
      w.fallT = null;
      w.sos = false;
      w.recoveredT = t;
      w.flagRun = 0;
      addEvent('info', 'recovered', `${w.name} is moving again`, t, { workerId: w.id });
    } else if (!w.sos && t - w.fallT >= W.sosAfterSec) {
      w.sos = true;
      stats.sos++;
      w.sosCount++;
      addEvent('danger', 'sos', `${w.name} is not moving after a fall, send help`, t, { workerId: w.id });
    }
  }

  w.activity = w.fallT != null ? 'fall' : w.motion > W.runStd ? 'running' : moving ? 'walking' : 'idle';
  updateRadius(w);
  return samples;
}

function track(p, t) {
  const key = `${p.vehicleId}|${p.workerId}`;
  let item = active[key];
  if (ZONE_RANK[p.zone] >= ZONE_RANK.warning) {
    if (!item) {
      item = {
        id: ++seq,
        vehicleId: p.vehicleId,
        vehicleName: p.vehicleName,
        workerId: p.workerId,
        workerName: p.workerName,
        startT: t,
        startedAt: Date.now(),
        peak: p.zone,
        minDistance: p.distance,
        steps: [p.zone],
      };
      active[key] = item;
    }
    item.zone = p.zone;
    item.los = p.los;
    item.distance = p.distance;
    item.estimate = p.estimate;
    item.minDistance = Math.min(item.minDistance, p.distance);
    if (ZONE_RANK[p.zone] > ZONE_RANK[item.peak]) item.peak = p.zone;
    if (item.steps[item.steps.length - 1] !== p.zone && item.steps.length < 8) item.steps.push(p.zone);
    item.duration = round(t - item.startT, 1);
    item.clearSince = null;
  } else if (item) {
    if (item.clearSince == null) item.clearSince = t;
    else if (t - item.clearSince >= Z.clearHoldSec) {
      item.endT = t;
      item.endedAt = Date.now();
      item.duration = round(item.clearSince - item.startT, 1);
      delete active[key];
      if (item.duration >= 1) unshiftLimited(history, item, 100);
    }
  }
}

function setCommand(v, command, reason, t, triggerSentAt, worst, kind) {
  const previous = v.command;
  v.command = command;
  v.commandT = t;
  v.reason = reason;
  v.speedLimit = config.commands[command];
  const cmd = { action: command, speedLimit: v.speedLimit, reason, envelope: v.envelope, warning: v.warning, t: round(t, 1), triggerSentAt };
  unshiftLimited(v.commands, { ...cmd, at: Date.now() }, 30);
  if (triggerSentAt) mqtt.publish(`${config.topicPrefix}/${v.id}/cmd`, { vehicleId: v.id, ...cmd });

  const refs = { vehicleId: v.id, workerId: worst?.workerId };
  if (command === 'STOP' && worst?.zone === 'danger') {
    stats.nearMisses++;
    v.nearMisses++;
    workers[worst.workerId].nearMisses++;
    bump('nearMisses', t);
    addEvent('danger', 'stop', `${v.name} stopped: ${worst.workerName} in its path, ${round(worst.distance, 1)} m away`, t, refs);
  } else if (kind === 'obstacle') {
    addEvent('warning', 'obstacle', `${v.name} ${command === 'STOP' ? 'stopped' : 'slowed'}: obstacle ahead, ${v.ultrasonic} m`, t, refs);
  } else if (command === 'SLOW' && worst?.zone === 'warning') {
    const item = active[`${v.id}|${worst.workerId}`];
    if (item && !item.slowLogged) {
      item.slowLogged = true;
      stats.slowdowns++;
      v.slowdowns++;
      bump('slowdowns', t);
      addEvent('warning', 'slow', `${v.name} slowed: ${reason}`, t, refs);
    }
  }
  if (previous === 'STOP' && command !== 'STOP') addEvent('info', 'resume', `${v.name} moving again (${command === 'SLOW' ? 'half speed' : 'full speed'})`, t, refs);
}

function setAlert(w, alert, reason, t, triggerSentAt, vehicleId) {
  w.alert = alert;
  w.alertT = t;
  w.alertReason = reason;
  w.alertVehicleId = alert === 'NONE' ? null : vehicleId;
  if (alert !== 'NONE') {
    stats.bandAlerts++;
    w.alertsReceived++;
    bump('alerts', t);
  }
  if (triggerSentAt) mqtt.publish(`${config.topicPrefix}/${w.id}/cmd`, { workerId: w.id, action: alert, vehicleId, reason, t: round(t, 1), triggerSentAt });
}

function zoneOf(p, previous, zones, sonarOnly) {
  const margin = (zone) => (ZONE_RANK[previous] >= ZONE_RANK[zone] ? zones.hysteresis : 0);
  if (p.estimate == null || p.estimate > zones.bluetoothRange + margin('detected')) return 'clear';
  if (p.los && p.distance <= p.limit + margin('danger')) return 'danger';
  if ((p.los || !sonarOnly) && p.distance <= p.warnLimit + margin('warning')) return 'warning';
  return 'detected';
}

function evaluate(t, triggerSentAt) {
  const liveWorkers = Object.values(workers).filter((w) => w.lastSeen && !w.offline);
  Object.values(workers).forEach((w) => (w.pairs = []));

  for (const v of Object.values(vehicles)) {
    if (!v.lastSeen || v.offline) continue;
    const { zones } = rulesFor(v);
    const sonarOnly = onTable(v);
    const pairs = liveWorkers.filter((w) => w.source === v.source).map((w) => {
      const estimate = w.estimates[v.rssiKey] ?? null;
      return {
        vehicleId: v.id,
        vehicleName: v.name,
        workerId: w.id,
        workerName: w.name,
        estimate,
        distance: estimate,
        los: false,
        zone: 'clear',
        limit: round(v.envelope + w.radius),
        warnLimit: round(Math.min(v.warning + w.radius, zones.bluetoothRange)),
      };
    });
    const sensing = v.ultrasonic != null && v.ultrasonic < V.maxUltrasonic;
    const gap = (p) => Math.abs(v.ultrasonic - p.estimate);
    const front = sensing
      ? pairs.filter((p) => p.estimate != null && p.estimate <= zones.bluetoothRange && (sonarOnly || gap(p) <= zones.losTolerance)).sort((a, b) => gap(a) - gap(b))[0]
      : null;
    if (front) {
      front.los = true;
      front.distance = v.ultrasonic;
    }
    pairs.forEach((p) => {
      p.zone = zoneOf(p, v.zones[p.workerId], zones, sonarOnly);
      v.zones[p.workerId] = p.zone;
      if (sonarOnly && !p.los) p.distance = p.estimate = null;
    });
    const obstacle = !front && sensing;
    const worst = pairs.reduce((a, p) => (!a || ZONE_RANK[p.zone] > ZONE_RANK[a.zone] ? p : a), null);
    const fallen = pairs.find((p) => workers[p.workerId].fallT != null && ZONE_RANK[p.zone] >= ZONE_RANK.warning);
    if (fallen && v.heldFor !== fallen.workerId) {
      v.heldFor = fallen.workerId;
      addEvent('danger', 'hold', `${v.name} kept stopped: ${fallen.workerName} has fallen nearby`, t, { vehicleId: v.id, workerId: fallen.workerId });
    }
    if (v.heldFor && workers[v.heldFor].fallT == null) v.heldFor = null;
    const lost = Object.keys(v.lostBands).map((id) => workers[id].name);

    let command = 'RUN';
    let reason = 'Path clear';
    let kind = 'clear';
    if (worst?.zone === 'danger') [command, reason, kind] = ['STOP', `${worst.workerName} ${v.heldFor === worst.workerId ? 'has fallen in its path' : 'in path'}`, 'worker'];
    else if (v.heldFor) [command, reason, kind] = ['STOP', `${workers[v.heldFor].name} has fallen nearby`, 'fallen'];
    else if (obstacle && v.ultrasonic <= v.envelope) [command, reason, kind] = ['STOP', 'Obstacle ahead', 'obstacle'];
    else if (worst?.zone === 'warning') [command, reason, kind] = ['SLOW', worst.los ? `${worst.workerName} ahead in warning zone` : `${worst.workerName} nearby, not in front`, 'worker'];
    else if (obstacle && v.ultrasonic <= v.warning) [command, reason, kind] = ['SLOW', 'Obstacle ahead', 'obstacle'];
    else if (lost.length) [command, reason, kind] = ['SLOW', `Lost contact with ${lost.join(' and ')}'s band nearby`, 'lost'];
    else if (Object.keys(v.faults).length) [command, reason, kind] = ['SLOW', `Sensor problem: ${partsOf(Object.keys(v.faults)).join(', ')}`, 'fault'];
    else if (worst?.zone === 'detected') reason = `${worst.workerName} in range, path clear`;

    v.pairs = pairs;
    for (const p of pairs) {
      workers[p.workerId].pairs.push(p);
      track(p, t);
    }
    const downgrade = COMMAND_RANK[command] < COMMAND_RANK[v.command];
    if (downgrade && t - v.commandT < Z.commandHoldSec) continue;
    if (command !== v.command) setCommand(v, command, reason, t, triggerSentAt, worst, kind);
    else [v.reason, v.commandT] = [reason, t];
  }

  for (const w of liveWorkers) {
    const worst = w.pairs.reduce((a, p) => (!a || ZONE_RANK[p.zone] > ZONE_RANK[a.zone] ? p : a), null);
    const alert = worst ? ALERT_FOR_ZONE[worst.zone] : 'NONE';
    if (ALERT_RANK[alert] < ALERT_RANK[w.alert] && t - w.alertT < Z.commandHoldSec) continue;
    const reason = alert === 'NONE' ? null : `${worst.vehicleName} ${alert === 'DANGER' ? 'about to hit you' : 'approaching'}`;
    if (alert !== w.alert) setAlert(w, alert, reason, t, triggerSentAt, worst?.vehicleId);
    else if (alert !== 'NONE') [w.alertReason, w.alertVehicleId, w.alertT] = [reason, worst.vehicleId, t];
  }
}

function resendCommands() {
  for (const v of Object.values(vehicles)) {
    if (v.source !== 'hardware' || !v.lastSeen) continue;
    mqtt.publish(`${config.topicPrefix}/${v.id}/cmd`, { vehicleId: v.id, action: v.command, speedLimit: v.speedLimit, reason: v.reason, repeat: true });
  }
  for (const w of Object.values(workers)) {
    if (w.source !== 'hardware' || !w.lastSeen) continue;
    mqtt.publish(`${config.topicPrefix}/${w.id}/cmd`, { workerId: w.id, action: w.alert, vehicleId: w.alertVehicleId, reason: w.alertReason, repeat: true });
  }
}

function ingest(topic, msg) {
  if (topic.endsWith('/cmd')) {
    if (msg.triggerSentAt) pushLimited(stats.responseTimes, Date.now() - msg.triggerSentAt, 50);
    return;
  }
  msg.nodeId = msg.nodeId ?? topic.split('/')[1];
  const t = msg.receivedAt / 1000;
  stats.startT ??= t;
  stats.lastT = t;
  const w = workers[msg.nodeId];
  let pending;
  if (vehicles[msg.nodeId]) updateVehicle(vehicles[msg.nodeId], msg, t);
  else if (w) {
    const samples = updateWorker(w, msg, t);
    if (samples) pending = fallModel.predict(w.id, samples).then((predictions) => predictions && onPredictions(w, predictions, t));
  } else return;
  evaluate(t, msg.receivedAt);
  return pending;
}

function checkHealth(now, feedActive) {
  const limit = config.health.offlineAfterSec * 1000;
  const elapsedSec = now / 1000;
  const watched = (n) => n.lastSeen && !n.offline && (feedActive || n.source === 'hardware') && now - n.lastSeen > limit;
  for (const v of Object.values(vehicles)) {
    if (!watched(v)) continue;
    v.offline = true;
    v.pairs = [];
    setCommand(v, 'STOP', 'Connection lost (fail-safe)', elapsedSec);
    addEvent('danger', 'connection', `${v.name}: lost connection, stopped for safety`, elapsedSec, { vehicleId: v.id });
  }
  for (const w of Object.values(workers)) {
    if (!watched(w)) continue;
    w.offline = true;
    addEvent('warning', 'band', `${w.name}: band disconnected`, elapsedSec, { workerId: w.id });
    for (const p of w.pairs.filter((x) => ZONE_RANK[x.zone] >= ZONE_RANK.warning)) {
      vehicles[p.vehicleId].lostBands[w.id] = true;
      addEvent('warning', 'band', `${p.vehicleName}: lost contact with ${w.name}'s band nearby, kept slow`, elapsedSec, { vehicleId: p.vehicleId, workerId: w.id });
    }
  }
}

function placeWorker(w) {
  if (w.pos || !w.home || !w.lastSeen) return { pos: w.pos, posEstimated: false };
  const near = w.pairs
    .filter((p) => p.zone !== 'clear' && vehicles[p.vehicleId].pos)
    .sort((a, b) => a.distance - b.distance)[0];
  if (!near) return { pos: w.home, posEstimated: false };
  const v = vehicles[near.vehicleId].pos;
  const distance = near.distance ?? T.displayRange;
  const angle = ((v.heading ?? 0) * Math.PI) / 180;
  return { pos: { x: round(v.x + Math.cos(angle) * distance), y: round(v.y + Math.sin(angle) * distance) }, posEstimated: true };
}

function vehicleView(v) {
  const { rssiKey, lastHarshT, batteryStart, zones, home, path, maxSpeed, ...view } = v;
  return {
    ...view,
    range: onTable(v) ? T.displayRange : Z.bluetoothRange,
    lostBands: Object.keys(v.lostBands),
    online: !!v.lastSeen && !v.offline,
    problems: partsOf(Object.keys(v.faults)),
    stateTime: rounded(v.stateTime),
    distance: round(v.distance, 1),
    batteryEtaMin: batteryEta(v, V.lowBattery),
  };
}

function workerView(w) {
  const { window, fallT, rssi, recent, estimates, flagRun, pendingFall, impactT, moveSince, recoveredT, batteryStart, home, ...view } = w;
  return {
    ...view,
    ...placeWorker(w),
    online: !!w.lastSeen && !w.offline,
    problems: partsOf(Object.keys(w.faults)),
    pairs: [...w.pairs].sort((a, b) => (a.estimate ?? 99) - (b.estimate ?? 99)),
    activityTime: rounded(w.activityTime),
    exposure: rounded(w.exposure),
    batteryEtaMin: batteryEta(w, W.lowBattery),
  };
}

function snapshot() {
  const vehicleList = vehicleNodes.map((n) => vehicleView(vehicles[n.id]));
  const workerList = workerNodes.map((n) => workerView(workers[n.id]));
  const times = stats.responseTimes;
  return {
    vehicles: vehicleList,
    workers: workerList,
    interactions: {
      active: Object.values(active).sort((a, b) => ZONE_RANK[b.zone] - ZONE_RANK[a.zone] || b.duration - a.duration),
      history: history.slice(0, 50),
    },
    events,
    stats: {
      vehiclesActive: vehicleList.filter((v) => v.online).length,
      vehiclesTotal: vehicleList.length,
      workersOnShift: workerList.filter((w) => w.online).length,
      workersTotal: workerList.length,
      nearMisses: stats.nearMisses,
      falls: stats.falls,
      bandAlerts: stats.bandAlerts,
      slowdowns: stats.slowdowns,
      sos: stats.sos,
      faults: stats.faults,
      score: Math.max(0, 100 - stats.nearMisses * R.score.nearMiss - stats.falls * R.score.fall - stats.sos * R.score.sos),
      timeline: stats.timeline,
      startT: stats.startT,
      elapsed: stats.startT == null ? 0 : round(stats.lastT - stats.startT, 1),
      avgResponseMs: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null,
    },
  };
}

reset();

function setTableMode(on) {
  tableMode = on;
  for (const v of Object.values(vehicles).filter((x) => x.source === 'hardware')) {
    v.zones = {};
    updateZones(v);
  }
  Object.values(workers).filter((x) => x.source === 'hardware').forEach(updateRadius);
}

const isTableMode = () => tableMode;

function isOnline(id) {
  const node = vehicles[id] || workers[id];
  return !!node && !!node.lastSeen && !node.offline;
}

module.exports = { reset, ingest, checkHealth, snapshot, isOnline, resendCommands, setTableMode, isTableMode };
