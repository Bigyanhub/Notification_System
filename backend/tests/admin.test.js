import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import bcrypt from 'bcrypt';
import request from 'supertest';
import app from '../src/server.js';
import pool, { closePool } from '../src/config/db.js';

describe('Admin Backoffice & Channel Diagnostics Tests', () => {
  const ts = Date.now();
  const adminEmail = `superadmin_${ts}@example.com`;
  const userEmail = `regular_${ts}@example.com`;

  let adminToken = null;
  let adminId = null;
  let userToken = null;
  let userId = null;

  beforeAll(async () => {
    const hash = await bcrypt.hash('AdminPass123!', 10);
    const [adminRes] = await pool.execute(
      `INSERT INTO users (full_name, email, password_hash, role, status, email_verified_at)
       VALUES (?, ?, ?, 'superadmin', 'active', NOW())`,
      [`Admin ${ts}`, adminEmail, hash],
    );
    adminId = adminRes.insertId;

    const loginAdmin = await request(app).post('/api/auth/login').send({
      email: adminEmail,
      password: 'AdminPass123!',
    });
    adminToken = loginAdmin.body.data.token;

    const regUser = await request(app).post('/api/auth/register').send({
      fullName: `Regular ${ts}`,
      email: userEmail,
      password: 'UserPass123!',
    });
    const verifyUser = await request(app).post('/api/auth/verify-email').send({
      token: regUser.body.data.verificationToken,
    });
    userToken = verifyUser.body.data.token;
    userId = verifyUser.body.data.user.id;
  });

  afterAll(async () => {
    await pool.execute('DELETE FROM users WHERE id IN (?, ?)', [adminId, userId]);
    await closePool();
  });

  it('should block regular user from admin routes with 403', async () => {
    const endpoints = [
      '/api/admin/accounts',
      '/api/admin/metrics',
      '/api/admin/logs',
      '/api/admin/channels/status',
    ];
    for (const url of endpoints) {
      const res = await request(app)
        .get(url)
        .set('Authorization', `Bearer ${userToken}`);
      expect(res.status).toBe(403);
    }
  });

  it('should list accounts and search by email', async () => {
    const res = await request(app)
      .get(`/api/admin/accounts?search=${encodeURIComponent(userEmail)}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.accounts.length).toBe(1);
    expect(res.body.data.accounts[0].id).toBe(userId);
    expect(res.body.data.accounts[0].password_hash).toBeUndefined();
  });

  it('should toggle email and sms channels for target account', async () => {
    const res = await request(app)
      .patch(`/api/admin/accounts/${userId}/channels`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        isEmailChannelEnabled: true,
        isSmsChannelEnabled: true,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.account.is_email_channel_enabled).toBe(true);
    expect(res.body.data.account.is_sms_channel_enabled).toBe(true);
  });

  it('should return platform metrics and channel diagnostic status', async () => {
    const metricsRes = await request(app)
      .get('/api/admin/metrics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.body.data.metrics.accounts.total).toBeGreaterThanOrEqual(2);

    const statusRes = await request(app)
      .get('/api/admin/channels/status')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.channels.push).toBeDefined();
    expect(statusRes.body.data.channels.email).toBeDefined();
    expect(statusRes.body.data.channels.sms).toBeDefined();
  });

  it('should dispatch test notification through channel diagnostic endpoint', async () => {
    const res = await request(app)
      .post('/api/admin/channels/test')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        channel: 'email',
        recipient: adminEmail,
        message: 'Diagnostic check',
      });

    expect(res.status).toBe(200);
    expect(res.body.data.delivered).toBe(true);
    expect(res.body.data.channel).toBe('email');
  });
});
