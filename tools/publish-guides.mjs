// Copies the guides that are meant for the public from docs/ into frontend/public/guides/, so the public documentation page can offer them.
// Run before building the frontend (npm run build does it). The copies are not kept in git: docs/ holds the originals.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const GUIDES = ['Akery-Accounting-Manual.pdf', 'Akery-Accounting-product-sheet.pdf', 'Akery-Production-and-Accounting-Demonstration.pdf', 'Akery-Mine-Production-Setup.pdf'];
const out = resolve(root, 'frontend/public/guides');
mkdirSync(out, { recursive: true });
for (const name of GUIDES) {
  const from = resolve(root, 'docs', name);
  if (!existsSync(from)) { console.error('missing: docs/' + name); process.exitCode = 1; continue; }
  copyFileSync(from, resolve(out, name));
  console.log(name, (statSync(from).size / 1048576).toFixed(1) + ' MB');
}
