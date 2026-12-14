import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { startJobs } from './jobs.js';

const config = loadConfig();
const app = await buildApp(config, { logger: true });
app.hive.jobs = startJobs(app);
await app.listen({ port: config.port, host: config.host });

for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { void app.close().then(() => process.exit(0)); });
