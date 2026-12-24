// Runs a Postgres database only for this project, on its own port and in its
// own folder, so any other Postgres on this computer is left alone.
//
//   npm run db:start   create it the first time, then start it
//   npm run db:stop    stop it (the data is kept)

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(root, '.env');
const exe = process.platform === 'win32' ? '.exe' : '';

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

// Write random secrets into .env. Lines that are already there are never changed.
const secret = () => randomBytes(18).toString('hex');
const settings = {
  API_PORT: '4000',
  DATABASE_URL: `postgres://krik:${secret()}@127.0.0.1:5433/krikbuzz`,
  JWT_SECRET: secret() + secret(),
  ADMIN_EMAIL: 'admin@krikbuzz.test',
  ADMIN_PASSWORD: secret(),
};
let env = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
const missing = Object.keys(settings).filter((name) => !new RegExp(`^${name}=`, 'm').test(env));
if (missing.length > 0) {
  if (env && !env.endsWith('\n')) env += '\n';
  env += missing.map((name) => `${name}=${settings[name]}\n`).join('');
  writeFileSync(envFile, env);
  console.log(`Added to .env: ${missing.join(', ')}`);
}
process.loadEnvFile(envFile);

if (!process.env.DATABASE_URL) fail('DATABASE_URL is missing in .env');
const url = new URL(process.env.DATABASE_URL);
if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
  fail('DATABASE_URL is not on this computer, so there is nothing to start.');
}
const port = url.port || '5432';
const user = decodeURIComponent(url.username);
const password = decodeURIComponent(url.password);
const database = url.pathname.slice(1);
const dataDir = resolve(root, process.env.LOCAL_DB_DIR ?? '../krikbuzz-db');

// Find the folder that holds initdb and pg_ctl.
function findPostgres() {
  const folders = [];
  if (process.env.PG_BIN) folders.push(process.env.PG_BIN);
  const windowsHome = 'C:/Program Files/PostgreSQL';
  if (existsSync(windowsHome)) {
    const newestFirst = readdirSync(windowsHome).sort((a, b) => Number(b) - Number(a));
    folders.push(...newestFirst.map((version) => join(windowsHome, version, 'bin')));
  }
  folders.push(...(process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':'));
  const found = folders.find((folder) => folder && existsSync(join(folder, `initdb${exe}`)));
  if (!found) fail('Postgres is not installed. Install it, or set PG_BIN to its bin folder.');
  return found;
}
const bin = findPostgres();

// stdio is "ignore" for pg_ctl because Postgres keeps running after this
// script ends, and it must not hold on to our terminal.
function run(tool, args, stdio = 'ignore') {
  return spawnSync(join(bin, tool + exe), args, { stdio, windowsHide: true }).status === 0;
}
const isRunning = () => run('pg_ctl', ['status', '-D', dataDir]);

function createDataFolder() {
  console.log(`Creating a new database folder: ${dataDir}`);
  const temp = mkdtempSync(join(tmpdir(), 'krik-'));
  const passwordFile = join(temp, 'password');
  writeFileSync(passwordFile, password, { mode: 0o600 });
  const ok = run(
    'initdb',
    ['-D', dataDir, '-U', user, '-A', 'scram-sha-256', '-E', 'UTF8', '--locale=C', `--pwfile=${passwordFile}`],
    ['ignore', 'ignore', 'inherit'],
  );
  rmSync(temp, { recursive: true, force: true });
  if (!ok) fail('Could not create the database folder. See the message above.');
}

async function createDatabaseIfMissing() {
  const client = new pg.Client({ host: '127.0.0.1', port: Number(port), user, password, database: 'postgres' });
  await client.connect();
  try {
    const { rowCount } = await client.query('select 1 from pg_database where datname = $1', [database]);
    if (rowCount === 0) await client.query(`create database ${client.escapeIdentifier(database)}`);
  } finally {
    await client.end();
  }
}

const command = process.argv[2];
if (command === 'start') {
  if (!existsSync(join(dataDir, 'PG_VERSION'))) createDataFolder();
  if (!isRunning()) {
    const log = join(dataDir, 'server.log');
    const options = `-p ${port} -c listen_addresses=127.0.0.1`;
    if (!run('pg_ctl', ['start', '-w', '-D', dataDir, '-l', log, '-o', options])) {
      fail(`Postgres did not start. Look at ${log}`);
    }
  }
  await createDatabaseIfMissing();
  console.log(`Database "${database}" is ready on port ${port}.`);
} else if (command === 'stop') {
  if (isRunning() && !run('pg_ctl', ['stop', '-w', '-m', 'fast', '-D', dataDir])) {
    fail('Postgres did not stop.');
  }
  console.log('Database stopped. Your data is kept.');
} else {
  fail('Use: node scripts/db.mjs start | stop');
}
