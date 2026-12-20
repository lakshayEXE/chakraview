export const fmt = (value, digits = 1) => (value == null || Number.isNaN(Number(value)) ? '–' : Number(value).toFixed(digits));

export const percent = (value) => (value == null ? '–' : `${Math.floor(value)}%`);

export function seconds(value) {
  if (value == null) return '–';
  if (value < 60) return `${Math.round(value)} s`;
  return `${Math.floor(value / 60)} m ${Math.round(value % 60)} s`;
}

export function ago(at) {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

export const shortName = (name) => name.replace('Worker ', 'W').replace('Vehicle ', 'V');

export const commandTone = { RUN: 'success', SLOW: 'warning', STOP: 'danger' };
export const commandLabel = { RUN: 'Running', SLOW: 'Slowed', STOP: 'Stopped' };
export const timeLost = (v) => v.stateTime.SLOW * 0.5 + v.stateTime.STOP;
export const stateParts = (v) => [
  { label: 'Running', value: v.stateTime.RUN, tone: 'success' },
  { label: 'Slowed', value: v.stateTime.SLOW, tone: 'warning' },
  { label: 'Stopped', value: v.stateTime.STOP, tone: 'danger' },
];
export const activityParts = (w) => [
  { label: 'Idle', value: w.activityTime.idle, tone: 'neutral' },
  { label: 'Walking', value: w.activityTime.walking, tone: 'accent' },
  { label: 'Running', value: w.activityTime.running, tone: 'warning' },
  { label: 'Fallen', value: w.activityTime.fall, tone: 'danger' },
];
export const offlineNote = (unit) => (unit.lastSeen ? `Last signal ${ago(unit.lastSeen)}` : 'Waiting for its first signal');
export const zoneTone = { clear: 'neutral', detected: 'accent', warning: 'warning', danger: 'danger' };
export const zoneLabel = { clear: 'Out of range', detected: 'In range', warning: 'Warning zone', danger: 'Danger zone' };
export const alertTone = { NONE: 'neutral', WARN: 'warning', DANGER: 'danger' };
export const alertLabel = { NONE: 'Off', WARN: 'Vibrating · warning', DANGER: 'Vibrating · danger' };
export const alertShort = { NONE: 'Off', WARN: 'Warning', DANGER: 'Danger' };
export const activityTone = { idle: 'neutral', walking: 'accent', running: 'warning', fall: 'danger' };
export const activityLabel = { idle: 'Idle', walking: 'Walking', running: 'Running', fall: 'Fall' };
export const levelTone = { danger: 'danger', warning: 'warning', info: 'neutral' };
export const levelLabel = { danger: 'Critical', warning: 'Warning', info: 'Info' };

export const dateTime = (at) => (at ? new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–');
export const clock = (at) => (at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '–');
export const share = (part, total) => (total ? Math.round((part / total) * 100) : 0);
export const minutes = (value) => (value == null ? '–' : value < 1 ? 'under 1 min' : `${Math.round(value)} min`);
export const mmss = (sec) => (sec == null || sec < 0 ? '–' : `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`);
export const scoreTone = (score, report) => (score >= report.scoreGood ? 'success' : score >= report.scoreFair ? 'warning' : 'danger');
export const scoreLabel = { success: 'Good', warning: 'Fair', danger: 'Poor' };
export const metres = (value, range) => fmt(value, range < 2 ? 2 : 1);
export const away = (p) => (p.estimate == null ? 'nearby' : p.los ? `${fmt(p.distance)} m, in front` : `about ${fmt(p.estimate)} m away`);
export const nearest = (pairs) => pairs.filter((p) => p.estimate != null).sort((a, b) => a.distance - b.distance)[0];
export const typeLabel = {
  stop: 'Near-miss',
  slow: 'Slowdown',
  obstacle: 'Obstacle',
  resume: 'Resumed',
  accel: 'Harsh driving',
  fall: 'Fall',
  sos: 'Not moving',
  recovered: 'Recovered',
  fault: 'Equipment',
  battery: 'Band battery',
  'vehicle-battery': 'Vehicle battery',
  connection: 'Connection',
  band: 'Band connection',
  hold: 'Held for fallen worker',
};
