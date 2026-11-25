#!/usr/bin/env node

/**
 * Minimalist SQL migration runner.
 * Executes .sql files sequentially from the src/db/ directory.
 *
 * Usage:
 *   npm run db:migrate
 *   node src/db/migrate.js
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Load .env before importing config (which validates env vars)
dotenv.config();

// Dynamic import so env vars are ready before Zod validates
const { default: pool, closePool } = await import('../config/db.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Ordered list of migration files to execute.
 * Add new .sql files here in sequential order.
 */
const MIGRATION_FILES = [
  'schema.sql',
  'seeds/categories.sql',
  'migrations/002_add_retry_to_logs.sql',
  'migrations/003_create_password_resets.sql',
  'migrations/004_multi_tenant_email_scope.sql',
];

async function runMigrations() {
  console.log('🔄 Starting database migrations...\n');

  for (const file of MIGRATION_FILES) {
    const filePath = path.join(__dirname, file);

    if (!fs.existsSync(filePath)) {
      console.error(`❌ Migration file not found: ${filePath}`);
      process.exit(1);
    }

    const sql = fs.readFileSync(filePath, 'utf8');

    // Strip full-line SQL comments and blank lines, then split on semicolons.
    // This avoids breaking on semicolons inside comments.
    const cleaned = sql
      .split('\n')
      .map((line) => {
        const trimmed = line.trim();
        // Remove full-line comments (-- ...)
        if (trimmed.startsWith('--')) return '';
        // Remove inline comments at end of line (but keep content before --)
        const commentIdx = line.indexOf('--');
        if (commentIdx > 0) return line.substring(0, commentIdx);
        return line;
      })
      .join('\n');

    const statements = cleaned
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    console.log(`📄 Running: ${file} (${statements.length} statements)`);

    for (const statement of statements) {
      try {
        await pool.execute(statement);
      } catch (err) {
        // Ignore duplicate column (1060), duplicate key (1061), or cant drop missing index (1091) for idempotent re-runs
        if (
          err.errno === 1060 ||
          err.code === 'ER_DUP_FIELDNAME' ||
          err.errno === 1061 ||
          err.code === 'ER_DUP_KEYNAME' ||
          err.errno === 1091 ||
          err.code === 'ER_CANT_DROP_FIELD_OR_KEY'
        ) {
          continue;
        }

        console.error(`\n❌ Migration failed in ${file}:`);
        console.error(`   Statement: ${statement.substring(0, 120)}...`);
        console.error(`   Error: ${err.message}\n`);
        await closePool();
        process.exit(1);
      }
    }

    console.log(`   ✅ ${file} completed`);
  }

  console.log('\n✅ All migrations completed successfully.');
  await closePool();
  process.exit(0);
}

runMigrations();
