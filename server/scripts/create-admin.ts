/**
 * Create (or reset the password of) a chief admin from the command line.
 * Use it when nobody can log in as a chief admin:
 *
 *   MONGODB_URI=... npx tsx scripts/create-admin.ts <username> <email> <password>
 *
 * An existing account with that username or email is promoted to chief admin
 * and given the new password (all its sessions are signed out).
 */
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { hashPassword } from '../src/services/password.js';

const [username, email, password] = process.argv.slice(2);
if (!username || !email || !password || password.length < 8) {
  console.error('usage: tsx scripts/create-admin.ts <username> <email> <password (8+ chars)>');
  process.exit(1);
}
await connectDb();
const existing = await User.findOne({ $or: [{ username }, { email: email.toLowerCase() }] });
const passwordHash = await hashPassword(password);
if (existing) {
  existing.role = 'chief_admin';
  existing.passwordHash = passwordHash;
  existing.isActive = true;
  existing.verified = true;
  existing.tokenVersion = (existing.tokenVersion ?? 0) + 1;
  await existing.save();
  console.log(`Updated ${existing.username}: chief admin, new password set.`);
} else {
  await User.create({ username, email, passwordHash, role: 'chief_admin', verified: true });
  console.log(`Created chief admin ${username}.`);
}
await mongoose.disconnect();
