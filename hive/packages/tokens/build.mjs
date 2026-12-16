// Builds dist/tokens.css from tokens.json. `--check` fails if the two themes don't define the same tokens.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const t = JSON.parse(readFileSync(new URL('./tokens.json', import.meta.url), 'utf8'));
const dark = Object.keys(t.themes.dark).sort().join(), light = Object.keys(t.themes.light).sort().join();
if (dark !== light) { console.error('Themes define different tokens'); process.exit(1); }
const lattice = (th) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='55.43' height='96'%3E%3Cpath d='M0 16 L27.71 0 L55.43 16 V48 L27.71 64 L0 48 Z M27.71 64 V96' fill='none' stroke='${encodeURIComponent(th['lattice-stroke'])}' stroke-opacity='${th['lattice-opacity']}' stroke-width='1'/%3E%3C/svg%3E")`;
const theme = (name) => { const th = t.themes[name]; return `[data-theme='${name}'] {\n  color-scheme: ${name};\n` + Object.entries(th).filter(([k]) => !k.startsWith('lattice-')).map(([k, v]) => `  --${k === 'grain-opacity' ? 'grain-o' : k}: ${v};`).join('\n') + `\n  --lattice: ${lattice(th)};\n}`; };
const base = `:root {\n` + Object.entries(t.base).map(([k, v]) => `  --${k.replace('font-', '')}: ${v.$value};`).join('\n') + `\n}`;
const css = `/* Generated from tokens.json — do not edit. */\n${base}\n${theme('dark')}\n${theme('light')}\n`;
if (!process.argv.includes('--check')) { mkdirSync(new URL('./dist/', import.meta.url), { recursive: true }); writeFileSync(new URL('./dist/tokens.css', import.meta.url), css); }
console.log(`tokens ok: ${Object.keys(t.themes.dark).length} per theme`);
