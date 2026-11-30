import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import pool, { closePool } from '../src/config/db.js';

describe('Authentication & RBAC Integration Tests', () => {
  const timestamp = Date.now();
  const testUser = {
    fullName: `Test Auth User ${timestamp}`,
    email: `auth_test_${timestamp}@example.com`,
    password: 'Password123!',
  };
  const updatedPassword = 'NewPassword456!';
  let userToken = null;
  let userId = null;

  const adminEmail = `admin_test_${timestamp}@example.com`;
  let adminToken = null;

  beforeAll(async () => {
    // Create an admin user directly for RBAC testing
    const [res] = await pool.execute(
      `INSERT INTO users (full_name, email, password_hash, role, status)
       VALUES (?, ?, '$2b$10$w1L.rG2H7hV03NskT29K4OKy4k27n4aG081g1F0J0wIe3B3M9o5hW', 'superadmin', 'active')`,
      ['Test SuperAdmin', adminEmail]
    );
    // Log in admin to get token
    // The hash above is for 'AdminPass123!' or we can generate JWT directly or login after hashing
  });

  afterAll(async () => {
    // Clean up created users
    await pool.execute('DELETE FROM users WHERE email IN (?, ?)', [
      testUser.email,
      adminEmail,
    ]);
    await closePool();
  });

  describe('POST /api/auth/register', () => {
    it('should reject registration when required fields are missing', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ email: 'incomplete@example.com' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBeDefined();
    });

    it('should reject registration when password is shorter than 8 characters', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          fullName: 'Short Pass',
          email: 'short@example.com',
          password: 'short',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should successfully register a new user and return a JWT token', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send(testUser);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
      expect(res.body.data.user).toBeDefined();
      expect(res.body.data.user.email).toBe(testUser.email);
      expect(res.body.data.user.password_hash).toBeUndefined();

      userToken = res.body.data.token;
      userId = res.body.data.user.id;
    });

    it('should reject registration when email already exists', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send(testUser);

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('EMAIL_EXISTS');
    });
  });

  describe('POST /api/auth/login', () => {
    it('should reject login with incorrect password', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: testUser.email,
          password: 'WrongPassword!',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('should successfully login with correct credentials', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: testUser.email,
          password: testUser.password,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
      expect(res.body.data.user.email).toBe(testUser.email);
    });
  });

  describe('GET /api/auth/me', () => {
    it('should reject unauthenticated request without token', async () => {
      const res = await request(app).get('/api/auth/me');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return user profile when valid Bearer token is provided', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.id).toBe(userId);
      expect(res.body.data.user.email).toBe(testUser.email);
      expect(res.body.data.user.password_hash).toBeUndefined();
    });
  });

  describe('PUT /api/auth/me', () => {
    it('should update user profile name, phone, and valid IANA timezone and recompute reminder triggers', async () => {
      // Create an active reminder before changing timezone
      const remRes = await request(app)
        .post('/api/reminders')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'TZ Recompute Check',
          deadlineDate: '2026-12-20',
          preferredTime: '09:00:00',
          leadDays: 5,
        });
      const triggerBefore = remRes.body.data.reminder.next_trigger_at;
      const reminderId = remRes.body.data.reminder.id;

      const res = await request(app)
        .put('/api/auth/me')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          fullName: 'Updated Auth User',
          phone: '+9779811111111',
          timezone: 'America/New_York',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.full_name).toBe('Updated Auth User');
      expect(res.body.data.user.phone).toBe('+9779811111111');
      expect(res.body.data.user.timezone).toBe('America/New_York');

      // Verify next_trigger_at shifted from +05:45 (03:15 UTC) to -05:00 (14:00 UTC)
      const getRem = await request(app)
        .get(`/api/reminders/${reminderId}`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(getRem.body.data.reminder.next_trigger_at).not.toBe(triggerBefore);
      expect(getRem.body.data.reminder.next_trigger_at.endsWith('14:00:00')).toBe(true);
    });

    it('should reject invalid IANA timezone', async () => {
      const res = await request(app)
        .put('/api/auth/me')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          timezone: 'Invalid/Zone_Name',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('Password Reset Flow', () => {
    let resetToken = null;

    it('should request a password reset token', async () => {
      const res = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: testUser.email });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
      resetToken = res.body.data.token;
    });

    it('should reset password with the valid token', async () => {
      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({
          token: resetToken,
          newPassword: updatedPassword,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('should reject reusing the same reset token', async () => {
      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({
          token: resetToken,
          newPassword: 'AnotherPassword123!',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_TOKEN');
    });

    it('should allow login with the new password', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: testUser.email,
          password: updatedPassword,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
    });
  });

  describe('Role-Based Access Control (RBAC)', () => {
    it('should deny regular client user from accessing /api/admin/metrics with 403', async () => {
      const res = await request(app)
        .get('/api/admin/metrics')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('should deny access to admin endpoints when unauthenticated with 401', async () => {
      const res = await request(app).get('/api/admin/metrics');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });
});
