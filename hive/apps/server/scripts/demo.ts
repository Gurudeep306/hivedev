/**
 * Runs Hive against fake AI providers (the ones the tests use), for screenshots and UI work.
 * No real provider is called; any key equal to the fake GOOD key is accepted.
 *   HIVE_DATA_DIR=/tmp/hive-demo HIVE_ORIGIN=http://localhost:4100 HIVE_RP_ID=localhost pnpm tsx scripts/demo.ts
 */
import { loadConfig } from '../src/config.js';
import { buildApp } from '../src/app.js';
import { ensureSetupCode } from '../src/routes/setup.js';
import { fakeProviders, GOOD } from '../test/fake-provider.js';

const config = loadConfig(process.env);
const fake = fakeProviders();
const app = await buildApp(config, { logger: false, fetch: fake.fetch });
await app.listen({ port: config.port, host: config.host });
console.log(`Hive demo on ${config.origin} · fake key: ${GOOD} · setup code: ${ensureSetupCode(app) ?? '(already set up)'}`);
