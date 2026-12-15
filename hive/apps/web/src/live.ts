import { useEffect } from 'react';
import { DEMO } from './demo/flag';

type Handler = (type: string, payload: { at: number; data: any }) => void;
const handlers = new Set<Handler>();
let source: EventSource | null = null;
const TYPES = ['audit', 'security', 'member.joined', 'member.disabled', 'backup.done', 'backup.verified', 'backup.verify_failed', 'github.connected', 'break-glass', 'fuel.alert', 'guard.changed',
  'bridge.paired', 'bridge.online', 'bridge.offline', 'bridge.agents', 'bridge.removed', 'bridge.rejected', 'bridge.event', 'bridge.plans', 'bridge.session', 'exam.progress', 'keyring.changed', 'fuel.updated',
  'run.event', 'run.done', 'run.failed', 'run.cancelled', 'inbox.new', 'inbox.answered', 'decision.vetoed', 'scout.message'];

/** One EventSource for the app; the browser resumes with Last-Event-ID on its own after a drop. */
export function connectLive() {
  if (source || DEMO) return;
  source = new EventSource('/api/stream');
  for (const t of TYPES) source.addEventListener(t, (e) => { const p = JSON.parse((e as MessageEvent).data); handlers.forEach((h) => h(t, p)); });
}
export function disconnectLive() { source?.close(); source = null; }
export function useLive(h: Handler) { useEffect(() => { handlers.add(h); return () => { handlers.delete(h); }; }, [h]); }
