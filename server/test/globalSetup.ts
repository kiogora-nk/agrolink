import { MongoMemoryReplSet } from 'mongodb-memory-server';

/**
 * One in-memory MongoDB replica set for the whole test run. A replica set
 * (not a standalone server) so the order and POS code runs inside real
 * transactions, as it does on Atlas.
 */
let replSet: MongoMemoryReplSet;

export async function setup() {
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: [{ launchTimeout: 120_000 }],
  });
  process.env.TEST_MONGO_URI = replSet.getUri();
}

export async function teardown() {
  await replSet?.stop();
}
