const fs = require('fs');
const path = require('path');
const mqtt = require('mqtt');
const config = require('./config');

const certDir = path.join(__dirname, '..', 'certs');
const listeners = [];
let client = null;
let connected = false;

function readFirst(dir, names) {
  for (const name of names) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) return fs.readFileSync(file);
  }
  return null;
}

function dispatch(topic, text) {
  let message;
  try {
    message = JSON.parse(text);
  } catch {
    return;
  }
  listeners.forEach((fn) => fn(topic, message));
}

function startLocalBroker() {
  const aedes = require('aedes')();
  const port = config.localBrokerPort;
  require('net').createServer(aedes.handle).listen(port);
  console.log(`Mock mode: local MQTT broker on mqtt://localhost:${port} (run the sender with --local)`);
  return mqtt.connect(`mqtt://localhost:${port}`, { clientId: config.cloud.clientId });
}

function connectAws() {
  const { clientId, certFolder } = config.cloud;
  const dir = path.join(certDir, certFolder);
  const cert = readFirst(dir, ['certificate.pem.crt', 'cert.pem', 'certificate.pem']);
  const key = readFirst(dir, ['private.pem.key', 'private.key', 'private.pem']);
  const ca = readFirst(certDir, ['AmazonRootCA1.pem']);
  if (!cert || !key || !ca) {
    console.warn(`Certificates not found. Expected certs/AmazonRootCA1.pem and certs/${certFolder}/certificate.pem.crt + private.pem.key`);
    return null;
  }
  const port = config.mqttPort || 443;
  console.log(`Connecting to ${config.iotEndpoint} on port ${port} as ${clientId}…`);
  return mqtt.connect(`mqtts://${config.iotEndpoint}:${port}`, {
    ALPNProtocols: port === 443 ? ['x-amzn-mqtt-ca'] : undefined,
    clientId,
    cert,
    key,
    ca,
    protocolVersion: 4,
    keepalive: 30,
    reconnectPeriod: 5000,
    clean: true,
  });
}

function init() {
  client = config.mock ? startLocalBroker() : connectAws();
  if (!client) return;
  const p = config.topicPrefix;
  const topics = [`${p}/+/telemetry`, `${p}/+/cmd`, `${p}/sender/session`];

  client.on('connect', () => {
    connected = true;
    console.log(`Connected as ${config.cloud.clientId}`);
    client.subscribe(topics, (err) => {
      if (err) console.error(`Subscribe failed: ${err.message}`);
      else console.log(`Listening to ${topics.join(', ')}`);
    });
  });
  client.on('close', () => (connected = false));
  client.on('error', (err) => console.error(`MQTT: ${err.message}`));
  client.on('message', (topic, buffer) => dispatch(topic, buffer.toString()));
}

function publish(topic, payload) {
  if (connected) client.publish(topic, JSON.stringify(payload));
}

function isConnected() {
  return connected;
}

function onMessage(fn) {
  listeners.push(fn);
}

module.exports = { init, publish, isConnected, onMessage };
