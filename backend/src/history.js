const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand, BatchWriteCommand, GetCommand, QueryCommand, ScanCommand } = require('@aws-sdk/lib-dynamodb');
const config = require('./config');

const H = config.history;
const enabled = !!H.enabled && (!config.mock || !!H.endpoint);
const db = enabled
  ? DynamoDBDocumentClient.from(new DynamoDBClient({ region: H.region, ...(H.endpoint && { endpoint: H.endpoint }) }), {
      marshallOptions: { removeUndefinedValues: true },
    })
  : null;

const EVENT = ['id', 'level', 'type', 'text', 't', 'at', 'vehicleId', 'workerId'];
const INTERACTION = ['id', 'vehicleId', 'vehicleName', 'workerId', 'workerName', 'startT', 'endT', 'startedAt', 'endedAt', 'peak', 'minDistance', 'duration', 'steps'];
const SUMMARY = ['score', 'nearMisses', 'falls', 'sos', 'bandAlerts', 'slowdowns', 'faults'];
const VEHICLE = ['id', 'name', 'source', 'nearMisses', 'slowdowns', 'stateTime', 'distance'];
const WORKER = ['id', 'name', 'source', 'nearMisses', 'exposure', 'alertsReceived', 'falls'];
const LIST = ['shiftId', 'startedAt', 'endedAt', 'savedAt', 'source', 'pack', 'elapsed', 'summary'];
const MAX_QUEUE = 10000;

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] != null).map((k) => [k, obj[k]]));

const status = { enabled, ok: enabled, error: null, savedAt: null, shiftId: null };
let shift = null;
let queue = [];
const pending = new Map();
let busy = false;

function startShift(meta = {}) {
  shift = { id: new Date().toISOString(), startedAt: Date.now(), endedAt: null, meta, saved: new Set() };
  status.shiftId = shift.id;
}

function endShift() {
  if (shift) shift.endedAt = Date.now();
}

function record(snap) {
  if (!shift) startShift({ source: 'live' });
  const { stats } = snap;
  const add = (items, kind, keys) => {
    for (const item of items) {
      if (shift.saved.has(item.id)) continue;
      shift.saved.add(item.id);
      queue.push({ shiftId: shift.id, kind, ...pick(item, keys) });
    }
  };
  add([...snap.events].reverse(), 'event', EVENT);
  add([...snap.interactions.history].reverse(), 'interaction', INTERACTION);
  if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
  pending.set(shift.id, {
    shiftId: shift.id,
    startedAt: shift.startedAt,
    endedAt: shift.endedAt,
    savedAt: Date.now(),
    ...shift.meta,
    startT: stats.startT,
    elapsed: stats.elapsed,
    bucketSec: config.report.bucketSec,
    summary: pick(stats, SUMMARY),
    timeline: stats.timeline.slice(0, H.maxBuckets),
    vehicles: snap.vehicles.map((v) => pick(v, VEHICLE)),
    workers: snap.workers.map((w) => pick(w, WORKER)),
  });
}

async function flush() {
  busy = true;
  try {
    for (const [id, item] of pending) {
      await db.send(new PutCommand({ TableName: H.shiftsTable, Item: item }));
      if (pending.get(id) === item) pending.delete(id);
    }
    while (queue.length) {
      const batch = queue.slice(0, 25);
      const res = await db.send(new BatchWriteCommand({ RequestItems: { [H.eventsTable]: batch.map((Item) => ({ PutRequest: { Item } })) } }));
      queue.splice(0, batch.length);
      const left = res.UnprocessedItems?.[H.eventsTable] ?? [];
      if (left.length) {
        queue.unshift(...left.map((r) => r.PutRequest.Item));
        break;
      }
    }
    Object.assign(status, { ok: true, error: null, savedAt: Date.now() });
  } catch (err) {
    const reason = err.message || err.code || err.name;
    if (status.ok) console.error(`History not being saved: ${reason}`);
    Object.assign(status, { ok: false, error: reason });
  } finally {
    busy = false;
  }
}

function save(snap) {
  if (!enabled || (!shift && snap.stats.startT == null)) return;
  record(snap);
  if (!busy) flush();
}

async function all(command) {
  const items = [];
  let ExclusiveStartKey;
  do {
    command.input.ExclusiveStartKey = ExclusiveStartKey;
    const res = await db.send(command);
    items.push(...res.Items);
    ExclusiveStartKey = res.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

async function listShifts() {
  const names = Object.fromEntries(LIST.map((name, i) => [`#a${i}`, name]));
  const items = await all(new ScanCommand({ TableName: H.shiftsTable, ProjectionExpression: Object.keys(names).join(', '), ExpressionAttributeNames: names }));
  return items.map((s) => ({ ...s, current: s.shiftId === status.shiftId })).sort((a, b) => b.startedAt - a.startedAt);
}

async function getShift(id) {
  const { Item } = await db.send(new GetCommand({ TableName: H.shiftsTable, Key: { shiftId: id } }));
  if (!Item) return null;
  const records = await all(new QueryCommand({
    TableName: H.eventsTable,
    KeyConditionExpression: 'shiftId = :id',
    ExpressionAttributeValues: { ':id': id },
    ScanIndexForward: false,
  }));
  return {
    ...Item,
    current: id === status.shiftId,
    events: records.filter((r) => r.kind === 'event'),
    interactions: records.filter((r) => r.kind === 'interaction'),
  };
}

module.exports = { status, startShift, endShift, save, listShifts, getShift };
