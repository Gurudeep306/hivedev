import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const current = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
export type ThemePref = 'dark' | 'light' | 'system';
export const themePref = (): ThemePref => { try { const t = localStorage.getItem('hive-theme'); return t === 'light' || t === 'system' ? t : 'dark'; } catch { return 'dark'; } };
// "System" follows the device when it switches between light and dark.
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => { if (themePref() === 'system') setTheme('system'); });
export function setTheme(t: 'dark' | 'light' | 'system') {
  try { localStorage.setItem('hive-theme', t); } catch { /* private mode */ }
  const root = document.documentElement;
  // switch without every hover transition firing at once
  root.classList.add('theme-switching');
  root.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', root.dataset.theme === 'light' ? '#f3f1ec' : '#0b0a09');
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  listeners.forEach((l) => l());
}
export const useTheme = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, current);

/** How Hive looks on this device: chat text size, chat width and motion. Kept in the browser, applied before paint by theme.js. */
export type Look = { text: 's' | 'm' | 'l'; width: 'normal' | 'wide'; motion: 'auto' | 'reduce' };
export const LOOK_DEFAULT: Look = { text: 'm', width: 'normal', motion: 'auto' };
export const getLook = (): Look => { try { return { ...LOOK_DEFAULT, ...JSON.parse(localStorage.getItem('hive-look') ?? '{}') }; } catch { return LOOK_DEFAULT; } };
export function setLook(l: Look) {
  try { localStorage.setItem('hive-look', JSON.stringify(l)); } catch { /* private mode */ }
  const r = document.documentElement;
  for (const k of ['text', 'width', 'motion'] as const) { if (l[k] === LOOK_DEFAULT[k]) delete r.dataset[k]; else r.dataset[k] = l[k]; }
}
