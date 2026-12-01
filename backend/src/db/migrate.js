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
import { fileURLToPath, pathToFileURL } from 'node:url';
import pool, { closePool } from '../config/db.js';
import { computeTriggerAtUtc } from '../utils/dateEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Ordered list of migration files to execute.
 * Add new .sql files here in sequential order.
 */
export const MIGRATION_FILES = [
  'schema.sql',
  'seeds/categories.sql',
  'migrations/002_add_retry_to_logs.sql',
  'migrations/003_create_password_resets.sql',
  'migrations/004_multi_tenant_email_scope.sql',
  'migrations/005_add_next_trigger_at.sql',
  'migrations/006_add_email_verification.sql',
];

/**
 * Executes all sequential SQL migrations and backfills any missing UTC trigger timestamps.
 */
export async function runMigrations({ silent = false } = {}) {
  if (!silent) console.log('🔄 Starting database migrations...\n');
  let addedEmailVerifiedColumn = false;

  for (const file of MIGRATION_FILES) {
    const filePath = path.join(__dirname, file);

    if (!fs.existsSync(filePath)) {
      throw new Error(`Migration file not found: ${filePath}`);
    }

    const sql = fs.readFileSync(filePath, 'utf8');

    const cleaned = sql
      .split('\n')
      .map((line) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('--')) return '';
        const commentIdx = line.indexOf('--');
        if (commentIdx > 0) return line.substring(0, commentIdx);
        return line;
      })
      .join('\n');

    const statements = cleaned
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    if (!silent) console.log(`📄 Running: ${file} (${statements.length} statements)`);

    for (const statement of statements) {
      try {
        await pool.execute(statement);
        if (
          file === 'migrations/006_add_email_verification.sql' &&
          statement.includes('ADD COLUMN email_verified_at')
        ) {
          addedEmailVerifiedColumn = true;
        }
      } catch (err) {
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
        throw err;
      }
    }

    if (!silent) console.log(`   ✅ ${file} completed`);
  }

  // One-time backfill for pre-existing primary active accounts when email_verified_at is first introduced
  if (addedEmailVerifiedColumn) {
    const [backfillRes] = await pool.execute(`
      UPDATE users
      SET email_verified_at = NOW()
      WHERE account_id IS NULL
        AND status = 'active'
        AND email_verified_at IS NULL
    `);
    if (!silent && backfillRes.affectedRows > 0) {
      console.log(`🔄 Backfilled email_verified_at for ${backfillRes.affectedRows} existing account(s)`);
    }
  }

  // Backfill next_trigger_at for existing reminders that predate migration 005
  const [unbackfilled] = await pool.execute(`
    SELECT
      r.id,
      DATE_FORMAT(r.next_reminder_date, '%Y-%m-%d') AS next_reminder_date,
      TIME_FORMAT(r.preferred_time, '%H:%i:%s') AS preferred_time,
      u.timezone
    FROM reminders r
    JOIN users u ON r.user_id = u.id
    WHERE r.next_reminder_date IS NOT NULL
      AND r.next_trigger_at IS NULL
  `);

  for (const row of unbackfilled) {
    const triggerAt = computeTriggerAtUtc(
      row.next_reminder_date,
      row.preferred_time,
      row.timezone || 'Asia/Kathmandu',
    );
    await pool.execute(
      'UPDATE reminders SET next_trigger_at = ? WHERE id = ?',
      [triggerAt, row.id],
    );
  }

  if (!silent) {
    if (unbackfilled.length > 0) {
      console.log(`🔄 Backfilled next_trigger_at for ${unbackfilled.length} existing reminder(s)`);
    }
    console.log('\n✅ All migrations completed successfully.');
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runMigrations()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async () => {
      await closePool();
      process.exit(1);
    });
}
