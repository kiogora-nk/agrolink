import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { whatsappLink } from '../utils/links.js';

const here = path.dirname(fileURLToPath(import.meta.url));
/** The brand logo, shipped with the API for PDFs (receipts, reports). */
export const LOGO_PATH = path.resolve(here, '../data/logo.jpg');

export function company() {
  return {
    name: env.COMPANY_NAME,
    phone: env.COMPANY_PHONE,
    phoneAlt: env.COMPANY_PHONE_ALT,
    whatsapp: env.COMPANY_WHATSAPP,
    whatsappAlt: env.COMPANY_WHATSAPP_ALT,
    email: env.COMPANY_EMAIL,
    address: env.COMPANY_ADDRESS,
    logoPath: fs.existsSync(LOGO_PATH) ? LOGO_PATH : null,
  };
}

/** Social links that are really configured ('#' means hidden). */
export function socialLinks() {
  const real = (u: string) => (u && u !== '#' && /^https?:\/\//.test(u) ? u : '');
  return {
    whatsapp: whatsappLink(env.COMPANY_WHATSAPP),
    whatsappAlt: whatsappLink(env.COMPANY_WHATSAPP_ALT),
    youtube: real(env.COMPANY_YOUTUBE),
    instagram: real(env.COMPANY_INSTAGRAM),
    facebook: real(env.COMPANY_FACEBOOK),
    tiktok: real(env.COMPANY_TIKTOK),
    x: real(env.COMPANY_X),
    linkedin: real(env.COMPANY_LINKEDIN),
  };
}
