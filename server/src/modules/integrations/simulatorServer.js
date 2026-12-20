import { createRateSimulator } from './rateSimulator.js';

// Pornește simulatorul pe un port local:  node src/modules/integrations/simulatorServer.js
// Variabile: SIMULATOR_PORT (implicit 4010), SIMULATOR_MODE (implicit ok).
// Apoi în server/.env:  RATES_API_URL=http://localhost:4010
const port = Number(process.env.SIMULATOR_PORT ?? 4010);
const mode = process.env.SIMULATOR_MODE ?? 'ok';

const { app } = createRateSimulator({ mode });
app.listen(port, '127.0.0.1', () => {
  console.log(`Simulator cursuri valutare pe http://127.0.0.1:${port} (mod: ${mode})`);
});
