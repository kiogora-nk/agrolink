// Rehearse the SQL -> MongoDB migration against a throwaway in-memory
// MongoDB:  node scripts/try-migration.mjs ../instance/diag.db
// Runs: dry run, apply, apply again (must be idempotent), then prints counts.
import { spawnSync } from 'node:child_process';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

const file = process.argv[2];
if (!file) throw new Error('usage: node scripts/try-migration.mjs <sqlite file>');
const rs = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 120000 }] });
const env = { ...process.env, MONGODB_URI: rs.getUri(), MONGODB_DB: 'rehearsal', CLOUDINARY_URL: '', NODE_ENV: 'development', LOG_LEVEL: 'warn' };
const run = (...extra) => {
  const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/migrate-from-sql.ts', '--source', `sqlite:${file}`, ...extra], { env, encoding: 'utf8' });
  process.stdout.write(r.stdout + r.stderr);
  if (r.status !== 0) throw new Error(`migration exited ${r.status}`);
};
console.log('===== DRY RUN'); run();
console.log('===== APPLY'); run('--apply');
console.log('===== APPLY AGAIN (idempotency)'); run('--apply');
await mongoose.connect(rs.getUri(), { dbName: 'rehearsal' });
const db = mongoose.connection.db;
const counts = {};
for (const c of await db.listCollections().toArray()) counts[c.name] = await db.collection(c.name).countDocuments();
console.log('MongoDB collections after two applies:', counts);
const u = await db.collection('users').findOne({}, { projection: { username: 1, passwordHash: 1, createdAt: 1, legacyId: 1 } });
console.log('Sample user:', { ...u, passwordHash: String(u.passwordHash).slice(0, 24) + '...' });
const o = await db.collection('orders').findOne();
console.log('Sample order:', o && { num: o.num, receiptNumber: o.receiptNumber, productName: o.productName, totalPrice: o.totalPrice, createdAt: o.createdAt });
await mongoose.disconnect();
await rs.stop();
