const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const knex = require('knex');
const bcrypt = require('bcryptjs');

// Never use DATABASE_URL or TEST_DB_URL. This suite owns its disposable database.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');

let container;
let db;
let originalLog;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const docker = args => execFileSync('docker', args, {
  encoding: 'utf8', timeout: 30000, windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe']
}).trim();

async function stop() {
  if (originalLog) { console.log = originalLog; originalLog = undefined; }
  try {
    if (db) {
      const connection = db;
      db = undefined;
      await connection.destroy();
    }
  } finally {
    if (container) {
      const owned = container;
      container = undefined;
      docker(['rm', '-f', owned]);
    }
  }
}

async function start() {
  if (container || db) throw new Error('E2E fixture already running');
  const name = 'ib-tracker-e2e-' + crypto.randomBytes(8).toString('hex');
  const password = crypto.randomBytes(24).toString('hex');
  try {
    docker(['run', '--rm', '--pull', 'never', '-d', '--name', name,
      '--label', 'purpose=ib-tracker-e2e', '-e', 'POSTGRES_PASSWORD=' + password,
      '-e', 'POSTGRES_DB=ib_tracker_e2e', '-p', '127.0.0.1::5432', 'postgres:16']);
    container = name;
    const match = docker(['port', container, '5432/tcp']).match(/127\.0\.0\.1:(\d+)/);
    if (!match) throw new Error('Expected a loopback-only PostgreSQL port');
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try {
        docker(['exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'ib_tracker_e2e']);
        ready = true; break;
      } catch (_) { await sleep(750); }
    }
    if (!ready) throw new Error('Disposable PostgreSQL did not become ready');
    db = knex({
      client: 'pg',
      connection: { host: '127.0.0.1', port: Number(match[1]), user: 'postgres', password, database: 'ib_tracker_e2e' },
      pool: { min: 0, max: 2 },
      acquireConnectionTimeout: 10000
    });
    // Optional test-only driver for modern Node hosts; repository dependencies remain unchanged.
    if (process.env.IB_E2E_PG_DRIVER) {
      db.client.driver = require(path.resolve(process.env.IB_E2E_PG_DRIVER));
    }
    const migrations = path.resolve(__dirname, '../../migrations');
    for (const file of fs.readdirSync(migrations).filter(f => /^\d+\.do\..*\.sql$/.test(f)).sort()) {
      await db.raw(fs.readFileSync(path.join(migrations, file), 'utf8'));
    }
    const fixtures = [
      { user_name: 'e2e-admin', full_name: 'E2E Admin', password: crypto.randomBytes(18).toString('hex'), isadmin: true },
      { user_name: 'e2e-member', full_name: 'E2E Member', password: crypto.randomBytes(18).toString('hex'), isadmin: false }
    ];
    for (const fixture of fixtures) {
      const [row] = await db('ib_tracker_users').insert(Object.assign({}, fixture, {
        password: await bcrypt.hash(fixture.password, 4)
      })).returning('*');
      fixture.id = row.id;
    }
    // Legacy auth middleware prints entire synthetic user rows, including hashes.
    // Do not expose those records in test output.
    originalLog = console.log;
    console.log = () => {};
    return { db, admin: fixtures[0], member: fixtures[1] };
  } catch (error) {
    await stop();
    throw error;
  }
}

module.exports = { start, stop };
