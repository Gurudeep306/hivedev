import { describe, expect, it } from 'vitest';
import { pairFromEnv } from '../src/config.js';

describe('cloud box pairing', () => {
  it('reads "<address> <code>" from HIVE_PAIR', () => {
    expect(pairFromEnv('https://hive.test ABCD-EFGH\n')).toEqual(['https://hive.test', 'ABCD-EFGH']);
  });
  it('explains what to do when it is missing or odd', () => {
    expect(() => pairFromEnv(undefined)).toThrow(/HIVE_PAIR/);
    expect(() => pairFromEnv('https://hive.test')).toThrow(/HIVE_PAIR/);
    expect(() => pairFromEnv('https://hive.test ABCD-EFGH; rm -rf /')).toThrow(/HIVE_PAIR/);
  });
});
