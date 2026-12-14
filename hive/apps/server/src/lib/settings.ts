import { eq } from 'drizzle-orm';
import type { DB } from '../db/index.js';
import { settings } from '../db/schema.js';

export const getSetting = <T>(db: DB, key: string): T | undefined => db.select().from(settings).where(eq(settings.key, key)).get()?.value as T | undefined;
export const setSetting = (db: DB, key: string, value: unknown) =>
  db.insert(settings).values({ key, value: value as object, updatedAt: Date.now() }).onConflictDoUpdate({ target: settings.key, set: { value: value as object, updatedAt: Date.now() } }).run();
export const deleteSetting = (db: DB, key: string) => db.delete(settings).where(eq(settings.key, key)).run();
