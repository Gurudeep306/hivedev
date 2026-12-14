import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { arch, platform } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { home, type Config } from './config.js';

const run = promisify(execFile);
export const REGISTRY_URL = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json';
const CACHE_MS = 60 * 60_000;

const Binary = z.object({ archive: z.string().url(), cmd: z.string(), args: z.array(z.string()).optional(), sha256: z.string().optional() });
const Agent = z.object({
  id: z.string(), name: z.string(), version: z.string(), description: z.string().optional(),
  distribution: z.object({
    npx: z.object({ package: z.string(), args: z.array(z.string()).optional() }).optional(),
    uvx: z.object({ package: z.string(), args: z.array(z.string()).optional() }).optional(),
    binary: z.record(z.string(), Binary).optional(),
  }),
});
export type RegistryAgent = z.infer<typeof Agent>;
const Registry = z.object({ version: z.string(), agents: z.array(Agent.passthrough()) });

/** The ACP registry, cached for an hour on disk; the cached copy is used if the network is down. */
export async function registry(fetchFn: typeof fetch = fetch): Promise<RegistryAgent[]> {
  const f = join(home(), 'registry.json');
  const cached = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) as { at: number; data: unknown } : null;
  if (cached && Date.now() - cached.at < CACHE_MS) return Registry.parse(cached.data).agents;
  try {
    const r = await fetchFn(REGISTRY_URL, { signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`registry ${r.status}`);
    const data = Registry.parse(await r.json());
    mkdirSync(home(), { recursive: true, mode: 0o700 });
    writeFileSync(f, JSON.stringify({ at: Date.now(), data }));
    return data.agents;
  } catch (e) {
    if (cached) return Registry.parse(cached.data).agents;
    throw e;
  }
}

export const platformKey = () => `${platform() === 'win32' ? 'windows' : platform()}-${arch() === 'arm64' ? 'aarch64' : arch() === 'x64' ? 'x86_64' : arch()}`;

export type Launch = { cmd: string; args: string[]; version: string | null; source: 'manual' | 'npx' | 'binary' | 'uvx' };

/** How to start an agent: your own command first, then the registry's npx package, then its binary (if installed). */
export function launchFor(cfg: Config, agents: RegistryAgent[], id: string): Launch | null {
  const manual = cfg.agents[id];
  if (manual) return { cmd: manual.cmd, args: manual.args, version: null, source: 'manual' };
  const a = agents.find((x) => x.id === id);
  if (!a) return null;
  const d = a.distribution;
  if (d.npx) return { cmd: platform() === 'win32' ? 'npx.cmd' : 'npx', args: ['-y', d.npx.package, ...(d.npx.args ?? [])], version: a.version, source: 'npx' };
  const bin = d.binary?.[platformKey()];
  if (bin) {
    const dir = binDir(a.id, a.version);
    if (existsSync(join(dir, '.ok'))) return { cmd: join(dir, bin.cmd), args: bin.args ?? [], version: a.version, source: 'binary' };
    return null; // needs `hive-bridge agents install <id>`
  }
  if (d.uvx) return { cmd: 'uvx', args: [d.uvx.package, ...(d.uvx.args ?? [])], version: a.version, source: 'uvx' };
  return null;
}

const binDir = (id: string, version: string) => join(home(), 'agents', id.replace(/[^\w.-]/g, '_'), version.replace(/[^\w.-]/g, '_'));

/** Downloads a registry binary, checks its sha256 (refuses one without), and unpacks it under the Bridge's own folder. */
export async function installBinary(a: RegistryAgent, fetchFn: typeof fetch = fetch) {
  const bin = a.distribution.binary?.[platformKey()];
  if (!bin) throw new Error(`${a.name} has no build for ${platformKey()}.`);
  if (!bin.sha256) throw new Error(`${a.name}'s download has no checksum in the registry, so the Bridge won't install it.`);
  const r = await fetchFn(bin.archive, { signal: AbortSignal.timeout(300_000) });
  if (!r.ok) throw new Error(`Download failed (${r.status}).`);
  const buf = Buffer.from(await r.arrayBuffer());
  const got = createHash('sha256').update(buf).digest('hex');
  if (got !== bin.sha256.toLowerCase()) throw new Error(`Checksum mismatch for ${a.name}: the download isn't what the registry lists. Not installed.`);
  const dir = binDir(a.id, a.version);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = bin.archive.split('/').pop()!.split('?')[0]!;
  const file = join(dir, name);
  writeFileSync(file, buf, { mode: 0o700 });
  if (/\.(zip)$/i.test(name)) await run(platform() === 'win32' ? 'tar' : 'unzip', platform() === 'win32' ? ['-xf', file, '-C', dir] : ['-q', '-o', file, '-d', dir]);
  else if (/\.(tar\.gz|tgz|tar\.xz|tar)$/i.test(name)) await run('tar', ['-xf', file, '-C', dir]);
  writeFileSync(join(dir, '.ok'), a.version);
  return { dir, version: a.version };
}
