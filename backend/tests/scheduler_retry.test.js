import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pool, { closePool } from '../src/config/db.js';
import {
  isReminderDueForOwner,
  queryDueReminders,
  processDueReminders,
  calculateNextStateAfterDispatch,
} from '../src/services/dispatchEngine.js';
import {
  queryPendingRetries,
  processPendingRetries,
} from '../src/services/retryService.js';
import { computeTriggerAtUtc } from '../src/utils/dateEngine.js';
import { calculateNextRetry, logAttempt } from '../src/services/loggerService.js';

describe('Scheduler Indexed UTC Triggers, SKIP LOCKED Dispatch & Retry Service Tests', () => {
  const ts = Date.now();
  let ktmUserId = null;
  let nyUserId = null;
  let ktmReminderId = null;
  let nyReminderId = null;
  let testLogId = null;

  beforeAll(async () => {
    // 1. User in Asia/Kathmandu (UTC+5:45)
    const [ktmRes] = await pool.execute(
      `INSERT INTO users (full_name, email, password_hash, role, status, timezone)
       VALUES (?, ?, 'hash', 'user', 'active', 'Asia/Kathmandu')`,
      [`KTM User ${ts}`, `ktm_${ts}@example.com`],
    );
    ktmUserId = ktmRes.insertId;

    // 2. User in America/New_York (UTC-5)
    const [nyRes] = await pool.execute(
      `INSERT INTO users (full_name, email, password_hash, role, status, timezone)
       VALUES (?, ?, 'hash', 'user', 'active', 'America/New_York')`,
      [`NY User ${ts}`, `ny_${ts}@example.com`],
    );
    nyUserId = nyRes.insertId;

    // Schedule both for 2026-12-10 09:00:00 local time:
    // - KTM: 2026-12-10 03:15:00 UTC
    // - NY:  2026-12-10 14:00:00 UTC
    const ktmTrigger = computeTriggerAtUtc('2026-12-10', '09:00:00', 'Asia/Kathmandu');
    const nyTrigger = computeTriggerAtUtc('2026-12-10', '09:00:00', 'America/New_York');

    const [rKtm] = await pool.execute(
      `INSERT INTO reminders (
         user_id, title, deadline_date, preferred_time, recurrence, lead_days,
         re_remind_interval, channel_push, status, next_reminder_date, next_trigger_at
       ) VALUES (?, 'KTM Morning Tax', '2026-12-15', '09:00:00', 'none', 5, 'every_3_days', TRUE, 'scheduled', '2026-12-10', ?)`,
      [ktmUserId, ktmTrigger],
    );
    ktmReminderId = rKtm.insertId;

    const [rNy] = await pool.execute(
      `INSERT INTO reminders (
         user_id, title, deadline_date, preferred_time, recurrence, lead_days,
         re_remind_interval, channel_push, status, next_reminder_date, next_trigger_at
       ) VALUES (?, 'NY Morning Tax', '2026-12-15', '09:00:00', 'none', 5, 'every_3_days', TRUE, 'scheduled', '2026-12-10', ?)`,
      [nyUserId, nyTrigger],
    );
    nyReminderId = rNy.insertId;
  });

  afterAll(async () => {
    await pool.execute('DELETE FROM users WHERE id IN (?, ?)', [ktmUserId, nyUserId]);
    await closePool();
  });

  describe('UTC Trigger Computation & Indexed SQL Range Scan', () => {
    it('should convert local reminder date/time cleanly into UTC next_trigger_at', () => {
      expect(computeTriggerAtUtc('2026-12-10', '09:00:00', 'Asia/Kathmandu')).toBe(
        '2026-12-10 03:15:00',
      );
      expect(computeTriggerAtUtc('2026-12-10', '09:00:00', 'America/New_York')).toBe(
        '2026-12-10 14:00:00',
      );
      expect(computeTriggerAtUtc(null)).toBeNull();
    });

    it('should return only KTM reminder at 2026-12-10T03:30:00Z via indexed SQL scan', async () => {
      const due = await queryDueReminders('2026-12-10T03:30:00Z');
      const dueIds = due.map((r) => r.id);

      expect(dueIds).toContain(ktmReminderId);
      expect(dueIds).not.toContain(nyReminderId);
    });

    it('should evaluate isReminderDueForOwner consistently across timezones', () => {
      const utcMoment = '2026-12-10T03:30:00Z';
      expect(
        isReminderDueForOwner(
          { owner_timezone: 'Asia/Kathmandu', next_reminder_date: '2026-12-10', preferred_time: '09:00:00' },
          utcMoment,
        ),
      ).toBe(true);
      expect(
        isReminderDueForOwner(
          { owner_timezone: 'America/New_York', next_reminder_date: '2026-12-10', preferred_time: '09:00:00' },
          utcMoment,
        ),
      ).toBe(false);
    });
  });

  describe('Atomic SKIP LOCKED Dispatch & State Advancement', () => {
    it('should claim due reminder atomically, advance next_trigger_at, and write push audit log', async () => {
      const res = await processDueReminders({ overrideNow: '2026-12-10T03:30:00Z' });
      expect(res.skipped).toBe(false);
      expect(res.processed).toBeGreaterThanOrEqual(1);

      // Verify KTM reminder advanced to 2026-12-13 (03:15:00 UTC) and NY reminder stayed untouched
      const [rows] = await pool.execute(
        `SELECT id, status,
                DATE_FORMAT(next_reminder_date, '%Y-%m-%d') AS next_reminder_date,
                DATE_FORMAT(next_trigger_at, '%Y-%m-%d %H:%i:%s') AS next_trigger_at
         FROM reminders WHERE id IN (?, ?)`,
        [ktmReminderId, nyReminderId],
      );

      const ktmRow = rows.find((r) => r.id === ktmReminderId);
      const nyRow = rows.find((r) => r.id === nyReminderId);

      expect(ktmRow.status).toBe('active');
      expect(ktmRow.next_reminder_date).toBe('2026-12-13');
      expect(ktmRow.next_trigger_at).toBe('2026-12-13 03:15:00');

      expect(nyRow.status).toBe('scheduled');
      expect(nyRow.next_trigger_at).toBe('2026-12-10 14:00:00');

      // Audit log was created
      const [logs] = await pool.execute(
        `SELECT channel, status, attempt_count FROM notification_logs WHERE reminder_id = ?`,
        [ktmReminderId],
      );
      expect(logs.length).toBe(1);
      expect(logs[0].channel).toBe('push');
      expect(logs[0].status).toBe('sent');
    });
  });

  describe('Overdue Grace Alerts & Recurring Auto-Roll', () => {
    it('should transition one-time reminder through 2 grace alerts then auto-stop', () => {
      const base = {
        deadline_date: '2026-12-10',
        preferred_time: '09:00:00',
        recurrence: 'none',
        lead_days: 5,
        re_remind_interval: 'every_3_days',
        owner_timezone: 'Asia/Kathmandu',
      };

      const onDeadline = calculateNextStateAfterDispatch(
        { ...base, grace_reminders_sent: 0 },
        '2026-12-10',
      );
      expect(onDeadline.nextStatus).toBe('overdue');
      expect(onDeadline.nextReminderDate).toBe('2026-12-11');
      expect(onDeadline.graceRemindersSent).toBe(0);

      const grace1 = calculateNextStateAfterDispatch(
        { ...base, grace_reminders_sent: 0 },
        '2026-12-11',
      );
      expect(grace1.nextReminderDate).toBe('2026-12-12');
      expect(grace1.graceRemindersSent).toBe(1);

      const grace2 = calculateNextStateAfterDispatch(
        { ...base, grace_reminders_sent: 1 },
        '2026-12-12',
      );
      expect(grace2.nextReminderDate).toBeNull();
      expect(grace2.graceRemindersSent).toBe(2);
    });

    it('should auto-roll recurring reminder after 3-day grace window', () => {
      const recurring = {
        deadline_date: '2026-12-10',
        preferred_time: '09:00:00',
        recurrence: 'monthly',
        lead_days: 5,
        re_remind_interval: 'every_3_days',
        owner_timezone: 'Asia/Kathmandu',
      };

      const rolled = calculateNextStateAfterDispatch(
        { ...recurring, grace_reminders_sent: 2 },
        '2026-12-13',
      );
      expect(rolled.nextDeadlineDate).toBe('2027-01-10');
      expect(rolled.nextStatus).toBe('scheduled');
      expect(rolled.nextReminderDate).toBe('2027-01-05');
      expect(rolled.graceRemindersSent).toBe(0);
    });
  });

  describe('Retry Service Atomic Claim & Execution', () => {
    it('should query, claim, and execute pending failed retry attempt #2', async () => {
      const dueRetryAt = calculateNextRetry(1, -5); // 5 minutes ago
      testLogId = await logAttempt({
        reminderId: nyReminderId,
        recipientUserId: nyUserId,
        channel: 'email',
        status: 'failed',
        errorMessage: 'Simulated timeout',
        attemptCount: 1,
        nextRetryAt: dueRetryAt,
      });

      const pending = await queryPendingRetries();
      expect(pending.some((row) => row.log_id === testLogId)).toBe(true);

      const retryRes = await processPendingRetries();
      expect(retryRes.retried).toBeGreaterThanOrEqual(1);
      expect(retryRes.succeeded).toBeGreaterThanOrEqual(1);

      // Original log should have next_retry_at cleared, and attempt 2 log inserted as 'sent'
      const [logs] = await pool.execute(
        `SELECT id, status, attempt_count, next_retry_at
         FROM notification_logs
         WHERE reminder_id = ? AND channel = 'email'
         ORDER BY attempt_count ASC`,
        [nyReminderId],
      );
      expect(logs.length).toBe(2);
      expect(logs[0].next_retry_at).toBeNull();
      expect(logs[1].attempt_count).toBe(2);
      expect(logs[1].status).toBe('sent');
    });
  });
});
