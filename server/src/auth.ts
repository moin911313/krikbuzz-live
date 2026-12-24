import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { Db } from './db.js';
import { checkPassword, hashPassword } from './passwords.js';
import { createRateLimiter } from './rateLimit.js';

export type User = { id: number; email: string; name: string; role: 'fan' | 'admin' };

const email = z
  .string({ error: 'Email is required' })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: 'Enter a valid email' }).max(254, { error: 'Email is too long' }));

const signupInput = z.object({
  email,
  password: z
    .string({ error: 'Password is required' })
    .min(8, { error: 'Password must be at least 8 characters' })
    .max(128, { error: 'Password is too long' }),
  name: z
    .string({ error: 'Name is required' })
    .trim()
    .min(1, { error: 'Name is required' })
    .max(50, { error: 'Name must be 50 characters or less' }),
});

const loginInput = z.object({
  email,
  password: z.string({ error: 'Password is required' }).max(128, { error: 'Password is too long' }),
});

// A token is a signed note that says "this is user 7". Nobody can change it
// without the secret. The role is NOT inside: we read it from the database, so
// a role change works at once.
function createToken(userId: number, secret: string): string {
  return jwt.sign({}, secret, { subject: String(userId), expiresIn: '7d', algorithm: 'HS256' });
}

function readToken(token: string, secret: string): number | null {
  try {
    const { sub } = jwt.verify(token, secret, { algorithms: ['HS256'] });
    return Number(sub) || null;
  } catch {
    return null; // changed, expired or not a token
  }
}

export function createAuth(db: Db, jwtSecret: string) {
  // 10 wrong passwords in 15 minutes for one email from one address.
  const loginLimit = createRateLimiter(10, 15 * 60 * 1000);
  // Checked when the email does not exist, so both cases take the same time and
  // nobody can find out which emails have an account.
  const dummyHash = hashPassword('no-such-user');

  // Use before any route that needs a logged-in user.
  const requireUser: RequestHandler = async (req, res, next) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    const userId = token ? readToken(token, jwtSecret) : null;
    if (userId) {
      const { rows } = await db.query<User>(
        'select id::int as id, email, name, role from users where id = $1',
        [userId],
      );
      if (rows[0]) {
        res.locals.user = rows[0];
        return next();
      }
    }
    res.status(401).json({ error: 'Please log in' });
  };

  // 401 means "we do not know you". 403 means "we know you, but you may not".
  const requireAdmin: RequestHandler[] = [
    requireUser,
    (_req: Request, res: Response, next: NextFunction) => {
      if ((res.locals.user as User).role === 'admin') return next();
      res.status(403).json({ error: 'Only an admin can do this' });
    },
  ];

  const routes = Router();

  routes.post('/signup', async (req, res) => {
    const input = signupInput.safeParse(req.body ?? {});
    if (!input.success) {
      return void res.status(400).json({ error: input.error.issues[0]?.message });
    }
    const { email, password, name } = input.data;
    // The role is not taken from the request. The database makes everyone a fan.
    const { rows } = await db.query<User>(
      `insert into users (email, password_hash, name) values ($1, $2, $3)
       on conflict (email) do nothing
       returning id::int as id, email, name, role`,
      [email, await hashPassword(password), name],
    );
    const user = rows[0];
    if (!user) return void res.status(409).json({ error: 'This email already has an account' });
    res.status(201).json({ token: createToken(user.id, jwtSecret), user });
  });

  routes.post('/login', async (req, res) => {
    const input = loginInput.safeParse(req.body ?? {});
    if (!input.success) {
      return void res.status(400).json({ error: input.error.issues[0]?.message });
    }
    const { email, password } = input.data;
    const limitKey = `${req.ip} ${email}`;
    if (!loginLimit.tryUse(limitKey)) {
      return void res.status(429).json({ error: 'Too many tries. Wait 15 minutes and try again.' });
    }

    const { rows } = await db.query<User & { password_hash: string }>(
      'select id::int as id, email, name, role, password_hash from users where email = $1',
      [email],
    );
    const found = rows[0];
    const correct = await checkPassword(password, found?.password_hash ?? (await dummyHash));
    // The same message for both cases, so we do not reveal which part was wrong.
    if (!found || !correct) {
      return void res.status(401).json({ error: 'Wrong email or password' });
    }

    loginLimit.reset(limitKey);
    const { password_hash: _, ...user } = found;
    res.json({ token: createToken(user.id, jwtSecret), user });
  });

  // The website calls this after a page reload to see who is logged in.
  routes.get('/me', requireUser, (_req, res) => {
    res.json({ user: res.locals.user });
  });

  return { routes, requireUser, requireAdmin };
}

// Runs at server start. It is the only way to become an admin.
export async function createAdmin(db: Db, adminEmail: string, password: string): Promise<void> {
  await db.query(
    `insert into users (email, password_hash, name, role) values ($1, $2, 'Admin', 'admin')
     on conflict (email) do update set password_hash = excluded.password_hash, role = 'admin'`,
    [adminEmail, await hashPassword(password)],
  );
}
