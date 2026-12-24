import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createAdmin } from '../src/auth.js';
import { migrate } from '../src/migrate.js';
import { createTestDatabase, startApp, testSecret } from './helpers.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: Awaited<ReturnType<typeof startApp>>;

beforeAll(async () => {
  database = await createTestDatabase();
  await migrate(database.pool);
  await createAdmin(database.pool, 'boss@test.dev', 'admin-password');
  app = await startApp(database.pool);
});
afterAll(async () => {
  app.stop();
  await database.remove();
});

const signup = (changes: object = {}) =>
  app.call('/api/auth/signup', {
    body: { email: 'asha@test.dev', password: 'cricket123', name: 'Asha', ...changes },
  });
const login = (email: string, password: string) =>
  app.call('/api/auth/login', { body: { email, password } });

describe('sign up and log in', () => {
  test('a new fan can sign up, log in and see their own account', async () => {
    const created = await signup({ email: 'ravi@test.dev', name: 'Ravi' });
    const user = { id: expect.any(Number), email: 'ravi@test.dev', name: 'Ravi', role: 'fan' };
    expect(created).toEqual({ status: 201, body: { token: expect.any(String), user } });

    const loggedIn = await login('ravi@test.dev', 'cricket123');
    expect(loggedIn).toEqual({ status: 200, body: { token: expect.any(String), user } });

    const me = await app.call('/api/auth/me', { token: loggedIn.body.token });
    expect(me).toEqual({ status: 200, body: { user } });
  });

  test('capital letters and spaces in the email do not matter', async () => {
    await signup({ email: '  Meera@Test.dev ' });
    expect((await login('MEERA@test.dev', 'cricket123')).status).toBe(200);
    expect((await signup({ email: 'meera@test.dev' })).status).toBe(409);
  });

  test('two sign-ups with one email at the same moment make one account', async () => {
    const results = await Promise.all([1, 2, 3, 4].map(() => signup({ email: 'race@test.dev' })));
    expect(results.map((result) => result.status).sort()).toEqual([201, 409, 409, 409]);
  });

  test.each([
    ['no email', { email: undefined }, 'Email is required'],
    ['a wrong email', { email: 'not-an-email' }, 'Enter a valid email'],
    ['a short password', { password: 'short' }, 'Password must be at least 8 characters'],
    ['an empty name', { name: '   ' }, 'Name is required'],
  ])('sign-up refuses %s', async (_case, changes, error) => {
    expect(await signup(changes)).toEqual({ status: 400, body: { error } });
  });

  test('a wrong password and an unknown email get the same answer', async () => {
    await signup({ email: 'same@test.dev' });
    const refused = { status: 401, body: { error: 'Wrong email or password' } };
    expect(await login('same@test.dev', 'wrong-password')).toEqual(refused);
    expect(await login('nobody@test.dev', 'wrong-password')).toEqual(refused);
  });

  test('the database never holds the real password', async () => {
    await signup({ email: 'hash1@test.dev', password: 'same-password' });
    await signup({ email: 'hash2@test.dev', password: 'same-password' });
    const { rows } = await database.pool.query(
      `select password_hash from users where email like 'hash%'`,
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].password_hash).not.toContain('same-password');
    expect(rows[0].password_hash).not.toBe(rows[1].password_hash);
  });

  test('10 wrong passwords block that email, but not other people', async () => {
    await signup({ email: 'target@test.dev' });
    await signup({ email: 'other@test.dev' });
    const tries = await Promise.all(
      Array.from({ length: 12 }, () => login('target@test.dev', 'guess-guess')),
    );
    expect(tries.filter((result) => result.status === 401)).toHaveLength(10);
    expect(tries.filter((result) => result.status === 429)).toHaveLength(2);
    expect((await login('target@test.dev', 'cricket123')).status).toBe(429);
    expect((await login('other@test.dev', 'cricket123')).status).toBe(200);
  });
});

describe('roles', () => {
  const simulate = (token?: string) =>
    app.call('/api/matches/demo/simulate', { method: 'POST', token });

  test('a visitor gets 401, a fan gets 403, and the admin gets through', async () => {
    const fan = await signup({ email: 'fan@test.dev' });
    const admin = await login('boss@test.dev', 'admin-password');
    expect(admin.body.user.role).toBe('admin');
    expect((await simulate()).status).toBe(401);
    expect((await simulate(fan.body.token)).status).toBe(403);
    expect([401, 403]).not.toContain((await simulate(admin.body.token)).status);
  });

  test('asking for the admin role at sign-up is ignored', async () => {
    const sneaky = await signup({ email: 'sneaky@test.dev', role: 'admin' });
    expect(sneaky.body.user.role).toBe('fan');
    expect((await simulate(sneaky.body.token)).status).toBe(403);
  });

  test('a role change works at once, with the same token', async () => {
    const { body } = await signup({ email: 'promoted@test.dev' });
    expect((await simulate(body.token)).status).toBe(403);
    await database.pool.query(`update users set role = 'admin' where id = $1`, [body.user.id]);
    expect((await simulate(body.token)).status).not.toBe(403);
  });

  test('fake, changed, expired and unsigned tokens are refused', async () => {
    const admin = await login('boss@test.dev', 'admin-password');
    const subject = String(admin.body.user.id);
    const [header, , signature] = admin.body.token.split('.');
    const otherPayload = Buffer.from(JSON.stringify({ sub: '1' })).toString('base64url');
    const bad = {
      nonsense: 'hello',
      wrongSecret: jwt.sign({}, 'some-other-secret-0123456789-abcdef', { subject }),
      changed: `${header}.${otherPayload}.${signature}`,
      expired: jwt.sign({}, testSecret, { subject, expiresIn: -10 }),
      unsigned: jwt.sign({}, '', { subject, algorithm: 'none' }),
      deletedUser: jwt.sign({}, testSecret, { subject: '999999' }),
    };
    for (const [name, token] of Object.entries(bad)) {
      expect((await simulate(token)).status, name).toBe(401);
    }
  });
});
