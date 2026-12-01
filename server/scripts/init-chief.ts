/**
 * One-time chief admin initialisation (there is no public way to become one).
 *
 *   cd server
 *   node --env-file=.env --import tsx scripts/init-chief.ts <username> <email>
 *
 * - Refuses to run when an active chief admin already exists, so it cannot be
 *   used to add or replace one. (Further chief admins are appointed by an
 *   existing chief admin in the dashboard, with password confirmation.)
 * - No password is ever typed on the command line or stored in a variable:
 *   the account gets a random unusable password and a one-time "choose your
 *   password" link (valid 72 hours) is printed here and emailed.
 * - Lock-out recovery only (every chief admin lost): set
 *   INIT_CHIEF_RECOVERY=I-UNDERSTAND for that single run. It is recorded in
 *   the audit log.
 */
import mongoose from 'mongoose';
import { publicBaseUrl } from '../src/config/env.js';
import { connectDb } from '../src/config/db.js';
import { AuditLog } from '../src/models/Rbac.js';
import { User } from '../src/models/User.js';
import { sendEmail } from '../src/services/email.js';
import { hashPassword, randomToken } from '../src/services/password.js';
import { signReset } from '../src/services/tokens.js';

const [username, rawEmail] = process.argv.slice(2);
const email = (rawEmail || '').trim().toLowerCase();
if (!username || !/^[A-Za-z0-9 ._-]{3,80}$/.test(username) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error('usage: node --env-file=.env --import tsx scripts/init-chief.ts <username> <email>');
  process.exit(1);
}
const recovery = process.env.INIT_CHIEF_RECOVERY === 'I-UNDERSTAND';

await connectDb();
try {
  const chiefs = await User.countDocuments({ role: 'chief_admin', isActive: true });
  if (chiefs > 0 && !recovery) {
    console.error(`Refused: ${chiefs} active chief admin(s) already exist. Appoint more from the dashboard (Users > role).`);
    process.exitCode = 2;
  } else {
    let user = await User.findOne({ $or: [{ username }, { email }] });
    if (user && user.username !== username) throw new Error(`The email ${email} belongs to ${user.username}.`);
    if (user) {
      user.role = 'chief_admin';
      user.isActive = true;
      user.verified = true;
      user.passwordHash = await hashPassword(randomToken(32));
      user.tokenVersion = (user.tokenVersion ?? 0) + 1;
      await user.save();
    } else {
      user = await User.create({ username, email, role: 'chief_admin', verified: true, passwordHash: await hashPassword(randomToken(32)) });
    }
    await AuditLog.create({
      action: recovery ? 'chief.recovery' : 'chief.bootstrap', category: 'security',
      targetType: 'user', targetId: String(user._id), targetLabel: user.username, message: 'Command-line chief admin initialisation',
    });
    const link = `${publicBaseUrl()}/reset-password/${signReset(String(user._id), user.passwordHash, 72 * 3600)}`;
    const emailed = await sendEmail({
      subject: 'Your chief admin account',
      to: user.email,
      text: `Hi ${user.username},\n\nYou are the chief admin. Choose your password here (valid 72 hours, single use):\n${link}\n`,
    });
    console.log(`Chief admin "${user.username}" is ready.`);
    console.log(`Choose the password here (valid 72 hours, single use)${emailed ? ' - also emailed' : ''}:\n${link}`);
  }
} finally {
  await mongoose.disconnect();
}
