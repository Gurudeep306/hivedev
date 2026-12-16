import { describe, expect, it } from 'vitest';
import { limitFromError, readAskLine, readLimitLine } from '../src/plans.js';

// Shapes as the installed programs describe them: Claude Code's rate_limit_event (status, resetsAt in epoch seconds,
// rateLimitType, utilization as a fraction) and Codex's rate_limits (used_percent, window_minutes, resets_at).
const NOW = Date.UTC(2026, 11, 15, 10, 0, 0);

describe('plan account limits', () => {
  it('reads Claude Code’s rate limit event', () => {
    const l = readLimitLine('claude', { type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', resetsAt: NOW / 1000 + 3600, rateLimitType: 'five_hour', utilization: 0.83 } }, NOW);
    expect(l).toEqual([{ label: '5-hour limit', usedPct: 83, resetsAt: NOW + 3_600_000, status: 'warn' }]);
  });
  it('reads every window when Claude Code sends them', () => {
    const l = readLimitLine('claude', { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', five_hour: { utilization: 1, resetsAt: NOW / 1000 + 60, status: 'rejected' }, seven_day: { utilization: 0.4, resetsAt: NOW / 1000 + 86400 } } }, NOW);
    expect(l?.map((x) => [x.label, Math.round(x.usedPct ?? -1), x.status])).toEqual([['5-hour limit', 100, 'hit'], ['Weekly limit', 40, 'ok']]);
  });
  it('reads Codex’s rate limits, old and new shapes', () => {
    const a = readLimitLine('codex', { msg: { type: 'token_count', rate_limits: { primary: { used_percent: 12.5, window_minutes: 300, resets_in_seconds: 600 }, secondary: { used_percent: 91, window_minutes: 10080, resets_at: NOW / 1000 + 7200 } } } }, NOW);
    expect(a).toEqual([
      { label: '5-hour limit', usedPct: 12.5, resetsAt: NOW + 600_000, status: 'ok' },
      { label: 'Weekly limit', usedPct: 91, resetsAt: NOW + 7_200_000, status: 'warn' },
    ]);
    const b = readLimitLine('codex', { rate_limits: [{ limit_id: 'codex', limit_name: null, primary_limit: { used_percent: 100, window_minutes: 300, resets_at: NOW / 1000 + 60 }, secondary_limit: null }] }, NOW);
    expect(b?.[0]).toMatchObject({ label: '5-hour limit', status: 'hit' });
  });
  it('ignores lines without limits, and limit lines carry no answer text', () => {
    expect(readLimitLine('claude', { type: 'assistant' })).toBeNull();
    expect(readLimitLine('codex', { type: 'item.completed' })).toBeNull();
    const r = readAskLine('claude', JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', rateLimitType: 'seven_day', utilization: 0.1 } }));
    expect(r?.delta).toBeUndefined();
    expect(r?.limits?.[0]?.label).toBe('Weekly limit');
  });
  it('keeps a plan program’s thinking apart from its answer', () => {
    expect(readAskLine('claude', JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'Weigh both.' } } }))).toEqual({ think: 'Weigh both.' });
    expect(readAskLine('claude', JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Yes.' } } }))).toEqual({ delta: 'Yes.' });
    expect(readAskLine('codex', JSON.stringify({ type: 'item.completed', item: { type: 'reasoning', text: 'Check the docs.' } }))?.think).toContain('Check the docs.');
    expect(readAskLine('antigravity', JSON.stringify({ type: 'thought', text: 'Hmm.' }))).toEqual({ think: 'Hmm.' });
  });
  it('reads a hit limit and when it lifts from error text', () => {
    expect(limitFromError('Claude AI usage limit reached|1765800000', NOW)).toMatchObject({ status: 'hit', resetsAt: 1765800000 * 1000 });
    expect(limitFromError('You’ve hit your usage limit. Try again in 2 hours 5 minutes.', NOW)?.resetsAt).toBe(NOW + 125 * 60_000);
    const at = limitFromError('You’ve hit your weekly limit · resets 7pm', NOW);
    expect(at?.label).toBe('Weekly limit');
    expect(new Date(at!.resetsAt!).getHours()).toBe(19);
    expect(limitFromError('Network error, try again', NOW)).toBeNull();
  });
});
