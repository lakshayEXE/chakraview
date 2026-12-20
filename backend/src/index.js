const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const auth = require('./auth');
const config = require('./config');
const mqtt = require('./mqtt');
const engine = require('./engine');
const fallModel = require('./fall-model');
const history = require('./history');
const routes = require('./routes');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
auth.protectSockets(io);

app.use(express.json());
app.use('/api', routes);
app.use('/api', (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status ?? 500;
  if (status >= 500) console.error(`Request failed: ${err.message}`);
  res.status(status).json({ error: err.public ? err.public : status >= 500 ? 'Something went wrong on the server' : 'The request was not valid' });
});

const dist = path.join(__dirname, '..', '..', 'frontend', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) return res.sendFile(path.join(dist, 'index.html'));
    next();
  });
}

const sessionTopic = `${config.topicPrefix}/sender/session`;
let feed = { active: false, startedAt: null, endedAt: null, steps: 0, intervalSec: null, received: 0 };

function payload() {
  return {
    ...engine.snapshot(),
    feed,
    nodes: config.nodes.map((n) => ({
      id: n.id,
      name: n.name,
      type: n.type,
      source: n.source,
      thingName: n.thingName,
      connected: engine.isOnline(n.id),
    })),
    settings: {
      mock: config.mock,
      endpoint: config.iotEndpoint,
      clientId: config.cloud.clientId,
      cloudConnected: mqtt.isConnected(),
      tableMode: engine.isTableMode(),
      bluetoothRange: config.zones.bluetoothRange,
      warningTime: config.zones.warningTime,
      warningGap: config.zones.warningGap,
      maxUltrasonic: config.vehicle.maxUltrasonic,
      fallModel: { connected: fallModel.isAvailable(), threshold: config.ml.threshold, windows: config.ml.windows },
      lowBattery: { vehicle: config.vehicle.lowBattery, worker: config.worker.lowBattery },
      report: config.report,
      history: { enabled: history.status.enabled, ok: history.status.ok },
      floor: config.floor,
    },
  };
}

let clock = { realBase: Date.now(), base: Date.now(), speed: 1 };
const simNow = () => clock.base + (Date.now() - clock.realBase) * clock.speed;

function onSession(msg) {
  if (msg.event === 'start') {
    history.save(payload());
    clock = { realBase: Date.now(), base: Date.now(), speed: Number(msg.speed) > 0 ? Number(msg.speed) : 1 };
    engine.reset();
    feed = { active: true, startedAt: Date.now(), endedAt: null, steps: msg.steps ?? 0, intervalSec: msg.intervalSec ?? null, pack: msg.pack ?? null, received: 0 };
    history.startShift({ source: 'sender', pack: feed.pack, steps: feed.steps, intervalSec: feed.intervalSec });
    console.log(`Sender started: ${feed.steps} steps every ${feed.intervalSec} s`);
  } else if (msg.event === 'end') {
    clock = { realBase: Date.now(), base: simNow(), speed: 1 };
    feed = { ...feed, active: false, endedAt: Date.now() };
    history.endShift();
    history.save(payload());
    console.log('Sender finished');
  }
}

mqtt.onMessage((topic, msg) => {
  if (topic === sessionTopic) return onSession(msg);
  msg.receivedAt = simNow();
  if (topic.endsWith('/telemetry')) feed.received++;
  engine.ingest(topic, msg);
});
mqtt.init();
fallModel.start();

setInterval(() => {
  engine.checkHealth(simNow(), feed.active);
  io.emit('state', payload());
}, 250);

setInterval(engine.resendCommands, config.health.resendSec * 1000);
setInterval(() => history.save(payload()), config.history.saveEverySec * 1000);

io.on('connection', (socket) => socket.emit('state', payload()));

server.listen(config.port, () => {
  console.log(`CHAKRAVIEW backend on http://localhost:${config.port}${config.mock ? ' (mock mode)' : ''}`);
});
