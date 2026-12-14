import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const current = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
export function setTheme(t: 'dark' | 'light' | 'system') {
  try { localStorage.setItem('hive-theme', t); } catch { /* private mode */ }
  document.documentElement.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : t;
  listeners.forEach((l) => l());
}
export const useTheme = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, current);
