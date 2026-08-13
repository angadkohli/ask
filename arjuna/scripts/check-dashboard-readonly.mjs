#!/usr/bin/env node
// Dashboard read-only CI check (spec §15.3), mirroring the LLM wall:
// - router.ts / render.ts: GET routes only, SELECT-only SQL
// - auth.ts: exactly one POST (the /app/login PIN form) and zero SQL
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/dashboard');
const violations = [];

for (const name of fs.readdirSync(dir)) {
  if (!/\.(ts|js)$/.test(name)) continue;
  const src = fs.readFileSync(path.join(dir, name), 'utf8');
  const mutatingRoutes = src.match(/\.(post|put|delete|patch)\s*\(/g) ?? [];
  // uppercase-only: SQL statement keywords, not method names like hmac.update()
  const sql = src.match(/\b(INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|ALTER TABLE|DROP TABLE|TRUNCATE|CREATE TABLE)\b/g) ?? [];
  if (name === 'auth.ts') {
    const posts = src.match(/\.post\s*\(\s*['"]\/app\/login['"]/g) ?? [];
    if (mutatingRoutes.length !== posts.length || posts.length > 1) {
      violations.push(`auth.ts: only the single /app/login POST is permitted`);
    }
    if (sql.length) violations.push(`auth.ts: SQL keywords found (${sql.join(',')}) — auth must not touch the DB`);
    if (/from\s+['"].*\/db(\.js)?['"]/.test(src)) violations.push('auth.ts: imports db module');
  } else {
    if (mutatingRoutes.length) violations.push(`${name}: mutating route(s) ${mutatingRoutes.join(', ')}`);
    if (sql.length) violations.push(`${name}: mutating SQL keyword(s) ${[...new Set(sql.map((s) => s.toUpperCase()))].join(',')}`);
  }
}

if (violations.length) {
  console.error('DASHBOARD READ-ONLY CHECK FAILED:');
  for (const v of violations) console.error('  ' + v);
  process.exit(1);
}
console.log('Dashboard read-only check passed: GET-only routes, SELECT-only SQL.');
