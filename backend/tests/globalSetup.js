import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

export async function setup() {
  process.env.NODE_ENV = 'test';

  const testEnvPath = path.join(backendRoot, '.env.test');
  const defaultEnvPath = path.join(backendRoot, '.env');

  if (fs.existsSync(testEnvPath)) {
    dotenv.config({ path: testEnvPath, override: true });
  } else {
    dotenv.config({ path: defaultEnvPath });
    if (
      process.env.DB_NAME &&
      !process.env.DB_NAME.endsWith('_test') &&
      !process.env.DB_NAME.endsWith('_test_db')
    ) {
      process.env.DB_NAME = `${process.env.DB_NAME}_test`;
    }
  }

  const dbName = process.env.DB_NAME || 'remainder_test_db';
  if (!/^[a-zA-Z0-9_]+$/.test(dbName)) {
    throw new Error(`Unsafe test database name: ${dbName}`);
  }

  // Ensure isolated test database exists before pool/migrations connect
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
  });
  try {
    await conn.execute(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } finally {
    await conn.end();
  }

  const { runMigrations } = await import('../src/db/migrate.js');
  const { closePool } = await import('../src/config/db.js');

  await runMigrations({ silent: true });
  await closePool();
}
