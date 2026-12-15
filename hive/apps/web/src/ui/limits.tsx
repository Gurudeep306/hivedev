// A plan account's limits, as its own program reported them: how much is used and when each resets.
export type PlanLimit = { label: string; usedPct: number | null; resetsAt: number | null; status: 'ok' | 'warn' | 'hit' };

/** "in 2 h 14 min", "at 7:00 pm", "Tue at 9:00 am": short, in the reader's own clock. */
export function resetText(at: number | null, now = Date.now()) {
  if (!at) return null;
  const ms = at - now;
  if (ms <= 0) return 'now';
  const min = Math.round(ms / 60_000);
  if (min < 60) return `in ${Math.max(1, min)} min`;
  if (min < 6 * 60) return `in ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
  const d = new Date(at), time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date(now).toDateString() ? `at ${time}` : `${d.toLocaleDateString(undefined, { weekday: 'short' })} at ${time}`;
}

export function LimitMeters({ limits }: { limits: PlanLimit[] }) {
  if (!limits.length) return null;
  return (
    <ul className="limits" aria-label="Plan limits">
      {limits.map((l) => {
        const pct = l.usedPct == null ? (l.status === 'hit' ? 100 : null) : Math.min(100, l.usedPct);
        const when = resetText(l.resetsAt);
        return (
          <li key={l.label} className={`lim ${l.status}`}>
            <span className="lim-l">{l.label}</span>
            <span className="lim-bar" role="meter" aria-label={`${l.label} used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}><i style={{ width: `${pct ?? 0}%` }} /></span>
            <span className="lim-v">{l.status === 'hit' ? 'Used up' : pct == null ? 'In use' : `${Math.round(pct)}%`}{when ? ` · resets ${when}` : ''}</span>
          </li>
        );
      })}
    </ul>
  );
}
