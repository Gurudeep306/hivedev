import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const Env = z.object({
  PORT: z.coerce.number().int().default(4100),
  HOST: z.string().default('127.0.0.1'),
  HIVE_DATA_DIR: z.string().default('.data'),
  /** Public origin users open, e.g. https://hivedev.in. Passkeys are bound to it. */
  HIVE_ORIGIN: z.string().url().default('http://localhost:4100'),
  /** WebAuthn relying-party id; defaults to the origin's host name. */
  HIVE_RP_ID: z.string().optional(),
  HIVE_NAME: z.string().default('Hive'),
  /** Base64 32-byte key. If unset, one is created in the data dir (mode 0600). */
  HIVE_INSTANCE_KEY: z.string().optional(),
  HIVE_WEB_DIR: z.string().optional(),
  HIVE_BRIDGE_FILE: z.string().optional(),
  HIVE_TRUST_PROXY: z.enum(['0', '1']).default('1'),
  NODE_ENV: z.string().default('development'),
  /** GitHub's API and git hosts. Only tests and GitHub Enterprise change these. */
  HIVE_GITHUB_API: z.string().url().default('https://api.github.com'),
  HIVE_GITHUB_WEB: z.string().url().default('https://github.com'),
  HIVE_GITHUB_GIT: z.string().default('https://github.com'),
});

export type Config = {
  port: number;
  host: string;
  dataDir: string;
  origin: string;
  rpId: string;
  name: string;
  instanceKey?: string;
  webDir?: string;
  /** The built Bridge (apps/bridge/dist/hive-bridge.mjs), served for download. */
  bridgeFile?: string;
  trustProxy: boolean;
  /** Secure cookies need https; plain http is allowed only for localhost development. */
  secureCookies: boolean;
  production: boolean;
  githubApi: string;
  /** Base for git remotes: `${gitBase}/owner/repo.git`. */
  gitBase: string;
  /** github.com itself, for signing a person in to the GitHub App (user-to-server tokens). */
  githubWeb: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env, overrides: Partial<Config> = {}): Config {
  const e = Env.parse(env);
  const origin = new URL(e.HIVE_ORIGIN);
  const dataDir = resolve(overrides.dataDir ?? e.HIVE_DATA_DIR);
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  return {
    port: e.PORT,
    host: e.HOST,
    dataDir,
    origin: origin.origin,
    rpId: e.HIVE_RP_ID ?? origin.hostname,
    name: e.HIVE_NAME,
    instanceKey: e.HIVE_INSTANCE_KEY,
    webDir: e.HIVE_WEB_DIR,
    bridgeFile: e.HIVE_BRIDGE_FILE,
    trustProxy: e.HIVE_TRUST_PROXY === '1',
    secureCookies: origin.protocol === 'https:',
    production: e.NODE_ENV === 'production',
    githubApi: e.HIVE_GITHUB_API.replace(/\/$/, ''),
    gitBase: e.HIVE_GITHUB_GIT.replace(/\/$/, ''),
    githubWeb: e.HIVE_GITHUB_WEB.replace(/\/$/, ''),
    ...overrides,
  };
}
