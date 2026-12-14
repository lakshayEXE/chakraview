const config = require('./config');

const M = config.ml;
let available = false;

async function check() {
  try {
    const res = await fetch(`${M.url}/health`, { signal: AbortSignal.timeout(M.timeoutMs) });
    available = res.ok;
  } catch {
    available = false;
  }
}

function start() {
  if (!M.url) return;
  check();
  setInterval(check, M.checkEveryMs);
}

async function predict(bandId, samples) {
  if (!available) return null;
  try {
    const res = await fetch(`${M.url}/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ band_id: bandId, samples }),
      signal: AbortSignal.timeout(M.timeoutMs),
    });
    if (!res.ok) return [];
    return (await res.json()).predictions;
  } catch {
    available = false;
    return null;
  }
}

module.exports = { start, check, predict, isAvailable: () => available };
