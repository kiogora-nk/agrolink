// Copy every collection (documents + indexes) from one MongoDB to another,
// then compare counts. Used to move the database between Atlas regions.
//
//   SOURCE_URI=... TARGET_URI=... node scripts/copy-db.mjs           # full copy (target must be empty)
//   SOURCE_URI=... TARGET_URI=... node scripts/copy-db.mjs --sync    # upsert anything new/changed since
//
// Never prints the URIs. Refuses a full copy into a non-empty database.
import { MongoClient } from 'mongodb';

const { SOURCE_URI, TARGET_URI } = process.env;
const sync = process.argv.includes('--sync');
if (!SOURCE_URI || !TARGET_URI) throw new Error('Set SOURCE_URI and TARGET_URI.');
if (SOURCE_URI === TARGET_URI) throw new Error('Source and target are the same.');

const src = await MongoClient.connect(SOURCE_URI);
const dst = await MongoClient.connect(TARGET_URI);
const sdb = src.db();
const tdb = dst.db();
console.log(`Source db "${sdb.databaseName}" -> target db "${tdb.databaseName}"${sync ? ' (sync)' : ''}`);

const cols = (await sdb.listCollections({}, { nameOnly: true }).toArray())
  .filter((c) => c.type !== 'view' && !c.name.startsWith('system.'))
  .map((c) => c.name);

if (!sync) {
  const existing = await tdb.listCollections({}, { nameOnly: true }).toArray();
  for (const { name } of existing) {
    if (await tdb.collection(name).estimatedDocumentCount()) throw new Error(`Target is not empty (${name}). Use --sync, or an empty database.`);
  }
}

let bad = 0;
for (const name of cols) {
  const from = sdb.collection(name);
  const to = tdb.collection(name);
  // Indexes first, so unique constraints hold during the copy.
  for (const ix of await from.indexes()) {
    if (ix.name === '_id_') continue;
    const { key, v, ns, ...opts } = ix;
    await to.createIndex(key, opts).catch((e) => console.warn(`  index ${name}.${ix.name}: ${e.message}`));
  }
  let batch = [];
  let n = 0;
  const flush = async () => {
    if (!batch.length) return;
    if (sync) await to.bulkWrite(batch.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })), { ordered: false });
    else await to.insertMany(batch, { ordered: false });
    n += batch.length;
    batch = [];
  };
  for await (const doc of from.find({}, { batchSize: 1000 })) {
    batch.push(doc);
    if (batch.length >= 1000) await flush();
  }
  await flush();
  const [a, b] = await Promise.all([from.countDocuments(), to.countDocuments()]);
  const ok = sync ? b >= a : a === b;
  if (!ok) bad++;
  console.log(`${ok ? 'OK ' : 'BAD'} ${name.padEnd(24)} source ${a}  target ${b}  (wrote ${n})`);
}

await src.close();
await dst.close();
if (bad) {
  console.error(`${bad} collection(s) differ.`);
  process.exit(1);
}
console.log(`All ${cols.length} collections match.`);
