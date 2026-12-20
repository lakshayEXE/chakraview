const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config');

const COOKIE = 'chakraview_session';
const A = config.auth;
const usersFile = process.env.USERS_FILE || path.join(__dirname, '..', 'users.json');
const sessionsFile = process.env.SESSIONS_FILE || path.join(__dirname, '..', 'data', 'sessions.json');

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, file);
}

const digest = (text) => crypto.createHash('sha256').update(text).digest('hex');
const clean = (text) => (typeof text === 'string' ? text.trim() : '');
const usernameOf = (row) => String(row?.username ?? '').trim().toLowerCase();
const passwordOf = (row) => String(row?.password ?? '');
const view = (row) => ({ username: usernameOf(row), name: clean(row.name) || usernameOf(row) });

function readUsers() {
  let text;
  try {
    text = fs.readFileSync(usersFile, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  let rows;
  try {
    rows = JSON.parse(text);
  } catch {
    throw new Error('check the commas, quotes and brackets');
  }
  if (!Array.isArray(rows)) throw new Error('it must be a list, see users.example.json');
  return rows;
}

let lastUsers = null;
let lastError = null;

function listUsers() {
  try {
    lastUsers = readUsers();
    lastError = null;
  } catch (err) {
    if (lastError !== err.message) console.error(`users.json has a mistake: ${err.message}${lastUsers ? ' (using the last good version)' : ''}`);
    lastError = err.message;
    if (!lastUsers) throw Object.assign(new Error('users.json could not be read'), { public: 'Sign-in is unavailable right now' });
  }
  return lastUsers.filter((row) => usernameOf(row) && passwordOf(row));
}

const getUser = (username) => listUsers().find((row) => usernameOf(row) === username) ?? null;

const nameError = (name) => (name && name.length <= 60 ? null : 'Name must be 1 to 60 characters');
const passwordError = (password) =>
  typeof password === 'string' && password.length >= A.minPassword && password.length <= 200
    ? null
    : `Password must be at least ${A.minPassword} characters`;

function saveUser(username, changes) {
  const rows = readUsers();
  const row = rows.find((r) => usernameOf(r) === username);
  if (!row) throw new Error(`"${username}" is not in users.json`);
  Object.assign(row, changes);
  write(usersFile, rows);
  return row;
}

const matches = (row, password) => !!row && crypto.timingSafeEqual(Buffer.from(digest(passwordOf(row))), Buffer.from(digest(password)));

const attempts = new Map();

function blocked(key) {
  const now = Date.now();
  for (const [k, a] of attempts) if (a.until <= now) attempts.delete(k);
  const entry = attempts.get(key) ?? { count: 0, until: 0 };
  if (entry.count >= A.maxAttempts) return true;
  attempts.set(key, { count: entry.count + 1, until: now + A.lockMinutes * 60000 });
  return false;
}

let sessions = null;

function loadSessions() {
  if (sessions) return sessions;
  try {
    sessions = new Map(Object.entries(JSON.parse(fs.readFileSync(sessionsFile, 'utf8'))));
  } catch (err) {
    if (err.code !== 'ENOENT') console.error(`Sessions could not be read: ${err.message}`);
    sessions = new Map();
  }
  return sessions;
}

function saveSessions() {
  for (const [id, s] of sessions) if (s.expiresAt <= Date.now()) sessions.delete(id);
  try {
    write(sessionsFile, Object.fromEntries(sessions));
  } catch (err) {
    console.error(`Sessions not saved: ${err.message}`);
  }
}

function tokenFrom(req) {
  const part = (req.headers.cookie ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  return part?.slice(COOKIE.length + 1) || null;
}

function userFor(token) {
  if (!token) return null;
  const session = loadSessions().get(digest(token));
  if (!session || session.expiresAt <= Date.now()) return null;
  try {
    const user = getUser(session.username);
    return user && session.key === digest(token + passwordOf(user)) ? view(user) : null;
  } catch {
    return null;
  }
}

const cookieOptions = (req) => ({
  httpOnly: true,
  sameSite: 'strict',
  secure: req.secure || req.headers['x-forwarded-proto'] === 'https',
  path: '/',
});

function openSession(req, res, username, user) {
  const token = crypto.randomBytes(32).toString('hex');
  const maxAge = A.sessionHours * 3600000;
  loadSessions().set(digest(token), { username, key: digest(token + passwordOf(user)), expiresAt: Date.now() + maxAge });
  saveSessions();
  res.cookie(COOKIE, token, { ...cookieOptions(req), maxAge });
}

function closeSession(req, res) {
  const token = tokenFrom(req);
  if (token && loadSessions().delete(digest(token))) saveSessions();
  res.clearCookie(COOKIE, cookieOptions(req));
}

function login(req, res) {
  const username = clean(req.body?.username).toLowerCase();
  const password = req.body?.password;
  if (!username || typeof password !== 'string' || !password) return res.status(400).json({ error: 'Enter your username and password' });
  const key = `${req.ip} ${username.slice(0, 64)}`;
  if (blocked(key)) return res.status(429).json({ error: `Too many attempts. Try again in ${A.lockMinutes} minutes.` });
  const user = getUser(username);
  if (!matches(user, password)) return res.status(401).json({ error: 'Incorrect username or password' });
  attempts.delete(key);
  closeSession(req, res);
  openSession(req, res, username, user);
  res.json({ user: view(user) });
}

function logout(req, res) {
  closeSession(req, res);
  res.json({ user: null });
}

function session(req, res) {
  const user = userFor(tokenFrom(req));
  res.json({ user, noAccounts: !user && listUsers().length === 0 });
}

function updateName(req, res) {
  const name = clean(req.body?.name);
  const error = nameError(name);
  if (error) return res.status(400).json({ error });
  res.json({ user: view(saveUser(req.user.username, { name })) });
}

function updatePassword(req, res) {
  const { current, next } = req.body ?? {};
  const { username } = req.user;
  const error = passwordError(next);
  if (error) return res.status(400).json({ error });
  const key = `${req.ip} ${username}`;
  if (blocked(key)) return res.status(429).json({ error: `Too many attempts. Try again in ${A.lockMinutes} minutes.` });
  if (typeof current !== 'string' || !matches(getUser(username), current)) return res.status(400).json({ error: 'Current password is incorrect' });
  attempts.delete(key);
  const user = saveUser(username, { password: next });
  closeSession(req, res);
  openSession(req, res, username, user);
  res.json({ user: view(user) });
}

function requireLogin(req, res, next) {
  req.user = userFor(tokenFrom(req));
  if (!req.user) return res.status(401).json({ error: 'Sign in first' });
  next();
}

function protectSockets(io) {
  io.use((socket, next) => {
    socket.data.token = tokenFrom(socket.request);
    next(userFor(socket.data.token) ? undefined : new Error('unauthorized'));
  });
  setInterval(() => {
    for (const socket of io.sockets.sockets.values()) if (!userFor(socket.data.token)) socket.disconnect(true);
  }, A.checkEverySec * 1000);
}

module.exports = {
  login, logout, session, updateName, updatePassword, requireLogin, protectSockets,
};
