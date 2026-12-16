import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VERSION } from '../src/config.js';

// The npm package: the version the Bridge reports must be the one published, and the package must stand alone.
describe('npm package', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  it('reports the published version', () => expect(VERSION).toBe(pkg.version));
  it('has no runtime dependencies (everything is bundled)', () => expect(pkg.dependencies ?? {}).toEqual({}));
  it('ships the bundle, readme and licence, with a bin', () => {
    expect(pkg.bin['hive-bridge']).toBe('dist/hive-bridge.mjs');
    expect(pkg.files).toEqual(expect.arrayContaining(['dist/hive-bridge.mjs', 'README.md', 'LICENSE']));
    expect(pkg.private).toBeUndefined();
    expect(pkg.license).toBe('Apache-2.0');
  });
});
