import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/server.js';
import pool, { closePool } from '../src/config/db.js';

describe('Clients & Categories Multi-Tenant Integration Tests', () => {
  const ts = Date.now();
  const sharedClientEmail = `shared_client_${ts}@example.com`;

  const ownerA = {
    fullName: `Owner A ${ts}`,
    email: `ownera_${ts}@example.com`,
    password: 'Password123!',
  };
  const ownerB = {
    fullName: `Owner B ${ts}`,
    email: `ownerb_${ts}@example.com`,
    password: 'Password123!',
  };

  let tokenA = null;
  let ownerAId = null;
  let tokenB = null;
  let ownerBId = null;
  let clientAId = null;
  let clientBId = null;
  let customCatId = null;

  beforeAll(async () => {
    const resA = await request(app).post('/api/auth/register').send(ownerA);
    const verA = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: resA.body.data.verificationToken });
    tokenA = verA.body.data.token;
    ownerAId = verA.body.data.user.id;

    const resB = await request(app).post('/api/auth/register').send(ownerB);
    const verB = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: resB.body.data.verificationToken });
    tokenB = verB.body.data.token;
    ownerBId = verB.body.data.user.id;
  });

  afterAll(async () => {
    await pool.execute('DELETE FROM users WHERE email = ? AND account_id IS NULL', [
      sharedClientEmail,
    ]);
    await pool.execute('DELETE FROM users WHERE id IN (?, ?)', [ownerAId, ownerBId]);
    await closePool();
  });

  describe('Client Contacts CRUD & Cross-Tenant Email Scope', () => {
    it('should allow Owner A to create a client contact', async () => {
      const res = await request(app)
        .post('/api/clients')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          fullName: 'Shared Contact',
          email: sharedClientEmail,
          phone: '+9779800000001',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.client.email).toBe(sharedClientEmail);
      clientAId = res.body.data.client.id;
    });

    it('should prevent Owner A from creating duplicate client email under same account (409)', async () => {
      const res = await request(app)
        .post('/api/clients')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          fullName: 'Duplicate Same Owner',
          email: sharedClientEmail,
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_EXISTS');
    });

    it('should allow Owner B to add the same client email without cross-tenant collision', async () => {
      const res = await request(app)
        .post('/api/clients')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({
          fullName: 'Owner B Shared Contact',
          email: sharedClientEmail,
        });

      expect(res.status).toBe(201);
      expect(res.body.data.client.email).toBe(sharedClientEmail);
      clientBId = res.body.data.client.id;
    });

    it('should allow that email to also register independently as a primary account', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          fullName: 'Independent Primary User',
          email: sharedClientEmail,
          password: 'Password123!',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.user.email).toBe(sharedClientEmail);
    });

    it("should deny Owner B access to Owner A's client with 404", async () => {
      const getRes = await request(app)
        .get(`/api/clients/${clientAId}`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(getRes.status).toBe(404);

      const delRes = await request(app)
        .delete(`/api/clients/${clientAId}`)
        .set('Authorization', `Bearer ${tokenB}`);
      expect(delRes.status).toBe(404);
    });

    it('should allow Owner A to update and delete their own client', async () => {
      const putRes = await request(app)
        .put(`/api/clients/${clientAId}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ fullName: 'Updated Contact Name' });

      expect(putRes.status).toBe(200);
      expect(putRes.body.data.client.full_name).toBe('Updated Contact Name');

      const delRes = await request(app)
        .delete(`/api/clients/${clientAId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(delRes.status).toBe(200);
    });
  });

  describe('Categories Presets & Isolation', () => {
    it('should return seeded system preset categories', async () => {
      const res = await request(app)
        .get('/api/categories')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(res.status).toBe(200);
      const presets = res.body.data.categories.filter((c) => c.is_system);
      expect(presets.length).toBeGreaterThanOrEqual(3);
    });

    it('should allow Owner A to create a custom category invisible to Owner B', async () => {
      const createRes = await request(app)
        .post('/api/categories')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: `Private Cat ${ts}` });

      expect(createRes.status).toBe(201);
      customCatId = createRes.body.data.category.id;

      const listBRes = await request(app)
        .get('/api/categories')
        .set('Authorization', `Bearer ${tokenB}`);

      expect(listBRes.body.data.categories.some((c) => c.id === customCatId)).toBe(false);
    });

    it('should block deleting system preset category with 403', async () => {
      const listRes = await request(app)
        .get('/api/categories')
        .set('Authorization', `Bearer ${tokenA}`);
      const sysCat = listRes.body.data.categories.find((c) => c.is_system);

      const delRes = await request(app)
        .delete(`/api/categories/${sysCat.id}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(delRes.status).toBe(403);
    });

    it('should allow Owner A to delete their custom category', async () => {
      const delRes = await request(app)
        .delete(`/api/categories/${customCatId}`)
        .set('Authorization', `Bearer ${tokenA}`);

      expect(delRes.status).toBe(200);
    });
  });
});
