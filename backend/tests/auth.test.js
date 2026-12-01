import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import pool, { closePool } from '../src/config/db.js';
import emailChannel from '../src/channels/emailChannel.js';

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
  let firstVerificationToken = null;
  let latestVerificationToken = null;

  const adminEmail = `admin_test_${timestamp}@example.com`;
  let adminToken = null;

  beforeAll(async () => {
    // Create an admin user directly for RBAC testing
    const [res] = await pool.execute(
      `INSERT INTO users (full_name, email, password_hash, role, status, email_verified_at)
       VALUES (?, ?, '$2b$10$w1L.rG2H7hV03NskT29K4OKy4k27n4aG081g1F0J0wIe3B3M9o5hW', 'superadmin', 'active', NOW())`,
      ['Test SuperAdmin', adminEmail]
    );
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

    it('should successfully register a new user, require email verification, and not return a JWT yet', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send(testUser);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.requiresVerification).toBe(true);
      expect(res.body.data.token).toBeUndefined();
      expect(res.body.data.verificationToken).toBeDefined();
      expect(res.body.data.user).toBeDefined();
      expect(res.body.data.user.email).toBe(testUser.email);
      expect(res.body.data.user.email_verified_at).toBeNull();
      expect(res.body.data.user.password_hash).toBeUndefined();

      firstVerificationToken = res.body.data.verificationToken;
      userId = res.body.data.user.id;
    });

    it('should reject re-registering an unverified email with 409 EMAIL_UNVERIFIED', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send(testUser);

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('EMAIL_UNVERIFIED');
    });
  });

  describe('Email Verification & Resend Flow', () => {
    it('should block login for unverified user with 403 EMAIL_NOT_VERIFIED when password matches', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: testUser.email,
          password: testUser.password,
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    });

    it('should still reject unverified login with wrong password using 401 INVALID_CREDENTIALS', async () => {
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

    it('should resend verification link and invalidate the previous token', async () => {
      const resendRes = await request(app)
        .post('/api/auth/resend-verification')
        .send({ email: testUser.email });

      expect(resendRes.status).toBe(200);
      expect(resendRes.body.success).toBe(true);
      expect(resendRes.body.data.verificationToken).toBeDefined();
      expect(resendRes.body.data.verificationToken).not.toBe(firstVerificationToken);
      latestVerificationToken = resendRes.body.data.verificationToken;

      const oldVerifyRes = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: firstVerificationToken });

      expect(oldVerifyRes.status).toBe(400);
      expect(oldVerifyRes.body.success).toBe(false);
      expect(oldVerifyRes.body.error.code).toBe('INVALID_VERIFICATION_TOKEN');
    });

    it('should reject an unknown verification token', async () => {
      const res = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: 'nonexistent-token-123' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_VERIFICATION_TOKEN');
    });

    it('should reject an expired verification token', async () => {
      await pool.execute(
        'UPDATE email_verifications SET expires_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE user_id = ? AND used_at IS NULL',
        [userId],
      );

      const expiredRes = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: latestVerificationToken });

      expect(expiredRes.status).toBe(400);
      expect(expiredRes.body.success).toBe(false);
      expect(expiredRes.body.error.code).toBe('VERIFICATION_TOKEN_EXPIRED');

      // Resend a fresh valid token for subsequent tests
      const resendRes = await request(app)
        .post('/api/auth/resend-verification')
        .send({ email: testUser.email });
      expect(resendRes.status).toBe(200);
      latestVerificationToken = resendRes.body.data.verificationToken;
    });

    it('should verify email with a valid token and return a JWT', async () => {
      const res = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: latestVerificationToken });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.verified).toBe(true);
      expect(res.body.data.token).toBeDefined();
      expect(res.body.data.user.email).toBe(testUser.email);
      expect(res.body.data.user.email_verified_at).toBeTruthy();

      userToken = res.body.data.token;
    });

    it('should not issue a new JWT when replaying an already-used verification link', async () => {
      const res = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: latestVerificationToken });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.alreadyVerified).toBe(true);
      expect(res.body.data.token).toBeUndefined();
    });

    it('should reject registration when verified email already exists with 409 EMAIL_EXISTS', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send(testUser);

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('EMAIL_EXISTS');
    });

    it('should return generic 200 without token on resend-verification for unknown or already-verified emails', async () => {
      const verifiedRes = await request(app)
        .post('/api/auth/resend-verification')
        .send({ email: testUser.email });
      expect(verifiedRes.status).toBe(200);
      expect(verifiedRes.body.data.verificationToken).toBeUndefined();

      const unknownRes = await request(app)
        .post('/api/auth/resend-verification')
        .send({ email: `unknown_${timestamp}@example.com` });
      expect(unknownRes.status).toBe(200);
      expect(unknownRes.body.data.verificationToken).toBeUndefined();
    });

    it('should roll back newly created user if initial verification email delivery fails', async () => {
      const tempEmail = `mail_fail_${timestamp}@example.com`;
      const spy = vi
        .spyOn(emailChannel, 'send')
        .mockResolvedValueOnce({ success: false, error: 'SMTP unavailable', channel: 'email' });

      try {
        const res = await request(app)
          .post('/api/auth/register')
          .send({
            fullName: 'Mail Fail User',
            email: tempEmail,
            password: 'Password123!',
          });

        expect(res.status).toBe(503);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('EMAIL_DELIVERY_FAILED');

        const [rows] = await pool.execute('SELECT id FROM users WHERE email = ?', [tempEmail]);
        expect(rows.length).toBe(0);
      } finally {
        spy.mockRestore();
      }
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
