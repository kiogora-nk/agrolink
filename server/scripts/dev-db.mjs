// Local MongoDB (replica set, so transactions work) for development and
// end-to-end checks, with no install:  node scripts/dev-db.mjs
// Data lives in ../.devdb (gitignored) and survives restarts.
import fs from 'node:fs';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const dbPath = new URL('../../.devdb/', import.meta.url);
fs.mkdirSync(dbPath, { recursive: true });
const rs = await MongoMemoryReplSet.create({
  replSet: { count: 1, storageEngine: 'wiredTiger' },
  instanceOpts: [{ port: 27018, dbPath: decodeURIComponent(dbPath.pathname.replace(/^\/([A-Za-z]:)/, '$1')), launchTimeout: 120000 }],
});
console.log(`MongoDB ready: ${rs.getUri()}`);
const stop = async () => { await rs.stop({ doCleanup: false }); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
