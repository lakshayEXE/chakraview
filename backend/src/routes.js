const express = require('express');
const auth = require('./auth');
const engine = require('./engine');
const history = require('./history');

const router = express.Router();

router.get('/health', (req, res) => res.json({ ok: true }));

router.get('/session', auth.session);
router.post('/login', auth.login);
router.post('/logout', auth.logout);

router.use(auth.requireLogin);

router.put('/account/name', auth.updateName);
router.put('/account/password', auth.updatePassword);

router.post('/table-mode', (req, res) => {
  if (typeof req.body?.on !== 'boolean') return res.status(400).json({ error: '"on" must be true or false' });
  engine.setTableMode(req.body.on);
  console.log(`Table mode ${req.body.on ? 'on' : 'off'}`);
  res.json({ on: req.body.on });
});

const fromHistory = (fn) => async (req, res) => {
  if (!history.status.enabled) return res.status(503).json({ error: 'History is turned off' });
  try {
    const result = await fn(req);
    if (result == null) return res.status(404).json({ error: 'Shift not found' });
    res.json(result);
  } catch (err) {
    console.error(`History read failed: ${err.message}`);
    res.status(502).json({ error: 'History could not be loaded' });
  }
};

router.get('/shifts', fromHistory(() => history.listShifts()));
router.get('/shifts/:id', fromHistory((req) => history.getShift(req.params.id)));

module.exports = router;
