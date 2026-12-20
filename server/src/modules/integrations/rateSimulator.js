import express from 'express';

// Simulator local pentru serviciul de cursuri, ca dezvoltarea și testele să nu depindă de internet.
// Imită ruta Frankfurter: GET /v2/rate/:base/:quote[?date=YYYY-MM-DD] -> { date, base, quote, rate }.
//
// Comportamentul se alege la pornire (mode) sau se poate schimba din mers cu
// POST /__mode { "mode": "ok" | "timeout" | "error500" | "rate429" | "duplicate" | "malformed" }.
//   ok         răspuns normal
//   timeout    răspunde după `delayMs` (implicit 5000), mai târziu decât timeout-ul clientului
//   error500   răspunde 500
//   rate429    răspunde 429
//   duplicate  răspuns normal, dar de fiecare dată același (arată cum se comportă cache-ul la dubluri)
//   malformed  răspunde 200 cu un corp care nu conține cursul

export const SIMULATOR_MODES = Object.freeze([
  'ok',
  'timeout',
  'error500',
  'rate429',
  'duplicate',
  'malformed',
]);

// Cursuri față de EUR; celelalte perechi se calculează prin EUR.
const PER_EUR = { EUR: 1, RON: 4.97, USD: 1.08, GBP: 0.85 };

export function simulatedRate(base, quote, date) {
  // Mică variație deterministă pe zi, ca datele diferite să aibă cursuri diferite.
  const day = Number(date.slice(8, 10));
  const drift = 1 + (day % 7) / 1000;
  return Number(((PER_EUR[quote] / PER_EUR[base]) * drift).toFixed(6));
}

export function createRateSimulator({ mode = 'ok', delayMs = 5000, now = () => new Date() } = {}) {
  if (!SIMULATOR_MODES.includes(mode)) throw new Error(`Mod necunoscut: ${mode}`);
  const state = { mode, calls: 0 };

  const app = express();
  app.use(express.json());

  app.post('/__mode', (req, res) => {
    if (!SIMULATOR_MODES.includes(req.body?.mode)) {
      return res.status(400).json({ message: `Moduri permise: ${SIMULATOR_MODES.join(', ')}` });
    }
    state.mode = req.body.mode;
    return res.json({ mode: state.mode });
  });

  app.get('/__calls', (req, res) => res.json({ calls: state.calls }));

  app.get('/v2/rate/:base/:quote', async (req, res) => {
    state.calls += 1;
    const base = req.params.base.toUpperCase();
    const quote = req.params.quote.toUpperCase();

    if (!(base in PER_EUR) || !(quote in PER_EUR)) {
      return res.status(404).json({ status: 404, message: `rate not found: ${base}/${quote}` });
    }
    const date = req.query.date ?? now().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ status: 400, message: 'invalid date' });
    }

    if (state.mode === 'timeout') await new Promise((resolve) => setTimeout(resolve, delayMs));
    if (state.mode === 'error500')
      return res.status(500).json({ status: 500, message: 'simulated failure' });
    if (state.mode === 'rate429')
      return res.status(429).json({ status: 429, message: 'too many requests' });
    if (state.mode === 'malformed') return res.json({ ok: true });

    return res.json({ date, base, quote, rate: simulatedRate(base, quote, date) });
  });

  return { app, state };
}
