import { useEffect, useRef } from 'react';
import { useTheme } from '../theme';

/*
 * Cloudflare Turnstile, the free bot check. Only rendered when the owner has added keys; the script loads on first use
 * (the server's CSP allows Cloudflare only then). It hands back a one-use token.
 */
type TS = { render: (el: HTMLElement, o: Record<string, unknown>) => string; remove: (id: string) => void };
declare global { interface Window { turnstile?: TS } }
let loading: Promise<TS> | null = null;
const load = () => (loading ??= new Promise<TS>((ok, bad) => {
  if (window.turnstile) return ok(window.turnstile);
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  s.async = true;
  s.onload = () => (window.turnstile ? ok(window.turnstile) : bad(new Error('no turnstile')));
  s.onerror = () => { loading = null; bad(new Error('Couldn’t load the bot check.')); };
  document.head.appendChild(s);
}));

export function Turnstile({ siteKey, onToken }: { siteKey: string; onToken: (t: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  useEffect(() => {
    let id: string | undefined, live = true;
    load().then((ts) => {
      if (!live || !ref.current) return;
      id = ts.render(ref.current, {
        sitekey: siteKey, theme: theme === 'light' ? 'light' : 'dark', size: 'flexible', appearance: 'interaction-only',
        callback: (t: string) => onToken(t), 'expired-callback': () => onToken(null), 'error-callback': () => onToken(null),
      });
    }, () => onToken(null));
    return () => { live = false; if (id) window.turnstile?.remove(id); };
  }, [siteKey, theme]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={ref} className="ts-box" aria-label="Check that you’re a person" />;
}
