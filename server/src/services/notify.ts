import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Notification } from '../models/misc.js';
import { User } from '../models/User.js';

type Id = Types.ObjectId | string;

export async function notifyUser(user: Id, title: string, message: string, type: string): Promise<void> {
  await Notification.create({ user, title, message, type });
}

/** In-app alert to every active admin. Never throws. */
export async function notifyAdmins(title: string, message: string, type: string): Promise<void> {
  try {
    const admins = await User.find({ role: { $in: ['admin', 'chief_admin'] }, isActive: true }, '_id').lean();
    if (admins.length) {
      await Notification.insertMany(admins.map((a) => ({ user: a._id, title, message, type })), { ordered: false });
    }
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'notifyAdmins failed');
  }
}

/** Emails of active admins plus the configured chief-admin report address. */
export async function adminEmails(): Promise<string[]> {
  const admins = await User.find({ role: { $in: ['admin', 'chief_admin'] }, isActive: true }, 'email').lean();
  const emails = admins.map((a) => a.email).filter(Boolean) as string[];
  if (env.CHIEF_ADMIN_EMAIL && !emails.includes(env.CHIEF_ADMIN_EMAIL)) emails.push(env.CHIEF_ADMIN_EMAIL);
  return emails;
}
