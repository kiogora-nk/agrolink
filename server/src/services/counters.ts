import type { ClientSession } from 'mongoose';
import { Counter } from '../models/misc.js';

export type CounterName = 'product' | 'order' | 'sale' | 'blog';

/** Atomically take the next public number for a collection. */
export async function nextNum(name: CounterName, session?: ClientSession): Promise<number> {
  const doc = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after', session },
  ).lean();
  return doc!.seq;
}

/** Make sure a counter is at least `value` (used after importing data). */
export async function bumpCounter(name: CounterName, value: number): Promise<void> {
  await Counter.updateOne({ _id: name }, { $max: { seq: value } }, { upsert: true });
}
