import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { DateTime } from 'luxon';
import app from '../src/server.js';
import pool, { closePool } from '../src/config/db.js';

describe('Reminders CRUD, Calculation Engine & Multi-Tenant Isolation Tests', () => {
  const timestamp = Date.now();
  const userA = {
    fullName: `User A ${timestamp}`,
    email: `usera_${timestamp}@example.com`,
    password: 'Password123!',
  };
  const userB = {
    fullName: `User B ${timestamp}`,
    email: `userb_${timestamp}@example.com`,
    password: 'Password123!',
  };

  let tokenA = null;
  let userAId = null;
  let tokenB = null;
  let userBId = null;

  let reminderAId = null;

  beforeAll(async () => {
    // Register & verify User A
    const resA = await request(app).post('/api/auth/register').send(userA);
    const verA = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: resA.body.data.verificationToken });
    tokenA = verA.body.data.token;
    userAId = verA.body.data.user.id;

    // Register & verify User B
    const resB = await request(app).post('/api/auth/register').send(userB);
    const verB = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: resB.body.data.verificationToken });
    tokenB = verB.body.data.token;
    userBId = verB.body.data.user.id;
  });

  afterAll(async () => {
    // Cascade delete users and their reminders
    await pool.execute('DELETE FROM users WHERE id IN (?, ?)', [userAId, userBId]);
    await closePool();
  });

  describe('POST /api/reminders (Creation & Calculation)', () => {
    it('should create a reminder and compute correct lead-day trigger date', async () => {
      // Due in 30 days, lead 7 days => next reminder is in 23 days
      const deadline = DateTime.now().setZone('Asia/Kathmandu').plus({ days: 30 }).toFormat('yyyy-MM-dd');
      const expectedFirstReminder = DateTime.now().setZone('Asia/Kathmandu').plus({ days: 23 }).toFormat('yyyy-MM-dd');

      const res = await request(app)
        .post('/api/reminders')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          title: 'Vehicle Tax Renewal',
          description: 'Renew motorbike tax',
          deadlineDate: deadline,
          preferredTime: '10:00:00',
          leadDays: 7,
          reRemindInterval: 'every_3_days',
          recurrence: 'yearly',
          channels: { push: true, email: false, sms: false },
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.reminder).toBeDefined();

      const reminder = res.body.data.reminder;
      expect(reminder.title).toBe('Vehicle Tax Renewal');
      expect(reminder.lead_days).toBe(7);
      expect(reminder.status).toBe('scheduled');
      expect(reminder.next_reminder_date).toBe(expectedFirstReminder);
      expect(reminder.next_trigger_at).toBeDefined();

      reminderAId = reminder.id;
    });

    it('should set status to active when deadline is within lead window', async () => {
      // Due tomorrow with lead 5 days => already inside lead window
      const deadline = DateTime.now().setZone('Asia/Kathmandu').plus({ days: 1 }).toFormat('yyyy-MM-dd');

      const res = await request(app)
        .post('/api/reminders')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          title: 'Urgent Task',
          deadlineDate: deadline,
          leadDays: 5,
          preferredTime: '09:00:00',
          recurrence: 'none',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.reminder.status).toBe('active');
    });
  });

  describe('GET /api/reminders (Listing & Scoping)', () => {
    it("should return User A's reminders", async () => {
      const res = await request(app)
        .get('/api/reminders')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.reminders)).toBe(true);
      expect(res.body.data.reminders.length).toBeGreaterThanOrEqual(1);

      const found = res.body.data.reminders.find((r) => r.id === reminderAId);
      expect(found).toBeDefined();
    });

    it('should filter reminders by status', async () => {
      const res = await request(app)
        .get('/api/reminders?status=scheduled')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.data.reminders.every((r) => r.status === 'scheduled')).toBe(true);
    });
  });

  describe('PATCH /api/reminders/:id/status (Transitions)', () => {
    it('should snooze reminder and advance next_reminder_date without changing deadline', async () => {
      const res = await request(app)
        .patch(`/api/reminders/${reminderAId}/status`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ action: 'snooze', days: 3 });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const expectedSnoozeDate = DateTime.now().setZone('Asia/Kathmandu').plus({ days: 3 }).toFormat('yyyy-MM-dd');
      expect(res.body.data.reminder.next_reminder_date).toBe(expectedSnoozeDate);
    });

    it('should keep disabled reminder disabled when updated via PUT', async () => {
      await request(app)
        .patch(`/api/reminders/${reminderAId}/status`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ action: 'disable' });

      const editRes = await request(app)
        .put(`/api/reminders/${reminderAId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ title: 'Edited While Disabled' });

      expect(editRes.status).toBe(200);
      expect(editRes.body.data.reminder.title).toBe('Edited While Disabled');
      expect(editRes.body.data.reminder.status).toBe('disabled');
      expect(editRes.body.data.reminder.next_reminder_date).toBeNull();

      // Re-enable for subsequent tests
      const enableRes = await request(app)
        .patch(`/api/reminders/${reminderAId}/status`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ action: 'enable' });
      expect(enableRes.status).toBe(200);
      expect(['scheduled', 'active']).toContain(enableRes.body.data.reminder.status);
    });

    it('should advance recurrence cycle when yearly reminder is marked complete', async () => {
      // Get current deadline
      const getRes = await request(app)
        .get(`/api/reminders/${reminderAId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      const oldDeadline = getRes.body.data.reminder.deadline_date;

      const res = await request(app)
        .patch(`/api/reminders/${reminderAId}/status`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ action: 'complete' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const updated = res.body.data.reminder;
      const expectedNewDeadline = DateTime.fromISO(oldDeadline).plus({ years: 1 }).toFormat('yyyy-MM-dd');
      expect(updated.deadline_date).toBe(expectedNewDeadline);
    });

    it('should delete one-time reminder on complete when autoDeleteOnComplete is true', async () => {
      // Create a one-time reminder with autoDeleteOnComplete = true
      const createRes = await request(app)
        .post('/api/reminders')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          title: 'Disposable Reminder',
          deadlineDate: DateTime.now().setZone('Asia/Kathmandu').plus({ days: 10 }).toFormat('yyyy-MM-dd'),
          leadDays: 2,
          recurrence: 'none',
          autoDeleteOnComplete: true,
        });

      const tempId = createRes.body.data.reminder.id;

      // Complete it
      const completeRes = await request(app)
        .patch(`/api/reminders/${tempId}/status`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ action: 'complete' });

      expect(completeRes.status).toBe(200);
      expect(completeRes.body.data.deleted).toBe(true);

      // Verify it is gone
      const verifyRes = await request(app)
        .get(`/api/reminders/${tempId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(verifyRes.status).toBe(404);
    });
  });

  describe('Multi-Tenant Data Ownership Isolation', () => {
    it("should prevent User B from reading User A's reminder with 404", async () => {
      const res = await request(app)
        .get(`/api/reminders/${reminderAId}`)
        .set('Authorization', `Bearer ${tokenB}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it("should prevent User B from modifying User A's reminder status with 404", async () => {
      const res = await request(app)
        .patch(`/api/reminders/${reminderAId}/status`)
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ action: 'snooze', days: 2 });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it("should prevent User B from updating User A's reminder with 404", async () => {
      const res = await request(app)
        .put(`/api/reminders/${reminderAId}`)
        .set('Authorization', `Bearer ${tokenB}`)
        .send({
          title: 'Hacked Title',
          deadlineDate: '2026-12-31',
          leadDays: 3,
          reRemindInterval: 'daily',
          recurrence: 'none',
        });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });

    it("should prevent User B from deleting User A's reminder with 404", async () => {
      const res = await request(app)
        .delete(`/api/reminders/${reminderAId}`)
        .set('Authorization', `Bearer ${tokenB}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });

    it("should allow User A to delete their own reminder", async () => {
      const res = await request(app)
        .delete(`/api/reminders/${reminderAId}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const checkRes = await request(app)
        .get(`/api/reminders/${reminderAId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(checkRes.status).toBe(404);
    });
  });
});
