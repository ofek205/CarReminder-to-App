#!/usr/bin/env node
/**
 * Fail the build if the client bundle contains provider API keys.
 *
 * Vite inlines every `VITE_*` value into the JS it ships. Groq keys start
 * with `gsk_`, Google/Gemini keys start with `AIza`, Anthropic keys start
 * with `sk-ant-`, xAI keys start with `xai-`, and the old client env names
 * were `VITE_*_API_KEY`. Any of those in `dist/` means a secret (or a
 * name that would encourage putting one in a VITE_ var) reached the browser.
 *
 * Never prints a matched secret. Reports the file, the rule, and the
 * match length only.
 *
 * Usage:
 *   node scripts/check-bundle-secrets.mjs
 *   node scripts/check-bundle-secrets.mjs --dir dist
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
const dirFlag = args.indexOf('--dir');
const DIST = path.resolve(ROOT, dirFlag >= 0 ? args[dirFlag + 1] : 'dist');

const TEXT_EXT = new Set([
  '.js', '.mjs', '.cjs', '.css', '.html', '.json', '.map', '.txt', '.svg', '.webmanifest',
]);

const RULES = [
  { id: 'groq-key', re: /gsk_[A-Za-z0-9]+/g },
  { id: 'google-api-key', re: /AIza[A-Za-z0-9_-]+/g },
  { id: 'anthropic-key', re: /sk-ant-[A-Za-z0-9_-]+/g },
  { id: 'xai-key', re: /xai-[A-Za-z0-9_-]+/g },
  { id: 'vite-api-key-name', re: /\bVITE_[A-Z0-9_]*API_KEY\b/g },
];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

if (!fs.existsSync(DIST)) {
  console.error(`[bundle-secrets] ${path.relative(ROOT, DIST) || DIST} is missing. Run npm run build first.`);
  process.exit(1);
}

const findings = [];
for (const file of walk(DIST)) {
  const ext = path.extname(file).toLowerCase();
  if (ext && !TEXT_EXT.has(ext)) continue;
  let data;
  try {
    data = fs.readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    const matches = data.match(rule.re);
    if (!matches) continue;
    findings.push({
      file: path.relative(ROOT, file),
      rule: rule.id,
      count: matches.length,
      lengths: [...new Set(matches.map((m) => m.length))].sort((a, b) => a - b),
    });
  }
}

if (findings.length) {
  console.error('[bundle-secrets] BLOCKED: client bundle contains provider key material or VITE_*_API_KEY names.');
  for (const f of findings) {
    console.error(`  ${f.file}: ${f.rule} count=${f.count} lengths=${f.lengths.join(',')}`);
  }
  console.error('Provider keys belong in Supabase Edge Function secrets (GROQ_API_KEY, GEMINI_API_KEY), never in VITE_ vars.');
  process.exit(1);
}

console.log(`[bundle-secrets] ok — scanned ${path.relative(ROOT, DIST) || DIST}`);
