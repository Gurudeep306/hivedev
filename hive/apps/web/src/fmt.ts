import type { Me } from './api';

export const zoneOf = (me: Me) => me.user.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
export const clock = (ms: number, tz: string) => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(ms);
export const dayClock = (ms: number, tz: string) => {
  const same = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(ms) === new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(Date.now());
  return same ? clock(ms, tz) : new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(ms);
};
export const zoneShort = (tz: string) => new Intl.DateTimeFormat('en', { timeZone: tz, timeZoneName: 'short' }).formatToParts(Date.now()).find((p) => p.type === 'timeZoneName')?.value ?? tz;
/** "3 h 12 m", "45 m", "2 d 4 h". */
export function countdown(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m} m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} m`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}
export const usd = (n: number) => n === 0 ? '$0' : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`;
export const inr = (n: number, fx: number) => { const v = n * fx; return v === 0 ? '₹0' : v < 1 ? `~₹${v.toFixed(2)}` : `~₹${Math.round(v).toLocaleString('en-IN')}`; };
export const num = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 2 : 0 });
export function amount(used: number, limit: number | null, unit: string) {
  const f = (n: number) => (unit === 'usd' ? usd(n) : num(n));
  return limit != null ? `${f(used)} of ${f(limit)}` : f(used);
}
export const COST_LABEL: Record<string, string> = { subscription: 'Plan', 'free-tier': 'Free tier', trial: 'Trial credits', credits: 'Credits', 'pay-per-use': 'Paid per use' };
export const TRAINING_LABEL: Record<string, string> = { yes: 'May train on prompts', no: 'No training by default', varies: 'Training varies by model', 'see-terms': 'Privacy: see terms' };
