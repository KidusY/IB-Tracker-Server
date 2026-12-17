const assert = require('assert');
const request = require('supertest');
const fixture = require('./setup');
const app = require('../../src/app');

const login = body => request(app).post('/api/login').send(body);
const bearer = (token, method = 'get', path = '/api/users') =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`);

describe('POST /api/login', function () {
  this.timeout(90000);

  let db, admin, member;

  before(async () => {
    const ctx = await fixture.start();
    db = ctx.db;
    admin = ctx.admin;
    member = ctx.member;
    app.set('db', db);
  });

  after(async () => {
    await fixture.stop();
  });

  // ── successful login ────────────────────────────────────────────────

  describe('successful login', () => {
    it('returns 201 with authToken, payload, sub, userImage, isAdmin for admin', async () => {
      const res = await login({ user_name: admin.user_name, password: admin.password })
        .expect(201);

      assert.ok(res.body.authToken, 'authToken must be present');
      assert.strictEqual(res.body.sub, admin.user_name);
      assert.strictEqual(res.body.isAdmin, true);
      assert.ok(res.body.payload, 'payload must be present');
      assert.strictEqual(res.body.payload.user_id, admin.id);
    });

    it('returns 201 with isAdmin false for member', async () => {
      const res = await login({ user_name: member.user_name, password: member.password })
        .expect(201);

      assert.strictEqual(res.body.sub, member.user_name);
      assert.strictEqual(res.body.isAdmin, false);
      assert.strictEqual(res.body.payload.user_id, member.id);
    });

    it('returns a JWT whose decoded subject matches the user_name', async () => {
      const jwt = require('jsonwebtoken');
      const res = await login({ user_name: admin.user_name, password: admin.password })
        .expect(201);

      const decoded = jwt.decode(res.body.authToken);
      assert.ok(decoded, 'JWT must be decodable');
      assert.strictEqual(decoded.sub, admin.user_name);
      assert.strictEqual(decoded.user_id, admin.id);
    });

    it('does not expose the password hash in the response body', async () => {
      const res = await login({ user_name: admin.user_name, password: admin.password })
        .expect(201);

      const bodyStr = JSON.stringify(res.body);
      assert.ok(!bodyStr.includes('$2'), 'response must not contain a bcrypt hash');
      assert.strictEqual(res.body.password, undefined);
    });
  });

  // ── input validation ────────────────────────────────────────────────

  describe('input validation', () => {
    it('returns 400 when user_name is missing', async () => {
      const res = await login({ password: admin.password }).expect(400);
      assert.ok(res.body.error.includes('user_name'));
    });

    it('returns 400 when password is missing', async () => {
      const res = await login({ user_name: admin.user_name }).expect(400);
      assert.ok(res.body.error.includes('password'));
    });

    it('returns 400 when both fields are missing', async () => {
      const res = await login({}).expect(400);
      assert.ok(res.body.error);
    });

    it('returns 400 when user_name is null', async () => {
      const res = await login({ user_name: null, password: admin.password }).expect(400);
      assert.ok(res.body.error.includes('user_name'));
    });

    it('returns 400 when password is null', async () => {
      const res = await login({ user_name: admin.user_name, password: null }).expect(400);
      assert.ok(res.body.error.includes('password'));
    });
  });

  // ── incorrect credentials ───────────────────────────────────────────

  describe('incorrect credentials', () => {
    it('returns 400 for nonexistent user_name', async () => {
      const res = await login({ user_name: 'nonexistent-user-xyz', password: 'anything' })
        .expect(400);
      assert.ok(res.body.error);
    });

    it('returns 400 for wrong password', async () => {
      const res = await login({ user_name: admin.user_name, password: 'wrong-password' })
        .expect(400);
      assert.ok(res.body.error);
    });

    it('returns 400 for empty string user_name', async () => {
      const res = await login({ user_name: '', password: admin.password }).expect(400);
      assert.ok(res.body.error);
    });

    it('returns 400 for empty string password', async () => {
      const res = await login({ user_name: admin.user_name, password: '' }).expect(400);
      assert.ok(res.body.error);
    });
  });

  // ── auth token usability ────────────────────────────────────────────

  describe('returned token is usable on a protected route', () => {
    it('authToken from login authenticates GET /api/users with 200', async () => {
      const loginRes = await login({ user_name: admin.user_name, password: admin.password })
        .expect(201);

      const res = await bearer(loginRes.body.authToken).expect(200);
      assert.ok(Array.isArray(res.body), 'response must be an array of users');
    });

    it('a tampered token is rejected with 401', async () => {
      const loginRes = await login({ user_name: admin.user_name, password: admin.password })
        .expect(201);

      const tampered = loginRes.body.authToken + 'tampered';
      const res = await bearer(tampered).expect(401);
      assert.ok(res.body.error);
    });

    it('a request without an Authorization header is rejected with 401', async () => {
      const res = await request(app).get('/api/users').expect(401);
      assert.ok(res.body.error);
    });
  });

  // ── XSS in user_name field ──────────────────────────────────────────

  describe('XSS handling', () => {
    it('does not reflect unescaped script tags in the error response', async () => {
      const res = await login({ user_name: '<script>alert(1)</script>', password: 'test' })
        .expect(400);
      assert.ok(res.body.error);
      assert.ok(!res.body.error.includes('<script>'), 'error must not contain raw script tags');
    });
  });

  // ── database integrity ──────────────────────────────────────────────

  describe('database integrity after login', () => {
    it('successful login does not create new rows in ib_tracker_users', async () => {
      const before = await db('ib_tracker_users').count('* as cnt').first();
      await login({ user_name: admin.user_name, password: admin.password }).expect(201);
      const after = await db('ib_tracker_users').count('* as cnt').first();
      assert.strictEqual(Number(after.cnt), Number(before.cnt));
    });

    it('failed login does not create new rows in ib_tracker_users', async () => {
      const before = await db('ib_tracker_users').count('* as cnt').first();
      await login({ user_name: 'nonexistent', password: 'wrong' }).expect(400);
      const after = await db('ib_tracker_users').count('* as cnt').first();
      assert.strictEqual(Number(after.cnt), Number(before.cnt));
    });
  });
});