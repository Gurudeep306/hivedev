import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const current = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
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
