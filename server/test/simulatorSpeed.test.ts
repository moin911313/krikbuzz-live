import { expect, test } from 'vitest';
import { migrate } from '../src/migrate.js';
import { startSimulator } from '../src/simulator.js';
import { createTestDatabase } from './helpers.js';

// In its own file because it waits for real time, so other tests run beside it.
test('the running simulator bowls faster than one ball per 3 seconds and stops cleanly', async () => {
  const { pool, remove } = await createTestDatabase();
  await migrate(pool);
  const balls: { seq: number; at: number }[] = [];
  const stop = startSimulator(pool, (ball) => balls.push({ seq: ball.seq, at: Date.now() }));
  try {
    await expect.poll(() => balls.length, { timeout: 12_000 }).toBe(3);
    await stop();
    expect(balls.map((ball) => ball.seq)).toEqual([1, 2, 3]);
    expect(balls[1]!.at - balls[0]!.at).toBeLessThan(3000);
    expect(balls[2]!.at - balls[1]!.at).toBeLessThan(3000);
    const { rows } = await pool.query(`select last_seq from matches where id = 'demo'`);
    expect(rows[0].last_seq).toBe(3);
  } finally {
    await stop();
    await remove();
  }
}, 20_000);
