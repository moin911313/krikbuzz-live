import { afterAll, beforeAll, expect, test } from 'vitest';
import { migrate } from '../src/migrate.js';
import { createTestDatabase, get } from './helpers.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let firstRuns: string[][];

beforeAll(async () => {
  database = await createTestDatabase();
  // Two servers starting at the same moment on an empty database.
  firstRuns = await Promise.all([migrate(database.pool), migrate(database.pool)]);
});
afterAll(() => database.remove());

// A correct ball. Each test changes only what it is about.
function saveBall(changes: Record<string, unknown> = {}) {
  const ball = {
    match_id: 'demo', seq: 1, game_no: 1, innings: 1, batting_team: 'India', over_no: 1, ball_no: 1,
    batter: 'A', non_striker: 'B', bowler: 'C', total_runs: 0, total_wickets: 0, total_legal_balls: 1,
    ...changes,
  };
  const columns = Object.keys(ball);
  const values = columns.map((_, index) => `$${index + 1}`);
  return database.pool.query(
    `insert into balls (${columns.join(', ')}) values (${values.join(', ')})`,
    Object.values(ball),
  );
}

test('two servers starting together run each migration only once', () => {
  expect(firstRuns.flat().sort()).toEqual(['001_tables.sql', '002_demo_match.sql', '003_simulator.sql', '004_predictions.sql', '005_chat.sql', '006_summaries.sql', '007_push.sql']);
});

test('a restart has nothing left to run', async () => {
  expect(await migrate(database.pool)).toEqual([]);
});

test('GET /api/matches returns the live demo match', async () => {
  expect(await get(database.pool, '/api/matches')).toEqual({
    status: 200,
    body: {
      matches: [
        {
          id: 'demo',
          title: 'India vs Australia, T20 demo',
          teamA: 'India',
          teamB: 'Australia',
          oversPerInnings: 20,
          status: 'live',
          lastSeq: 0,
        },
      ],
    },
  });
});

test('the same seq cannot be saved twice', async () => {
  await saveBall({ seq: 10 });
  await expect(saveBall({ seq: 10 })).rejects.toThrow('balls_pkey');
});

test('a ball needs a match that exists', async () => {
  await expect(saveBall({ seq: 11, match_id: 'nope' })).rejects.toThrow('balls_match_id_fkey');
});

test('extras need a type and a wicket needs a player', async () => {
  await expect(saveBall({ seq: 12, extras: 1 })).rejects.toThrow('extras_have_a_type');
  await expect(saveBall({ seq: 12, wicket_type: 'bowled' })).rejects.toThrow('wicket_has_a_player');
  await saveBall({ seq: 12, extras: 1, extra_type: 'wide', ball_no: 0 });
  await saveBall({ seq: 13, wicket_type: 'bowled', player_out: 'A' });
});

test('a new user is a fan, and only fan and admin are allowed', async () => {
  const add = (email: string, role?: string) =>
    database.pool.query(
      `insert into users (email, password_hash, name, role)
       values ($1, 'x', 'Test', coalesce($2, 'fan')) returning role`,
      [email, role],
    );
  const plain = await database.pool.query(
    `insert into users (email, password_hash, name) values ('a@test.dev', 'x', 'A') returning role`,
  );
  expect(plain.rows[0].role).toBe('fan');
  await expect(add('b@test.dev', 'boss')).rejects.toThrow('users_role_check');
  await expect(add('a@test.dev')).rejects.toThrow('users_email_key');
});
