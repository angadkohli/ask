import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';
import { log } from './log.js';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 5,
  ssl: env.DATABASE_URL.includes('localhost') ? undefined : { rejectUnauthorized: false },
});

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<pg.QueryResult<T>> {
  return pool.query<T>(text, params);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations(): Promise<void> {
  await query(`CREATE TABLE IF NOT EXISTS schema_migrations(
    name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT now())`);
  const dir = path.resolve(__dirname, '../migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    const done = await query('SELECT 1 FROM schema_migrations WHERE name=$1', [f]);
    if (done.rowCount) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    log.info('migrate', `applying ${f}`);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [f]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
}

// system_flags helpers (used for /halt persistence — I8 — and mute state)
export async function getFlag(key: string): Promise<string | null> {
  const r = await query<{ value: string }>('SELECT value FROM system_flags WHERE key=$1', [key]);
  return r.rows[0]?.value ?? null;
}

export async function setFlag(key: string, value: string, note?: string): Promise<void> {
  await query(
    `INSERT INTO system_flags(key,value,note,updated_at) VALUES($1,$2,$3,now())
     ON CONFLICT(key) DO UPDATE SET value=$2, note=$3, updated_at=now()`,
    [key, value, note ?? null]
  );
}
