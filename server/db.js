import mysql from 'mysql2/promise';
import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const sslCa = process.env.MYSQL_SSL_CA_FILE
  ? readFileSync(process.env.MYSQL_SSL_CA_FILE)
  : process.env.MYSQL_SSL_CA_BASE64
    ? Buffer.from(process.env.MYSQL_SSL_CA_BASE64, 'base64')
    : null;
const ssl = (sslCa || process.env.MYSQL_SSL === 'true')
  ? { ...(sslCa ? { ca: sslCa } : {}), rejectUnauthorized: true }
  : undefined;

export const pool = mysql.createPool({
  host: process.env.MYSQL_HOST || '127.0.0.1',
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || 'omnibiz',
  password: process.env.MYSQL_PASSWORD || 'omnibiz_dev_password',
  database: process.env.MYSQL_DATABASE || 'omnibiz',
  waitForConnections: true,
  connectionLimit: Number(process.env.MYSQL_POOL_SIZE || 10),
  queueLimit: 0,
  charset: 'utf8mb4',
  timezone: 'Z',
  decimalNumbers: true,
  ssl,
  allowPublicKeyRetrieval: process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true',
});

export async function pingDatabase() {
  await pool.query('SELECT 1');
}

function splitSql(sql) {
  return sql
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
}

export async function migrateDatabase() {
  const connection = await pool.getConnection();
  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(255) PRIMARY KEY,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB
    `);
    const [appliedRows] = await connection.query('SELECT version FROM schema_migrations');
    const applied = new Set(appliedRows.map((row) => row.version));
    const files = (await readdir(path.join(here, 'migrations')))
      .filter((name) => name.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await readFile(path.join(here, 'migrations', file), 'utf8');
      for (const statement of splitSql(sql)) await connection.query(statement);
      await connection.query('INSERT INTO schema_migrations (version) VALUES (?)', [file]);
      console.info(`[db] migration appliquée: ${file}`);
    }
  } finally {
    connection.release();
  }
}
