import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const Card = z.object({
  id: z.string(), status: z.enum(['ok', 'caution', 'blocked']), checkedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  summary: z.string(), privacy: z.string().nullable().optional(), sources: z.array(z.object({ label: z.string(), url: z.string().url() })),
});
export type TermsCard = z.infer<typeof Card> & { stale: boolean };
const RECHECK_DAYS = 90;

/** Terms cards are files in the repo (hive/terms) so anyone can correct them by pull request. */
export function loadTerms(dir = process.env.HIVE_TERMS_DIR ?? fileURLToPath(new URL('../../../../terms', import.meta.url))): Map<string, TermsCard> {
  const out = new Map<string, TermsCard>();
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const c = Card.parse(JSON.parse(readFileSync(join(dir, f), 'utf8')));
    out.set(c.id, { ...c, stale: !c.checkedOn || Date.now() - Date.parse(c.checkedOn) > RECHECK_DAYS * 864e5 });
  }
  return out;
}
