#!/usr/bin/env node
// AI/determinism wall (spec §1.3): /src/deterministic/** must not import the
// LLM client. Build fails on violation. Also asserts the SDK is imported
// nowhere outside src/ai/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const violations = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|js|mjs)$/.test(entry.name)) checkFile(full);
  }
}

function checkFile(file) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  const src = fs.readFileSync(file, 'utf8');
  const inDeterministic = rel.startsWith('src/deterministic/');
  const inAi = rel.startsWith('src/ai/');
  if (/@anthropic-ai\/sdk/.test(src) && !inAi) {
    violations.push(`${rel}: imports @anthropic-ai/sdk outside src/ai/`);
  }
  if (inDeterministic) {
    if (/from\s+['"].*\/ai\//.test(src) || /import\s*\(.*\/ai\//.test(src)) {
      violations.push(`${rel}: deterministic module imports from src/ai/ (LLM wall)`);
    }
    // Code-shaped patterns only — prose that explains WHY no broker/LLM
    // code exists here (e.g. "no broker read access exists") must not trip
    // this on the word alone, or every honest comment becomes a violation.
    if (/new\s+Anthropic\s*\(|anthropic\.messages\.create|@anthropic-ai\/sdk/i.test(src)) {
      violations.push(`${rel}: deterministic module references the LLM client`);
    }
    if (/\bKiteConnect\b|\.placeOrder\s*\(|\.modifyOrder\s*\(|\.cancelOrder\s*\(/.test(src)) {
      violations.push(`${rel}: deterministic module references broker/order surface`);
    }
  }
}

walk(path.join(root, 'src'));

// No execution/broker code paths may exist anywhere until PH8 (I1, kickoff:
// "no execution code paths, no broker-order code" in PH1-PH3; this sprint
// extends the ban through PH7 — LIVE_SIGNAL is human-executed by design).
function sweepExecution(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sweepExecution(full);
    else if (/\.(ts|js|mjs)$/.test(entry.name)) {
      const rel = path.relative(root, full).replace(/\\/g, '/');
      const src = fs.readFileSync(full, 'utf8');
      if (/\bKiteConnect\b|\.placeOrder\s*\(|\.modifyOrder\s*\(|\.cancelOrder\s*\(/.test(src)) {
        violations.push(`${rel}: execution/broker code path present (forbidden until PH8)`);
      }
    }
  }
}
sweepExecution(path.join(root, 'src'));

if (violations.length) {
  console.error('LLM-WALL CHECK FAILED:');
  for (const v of violations) console.error('  ' + v);
  process.exit(1);
}
console.log('LLM-wall check passed: deterministic core is LLM-free; no execution paths.');
