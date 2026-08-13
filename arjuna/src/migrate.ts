// Standalone migration entrypoint: npm run migrate
import { runMigrations, pool } from './db.js';

runMigrations()
  .then(() => {
    console.log('migrations complete');
    return pool.end();
  })
  .catch((e) => {
    console.error('migration failed:', e.message);
    process.exit(1);
  });
