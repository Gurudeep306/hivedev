import { describe, expect, it } from 'vitest';
import { checkVars, fill, nextRun, varsIn, type Template } from '../src/pipeline/playbooks.js';

const t: Template = {
  title: 'Bump {{pkg}}', goal: 'Upgrade {{pkg}} to {{version}} and fix what breaks.', acceptance: ['{{pkg}} is at {{version}}'], risks: [], master: null,
  workers: [{ agentId: 'codex-acp', task: 'Update docs for {{ pkg }}', ownership: { owns: [], mayEdit: [], readOnly: [] } }],
  budget: { maxTurns: 10, maxMinutes: 30, maxPaidInr: 0 }, allowedProviders: ['claude'],
};

describe('playbook templates', () => {
  it('finds and fills variables everywhere', () => {
    expect(varsIn(t)).toEqual(['pkg', 'version']);
    const f = fill(t, { pkg: 'react', version: '19.2.0' });
    expect(f.title).toBe('Bump react');
    expect(f.acceptance[0]).toBe('react is at 19.2.0');
    expect(f.workers[0]!.task).toBe('Update docs for react');
  });
  it('checks values against their rules', () => {
    const rules = [{ name: 'pkg', values: ['react', 'vite'] }, { name: 'version', pattern: '\\d+\\.\\d+\\.\\d+' }];
    expect(checkVars(rules, t, { pkg: 'react', version: '19.2.0' })).toBeNull();
    expect(checkVars(rules, t, { pkg: 'left-pad', version: '1.0.0' })).toContain('must be one of');
    expect(checkVars(rules, t, { pkg: 'react', version: 'latest' })).toContain("doesn't match");
    expect(checkVars(rules, t, { pkg: 'react' })).toContain('{{version}}');
    expect(checkVars([], t, { pkg: '{{version}}', version: '1' })).toContain("can't contain");
  });
});

describe('schedules', () => {
  it('fires at the wall-clock time in its own time zone', () => {
    // Monday 2026-12-14 10:00 UTC = 15:30 in Kolkata.
    const mon = Date.UTC(2026, 11, 14, 10, 0);
    expect(new Date(nextRun({ every: 'day', at: '09:00', tz: 'Asia/Kolkata' }, mon)).toISOString()).toBe('2026-12-15T03:30:00.000Z');
    expect(new Date(nextRun({ every: 'day', at: '16:00', tz: 'Asia/Kolkata' }, mon)).toISOString()).toBe('2026-12-14T10:30:00.000Z');
  });
  it('skips weekends for weekdays and finds the right day for weekly', () => {
    const fri = Date.UTC(2026, 11, 18, 12, 0); // Friday, after 09:00 UTC
    expect(new Date(nextRun({ every: 'weekdays', at: '09:00', tz: 'UTC' }, fri)).toISOString()).toBe('2026-12-21T09:00:00.000Z');
    expect(new Date(nextRun({ every: 'week', day: 3, at: '07:15', tz: 'UTC' }, fri)).toISOString()).toBe('2026-12-23T07:15:00.000Z');
  });
  it('handles daylight saving', () => {
    // New York moves to summer time on 2026-03-08: 09:00 local is 14:00 UTC before, 13:00 after.
    expect(new Date(nextRun({ every: 'day', at: '09:00', tz: 'America/New_York' }, Date.UTC(2026, 2, 7, 15))).toISOString()).toBe('2026-03-08T13:00:00.000Z');
    expect(new Date(nextRun({ every: 'day', at: '09:00', tz: 'America/New_York' }, Date.UTC(2026, 2, 6, 15))).toISOString()).toBe('2026-03-07T14:00:00.000Z');
  });
});
