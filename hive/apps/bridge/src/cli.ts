// hive-bridge: runs your own coding agents on your own machine, for your Hive.
import { createWriteStream, existsSync, rmSync, statSync } from 'node:fs';
import { hostname } from 'node:os';
import { basename, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { randomBytes } from 'node:crypto';
import { DEFAULT_COMMANDS, home, load, must, pairFromEnv, save, VERSION } from './config.js';
import { Link, osName, type Status } from './link.js';
import { installBinary, launchFor, registry } from './registry.js';
import { runExam, TASKS } from './exam.js';
import * as U from './usage.js';
import * as P from './plans.js';
import { createInterface } from 'node:readline/promises';

const HELP = `Hive Bridge ${VERSION}: runs your own agents on this machine for your Hive.

  pair <hive address> <code> [--name <name>]   pair this machine (make the code on your Hive's Bridge page)
  pair --from-env [--name <name>]              pair with HIVE_PAIR (set for you on a Hive cloud box)
  start                                        connect and wait for work (keep this running)
  status                                       show pairing, folders and agents
  folders list | add <path> [--label <l>] [--commands git,npm] | remove <id>
  agents list | check | exam <id> | install <id> | add <id> <command> [args…] | enable <id> | disable <id>
  plans list | add <claude|codex|antigravity> [label] | login <id> | remove <id>
                                               your Claude, ChatGPT/Codex and Google AI plan accounts (many of each)
  usage claude [--off]                         let Hive's Fuel page see your Claude 5-hour and 7-day use (asks first)
  backup pull [file]                           download your Hive's latest backup (owner only)
  unpair                                       remove this machine from Hive

Your agents sign in on this machine, as you. The Bridge never reads their login files,
works only in folders you add, and runs only the programs you allow.`;

function flag(args: string[], name: string) {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
}

async function pair(args: string[]) {
  const fromEnv = args.includes('--from-env');
  if (fromEnv) args.splice(args.indexOf('--from-env'), 1);
  const name = flag(args, 'name') ?? hostname();
  const [address, code] = fromEnv ? pairFromEnv(process.env.HIVE_PAIR) : args;
  if (!address || !code) throw new Error('Usage: hive-bridge pair <your Hive address> <code>');
  const origin = new URL(address.includes('://') ? address : `https://${address}`).origin;
  if (!origin.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) throw new Error('Use your Hive’s https address.');
  const r = await fetch(`${origin}/api/bridge/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name, os: osName(), version: VERSION, protocol: 1 }) });
  const body = await r.json().catch(() => ({})) as { bridgeId?: string; token?: string; serverKey?: string; message?: string };
  if (!r.ok || !body.token) throw new Error(body.message ?? `Pairing failed (${r.status}).`);
  const old = load();
  save({ origin, bridgeId: body.bridgeId!, token: body.token, serverKey: body.serverKey!, name, folders: old?.folders ?? [], agents: old?.agents ?? {}, enabled: old?.enabled ?? ['claude-acp', 'codex-acp', 'github-copilot-cli'], consents: old?.consents ?? {}, accounts: old?.accounts ?? [], planBins: old?.planBins });
  console.log(`Paired with ${origin} as “${name}”. Next: add a folder (hive-bridge folders add <path>), then run: hive-bridge start`);
}

async function start() {
  const cfg = must();
  let last = '';
  const show = (s: Status) => {
    // The visible indicator: one line that always says what the Bridge is doing.
    const line = s.state === 'online' ? `● Hive Bridge connected to ${new URL(cfg.origin).host} as “${cfg.name}” · ${s.sessions} session${s.sessions === 1 ? '' : 's'} running`
      : s.state === 'connecting' ? `○ Connecting to ${new URL(cfg.origin).host}…`
      : s.state === 'refused' ? `✕ ${s.detail}` : `○ Offline${s.detail ? ` (${s.detail})` : ''}: retrying`;
    if (line !== last) { console.log(`${new Date().toLocaleTimeString()}  ${line}`); last = line; }
    if (s.state === 'refused') process.exit(1);
  };
  if (!cfg.folders.length) console.log('No folders shared yet: agents can’t work anywhere until you add one (hive-bridge folders add <path>).');
  const link = new Link(cfg, { onStatus: show, onMoved: (origin) => { save({ ...load()!, origin }); console.log(`Hive moved to ${new URL(origin).host}: saved. The next start connects there directly.`); } });
  console.log('Checking your agents…');
  await link.start();
  for (const a of link.agents) console.log(`  ${a.signedIn === 'yes' ? '✓' : a.installed ? '!' : '·'} ${a.name}${a.version ? ` ${a.version}` : ''}${a.signedIn === 'yes' ? '' : ` — ${a.detail ?? 'not ready'}`}`);
  const stop = () => { console.log('Stopping. Hive will show this Bridge as offline.'); link.stop(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}

function status() {
  const c = load();
  if (!c) { console.log('Not paired. Run: hive-bridge pair <your Hive address> <code>'); return; }
  console.log(`Paired with ${c.origin} as “${c.name}” (${c.bridgeId}). Settings in ${home()}.`);
  console.log(c.folders.length ? 'Folders:' : 'Folders: none yet');
  for (const f of c.folders) console.log(`  ${f.id}  ${f.label}  ${f.path}  [${f.commands.join(', ')}]`);
  console.log(`Agents enabled: ${c.enabled.join(', ') || 'none'}${Object.keys(c.agents).length ? `; your own: ${Object.keys(c.agents).join(', ')}` : ''}`);
}

function folders(args: string[]) {
  const c = must();
  const sub = args.shift();
  if (sub === 'add') {
    const label = flag(args, 'label'), cmds = flag(args, 'commands');
    const path = resolve(args[0] ?? '');
    if (!args[0] || !existsSync(path) || !statSync(path).isDirectory()) throw new Error('Give a folder that exists: hive-bridge folders add <path>');
    if (path === resolve(home()) || path.startsWith(resolve(home()))) throw new Error('That’s the Bridge’s own folder.');
    const id = `f_${randomBytes(4).toString('hex')}`;
    c.folders.push({ id, label: (label ?? basename(path)).slice(0, 120), path, commands: cmds ? cmds.split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_COMMANDS });
    save(c);
    console.log(`Added ${path} as ${id}. Agents may run: ${c.folders.at(-1)!.commands.join(', ')}. Restart “hive-bridge start” to tell Hive.`);
  } else if (sub === 'remove') {
    const before = c.folders.length;
    c.folders = c.folders.filter((f) => f.id !== args[0]);
    if (c.folders.length === before) throw new Error('No folder with that id (see: hive-bridge folders list).');
    save(c); console.log('Removed.');
  } else status();
}

async function agents(args: string[]) {
  const c = must();
  const sub = args.shift();
  if (sub === 'add') {
    const [id, cmd, ...rest] = args;
    if (!id || !cmd) throw new Error('Usage: hive-bridge agents add <id> <command> [args…]  e.g. agents add github-copilot-cli copilot --acp');
    c.agents[id] = { cmd, args: rest }; save(c); console.log(`Added ${id}: ${cmd} ${rest.join(' ')}`);
  } else if (sub === 'enable' || sub === 'disable') {
    const id = args[0]!;
    c.enabled = sub === 'enable' ? [...new Set([...c.enabled, id])] : c.enabled.filter((x) => x !== id);
    save(c); console.log(`${sub === 'enable' ? 'Enabled' : 'Disabled'} ${id}.`);
  } else if (sub === 'install') {
    const a = (await registry()).find((x) => x.id === args[0]);
    if (!a) throw new Error('No such agent in the ACP registry.');
    if (a.distribution.npx) { console.log(`${a.name} runs with npx (${a.distribution.npx.package}); nothing to install. Enable it: hive-bridge agents enable ${a.id}`); return; }
    const r = await installBinary(a);
    c.enabled = [...new Set([...c.enabled, a.id])]; save(c);
    console.log(`Installed ${a.name} ${r.version} (checksum verified) and enabled it.`);
  } else if (sub === 'exam') {
    const id = args[0];
    const launch = id && launchFor(c, await registry().catch(() => []), id);
    if (!launch) throw new Error('Usage: hive-bridge agents exam <id>  (an enabled, installed agent)');
    console.log(`Master exam for ${id}: ${TASKS.length} tasks in a scratch project under ${home()}/exam. This uses your ${id} plan.`);
    let shown = 0;
    const r = await runExam(id, launch, (p) => { for (const t of p.tasks.slice(shown)) console.log(`  ${t.ok ? '✓' : '✕'} ${TASKS.find((x) => x.id === t.id)?.title ?? t.id}${t.note ? ` (${t.note})` : ''}`); shown = p.tasks.length; });
    console.log(`Score ${Math.round(r.score * 100)}%: ${r.passed ? 'passed' : 'not passed'}. Run it from Hive’s Agents page to put it on your scoreboard.`);
  } else if (sub === 'check') {
    const link = new Link(c);
    for (const a of await link.checkAgents()) console.log(`${a.signedIn === 'yes' ? '✓' : '·'} ${a.name} ${a.version ?? ''} ${a.signedIn === 'yes' ? 'signed in' : a.detail ?? ''}`);
  } else {
    const reg = await registry();
    for (const a of reg) console.log(`${c.enabled.includes(a.id) ? '●' : '○'} ${a.id.padEnd(22)} ${a.name} ${a.version}`);
  }
}

async function usage(args: string[]) {
  const c = must();
  if (args[0] !== 'claude') throw new Error('Usage: hive-bridge usage claude [--off]   (Codex and others: their agents report what they can during sessions)');
  if (args.includes('--off')) {
    U.uninstall();
    delete c.consents[U.CONSENT]; save(c);
    console.log('Done: your previous Claude Code status line is back, and the Bridge stopped reading Claude usage.');
    return;
  }
  const p = U.plannedChange();
  console.log(`To show your Claude 5-hour and 7-day use on Fuel, the Bridge would change one setting in:\n  ${p.file}\n`);
  console.log(`  "statusLine" now:   ${p.before ? JSON.stringify(p.before) : '(none)'}`);
  console.log(`  "statusLine" after: ${JSON.stringify(p.after)}\n`);
  console.log(`and add the script ${U.scriptPath()}. Claude Code runs it to draw the status line; it keeps only the`);
  console.log(`"rate_limits" part (percent used, reset time) in ${U.usageFile()}${p.before ? ' and still shows your current status line' : ''}.`);
  console.log('Nothing else Claude Code sends is kept. Undo any time: hive-bridge usage claude --off\n');
  if (args.includes('--show')) return;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question('Type "yes" to make this change: ')).trim().toLowerCase();
  rl.close();
  if (answer !== 'yes') { console.log('Nothing changed.'); return; }
  U.install();
  c.consents[U.CONSENT] = Date.now(); save(c);
  console.log('Done. Readings appear on Fuel (marked “~”) after Claude Code next draws its status line, while “hive-bridge start” runs.');
}

async function backup(args: string[]) {
  const c = must();
  const r = await fetch(`${c.origin}/api/backups/latest`, { headers: { authorization: `Bearer ${c.token}` } });
  if (!r.ok || !r.body) throw new Error(r.status === 401 ? 'Only the owner’s Bridge can pull backups.' : `No backup (${r.status}).`);
  const name = args[0] ?? /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'hive-latest.hivebak';
  await pipeline(Readable.fromWeb(r.body as never), createWriteStream(name, { mode: 0o600 }));
  console.log(`Saved ${name} (sha256 ${r.headers.get('x-hive-sha256') ?? 'unknown'}). It's encrypted with your instance key.`);
}

/** Plan accounts from this computer's terminal. Usually done from Hive's AIs page instead. */
async function plans(args: string[]) {
  const c = must();
  const [sub, a1, a2] = args;
  if (sub === 'add') {
    if (!P.isPlanCli(a1)) throw new Error('Usage: hive-bridge plans add <claude|codex|antigravity> [label]');
    const acc = P.newAccount(a1, a2 ?? 'Main');
    save({ ...c, accounts: [...c.accounts, acc] });
    console.log(`Added ${P.planSpec(a1).name} · ${acc.label} (${acc.id}). Sign in: hive-bridge plans login ${acc.id}`);
    return;
  }
  if (sub === 'login') {
    const acc = c.accounts.find((x) => x.id === a1);
    if (!acc) throw new Error('No such account. See: hive-bridge plans list');
    // Here the program gets this terminal, so its own sign-in works exactly as it does on its own.
    const { spawn } = await import('node:child_process');
    const spec = P.planSpec(acc.cli);
    const env = { ...process.env, ...spec.env(P.accountDir(acc.id)) };
    for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
    await new Promise<void>((done) => spawn(c.planBins?.[acc.cli] ?? spec.bin, spec.login, { env, stdio: 'inherit', cwd: P.accountDir(acc.id) }).on('close', () => done()).on('error', (e) => { console.error(e.message); done(); }));
    const s = await P.planState(c, acc);
    console.log(s.signedIn === 'yes' ? `✓ Signed in. Use it from any device in Hive’s chat: ${spec.name} · ${acc.label}.` : `Not signed in yet. ${s.detail ?? ''}`);
    return;
  }
  if (sub === 'remove') {
    const acc = c.accounts.find((x) => x.id === a1);
    if (!acc) throw new Error('No such account.');
    P.dropAccount(acc.id);
    save({ ...c, accounts: c.accounts.filter((x) => x.id !== acc.id) });
    console.log(`Removed ${acc.label}, and its sign-in on this computer.`);
    return;
  }
  if (!c.accounts.length) return console.log('No plan accounts yet. Add one: hive-bridge plans add claude Work');
  for (const acc of c.accounts) {
    const s = await P.planState(c, acc);
    console.log(`${s.signedIn === 'yes' ? '●' : '○'} ${acc.id}  ${P.planSpec(acc.cli).name} · ${acc.label}  ${s.signedIn === 'yes' ? 'signed in' : (s.detail ?? 'not signed in')}`);
  }
}

async function unpair() {
  const c = must();
  const r = await fetch(`${c.origin}/api/bridge/unpair`, { method: 'POST', headers: { authorization: `Bearer ${c.token}` } }).catch(() => null);
  rmSync(`${home()}/config.json`, { force: true });
  console.log(r?.ok ? 'Unpaired: Hive removed this machine.' : 'Forgot the pairing here. If Hive still lists this machine, remove it on the Bridge page.');
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  switch (cmd) {
    case 'pair': return pair(args);
    case 'start': return start();
    case 'status': return status();
    case 'folders': return folders(args);
    case 'agents': return agents(args);
    case 'usage': return usage(args);
    case 'plans': return plans(args);
    case 'backup': return backup(args.slice(args[0] === 'pull' ? 1 : 0));
    case 'unpair': return unpair();
    case '--version': case '-v': return console.log(VERSION);
    default: console.log(HELP);
  }
}

main().catch((e) => { console.error(`✕ ${(e as Error).message}`); process.exit(1); });
