/**
 * Click-to-contact links (WhatsApp, SMS, phone). Ported 1:1 from the Flask
 * notifications module so numbers normalise exactly as before.
 */
export function normalizeMsisdn(phone?: string | null, countryCode = '254'): string {
  if (!phone) return '';
  let digits = String(phone).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) digits = countryCode + digits.slice(1);
  else if (digits.startsWith(countryCode)) {
    /* already international */
  } else if (digits.length <= 9) digits = countryCode + digits;
  return digits;
}

export function whatsappLink(phone?: string | null, text = ''): string {
  const msisdn = normalizeMsisdn(phone);
  if (!msisdn) return '';
  return `https://wa.me/${msisdn}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function smsLink(phone?: string | null, text = ''): string {
  const msisdn = normalizeMsisdn(phone);
  if (!msisdn) return '';
  return `sms:+${msisdn}${text ? `?body=${encodeURIComponent(text)}` : ''}`;
}

export function telLink(phone?: string | null): string {
  const msisdn = normalizeMsisdn(phone);
  return msisdn ? `tel:+${msisdn}` : '';
}
