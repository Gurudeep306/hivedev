import { useEffect, useSyncExternalStore } from 'react';

/** The name of the thing a detail page shows (a run, a project…), for the breadcrumb and the tab title. */
let label: string | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function useCrumb(l: string | null | undefined) {
  useEffect(() => {
    if (!l) return;
    label = l; emit();
    return () => { if (label === l) { label = null; emit(); } };
  }, [l]);
}
export const useCrumbLabel = () => useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => label);
