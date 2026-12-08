import 'dotenv/config';
import { migrateDatabase, pool } from '../db.js';

try {
  await migrateDatabase();
  console.info('Migrations MySQL terminées.');
} catch (error) {
  console.error('Échec des migrations MySQL :', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
