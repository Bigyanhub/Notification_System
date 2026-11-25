import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pool, { closePool } from '../src/config/db.js';
import {
  isReminderDueForOwner,
  calculateNextStateAfterDispatch,
} from '../src/services/dispatchEngine.js';
import { queryPendingRetries } from '../src/services/retryService.js';
import { calculateNextRetry, logAttempt } from '../src/services/loggerService.js';

describe('Scheduler Timezone, Lifecycle Grace Periods & Retry Service Tests', () => {
  const ts = Date.now();
  let testUserId = null;
  let testReminderId = null;
  let testLogId = null;

  beforeAll(async () => {
    const [uRes] = await pool.execute(
      `INSERT INTO users (full_name, email, password_hash, role, status, timezone)
       VALUES (?, ?, 'hash', 'user', 'active', 'Asia/Kathmandu')`,
      [`Scheduler Test ${ts}`, `sched_${ts}@example.com`],
    );
    testUserId = uRes.insertId;

    const [rRes] = await pool.execute(
      `INSERT INTO reminders (user_id, title, deadline_date, preferred_time, status, next_reminder_date)
       VALUES (?, 'Retry Log Test Reminder', '2026-12-20', '09:00:00', 'active', '2026-12-15')`,
      [testUserId],
    );
    testReminderId = rRes.insertId;
  });

  afterAll(async () => {
    await pool.execute('DELETE FROM users WHERE id = ?', [testUserId]);
    await closePool();
  });

  describe('Timezone-Aware Due Evaluation (isReminderDueForOwner)', () => {
    it('should match Kathmandu local time while excluding US Eastern not yet reached', () => {
      // 2026-12-10T03:30:00Z is:
      // - 09:15:00 in Asia/Kathmandu (UTC+5:45) -> AFTER 09:00:00 -> DUE!
      // - 22:30:00 Dec 9 in America/New_York (UTC-5) -> BEFORE Dec 10 -> NOT DUE!
      const utcMoment = '2026-12-10T03:30:00Z';

      const ktmReminder = {
        owner_timezone: 'Asia/Kathmandu',
        next_reminder_date: '2026-12-10',
        preferred_time: '09:00:00',
      };
      const nyReminder = {
        owner_timezone: 'America/New_York',
        next_reminder_date: '2026-12-10',
        preferred_time: '09:00:00',
      };

      expect(isReminderDueForOwner(ktmReminder, utcMoment)).toBe(true);
      expect(isReminderDueForOwner(nyReminder, utcMoment)).toBe(false);
    });

    it('should still mark past-date missed reminders due regardless of preferred_time', () => {
      const utcMoment = '2026-12-11T00:01:00Z';
      const missedReminder = {
        owner_timezone: 'Asia/Kathmandu',
        next_reminder_date: '2026-12-10',
        preferred_time: '23:00:00',
      };
      expect(isReminderDueForOwner(missedReminder, utcMoment)).toBe(true);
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

      // Deadline day (Dec 10) -> overdue grace window starting Dec 11
      const onDeadline = calculateNextStateAfterDispatch(
        { ...base, grace_reminders_sent: 0 },
        '2026-12-10',
      );
      expect(onDeadline.nextStatus).toBe('overdue');
      expect(onDeadline.nextReminderDate).toBe('2026-12-11');
      expect(onDeadline.graceRemindersSent).toBe(0);

      // Grace #1 (Dec 11) -> schedules Dec 12, graceRemindersSent = 1
      const grace1 = calculateNextStateAfterDispatch(
        { ...base, grace_reminders_sent: 0 },
        '2026-12-11',
      );
      expect(grace1.nextStatus).toBe('overdue');
      expect(grace1.nextReminderDate).toBe('2026-12-12');
      expect(grace1.graceRemindersSent).toBe(1);

      // Grace #2 (Dec 12) -> auto-stops (nextReminderDate = null)
      const grace2 = calculateNextStateAfterDispatch(
        { ...base, grace_reminders_sent: 1 },
        '2026-12-12',
      );
      expect(grace2.nextStatus).toBe('overdue');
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

      // Dec 13 is 3 days past Dec 10 deadline -> rolls to 2027-01-10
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

  describe('Retry Service Parameterized Query & UTC Clock', () => {
    it('should schedule failed attempts in UTC and query due retries safely', async () => {
      const dueRetryAt = calculateNextRetry(1, -5); // 5 minutes in the past (already due)
      expect(dueRetryAt).toBeDefined();

      testLogId = await logAttempt({
        reminderId: testReminderId,
        recipientUserId: testUserId,
        channel: 'email',
        status: 'failed',
        errorMessage: 'Simulated timeout',
        attemptCount: 1,
        nextRetryAt: dueRetryAt,
      });

      const pending = await queryPendingRetries();
      expect(pending.some((row) => row.log_id === testLogId)).toBe(true);
    });
  });
});
