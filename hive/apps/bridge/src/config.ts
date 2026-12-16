import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

export const VERSION = '0.1.0';

/** Where the Bridge keeps its own state. Never inside an agent's folders; never an agent's login files. */
export const home = () => process.env.HIVE_BRIDGE_HOME ?? join(homedir(), '.hive-bridge');

const Folder = z.object({
  id: z.string(), label: z.string(), path: z.string(),
  /** Programs an agent may run in this folder's terminals (by name, no shell). */
  commands: z.array(z.string()).default([]),
});
export type Folder = z.infer<typeof Folder>;

const Config = z.object({
  origin: z.string().url(), bridgeId: z.string(), token: z.string(), serverKey: z.string(), name: z.string(),
  folders: z.array(Folder).default([]),
  /** Agents you set up by hand (e.g. a globally installed `copilot`): id → command. Others come from the ACP registry. */
  agents: z.record(z.string(), z.object({ cmd: z.string(), args: z.array(z.string()).default([]) })).default({}),
  /** Agents you've enabled on this machine (registry ids). */
  enabled: z.array(z.string()).default(['claude-acp', 'codex-acp', 'github-copilot-cli']),
  /** Things you agreed to, with when. E.g. adding Claude Code's status line for Fuel. */
  consents: z.record(z.string(), z.number()).default({}),
  /** Plan accounts: Claude Code, Codex or Antigravity, each signed in in its own folder. */
  accounts: z.array(z.object({ id: z.string(), cli: z.enum(['claude', 'codex', 'antigravity']), label: z.string() })).default([]),
  /** Where to find each plan program, if not on PATH. */
  planBins: z.record(z.string(), z.string()).optional(),
});
export type Config = z.infer<typeof Config>;

export const DEFAULT_COMMANDS = ['git', 'npm', 'npx', 'pnpm', 'yarn', 'node', 'python', 'python3', 'pytest', 'go', 'cargo', 'make'];

export function load(): Config | null {
  const f = join(home(), 'config.json');
  if (!existsSync(f)) return null;
  return Config.parse(JSON.parse(readFileSync(f, 'utf8')));
}

/** Written atomically, readable only by you (0600). */
export function save(c: Config) {
  mkdirSync(home(), { recursive: true, mode: 0o700 });
  const f = join(home(), 'config.json'), tmp = `${f}.tmp`;
  writeFileSync(tmp, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, f);
  try { chmodSync(f, 0o600); } catch { /* Windows */ }
}

export function must(): Config {
  const c = load();
  if (!c) throw new Error('This machine is not paired yet. Run: hive-bridge pair <your Hive address> <code>');
  return c;
}

/** `HIVE_PAIR` is "<hive address> <code>": a cloud box gets it as a GitHub Codespaces secret from Hive. */
export function pairFromEnv(v: string | undefined) {
  const [address, code, ...rest] = (v ?? '').trim().split(/\s+/);
  if (!address || !code || rest.length) throw new Error('HIVE_PAIR isn’t set. Make the cloud box again from Your AIs in Hive, or use: hive-bridge pair <address> <code>');
  return [address, code] as const;
}
