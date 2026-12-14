import type { Ownership } from '../db/schema.js';

/** `src/` matches everything under src; `*.md` and `src/**\/x.ts` style globs work; anything else is an exact path. */
export function matches(pattern: string, path: string) {
  const p = pattern.replace(/^\.\//, '');
  if (p.endsWith('/')) return path.startsWith(p);
  if (!/[*?]/.test(p)) return path === p || path.startsWith(`${p}/`);
  const re = new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(?:.*/)?').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')}$`);
  return re.test(path);
}

export type OwnershipCheck = { refused: string[]; notice: string[] };

/** Read-only paths a worker touched are refused; paths it may edit, or that nobody listed, get a notice. */
export function checkOwnership(o: Ownership, files: string[]): OwnershipCheck {
  const refused: string[] = [], notice: string[] = [];
  for (const f of files) {
    if (o.readOnly.some((p) => matches(p, f))) refused.push(f);
    else if (o.owns.some((p) => matches(p, f))) continue;
    else notice.push(f);
  }
  return { refused, notice };
}
