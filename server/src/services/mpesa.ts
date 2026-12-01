import { env, publicBaseUrl } from '../config/env.js';

/**
 * M-Pesa Daraja (Safaricom) - Lipa na M-Pesa Online, a.k.a. STK push.
 *
 * Flow: the server asks Safaricom to show a PIN prompt on the customer's phone,
 * Safaricom later POSTs the result to our callback URL, and before anything is
 * activated the server asks Safaricom again (STK Query) whether that exact
 * request was paid. The browser is never trusted to say a payment succeeded.
 *
 * Needs (from the Daraja portal, developer.safaricom.co.ke):
 *   MPESA_ENV             sandbox | production
 *   MPESA_CONSUMER_KEY    app consumer key
 *   MPESA_CONSUMER_SECRET app consumer secret
 *   MPESA_SHORTCODE       paybill number, or the store (head office) number for a till
 *   MPESA_PASSKEY         Lipa na M-Pesa Online passkey
 *   MPESA_TYPE            paybill | till
 *   MPESA_PARTY_B         till number (only for MPESA_TYPE=till)
 *   MPESA_CALLBACK_TOKEN  long random string; part of the callback URL so only
 *                         Safaricom (who is given the URL) can reach it
 */
export function mpesaConfigured(): boolean {
  return Boolean(
    env.MPESA_CONSUMER_KEY && env.MPESA_CONSUMER_SECRET && env.MPESA_SHORTCODE && env.MPESA_PASSKEY && env.MPESA_CALLBACK_TOKEN.length >= 16 &&
      (env.MPESA_TYPE === 'paybill' || env.MPESA_PARTY_B),
  );
}

export function mpesaMissing(): string[] {
  const missing: string[] = [];
  if (!env.MPESA_CONSUMER_KEY) missing.push('MPESA_CONSUMER_KEY');
  if (!env.MPESA_CONSUMER_SECRET) missing.push('MPESA_CONSUMER_SECRET');
  if (!env.MPESA_SHORTCODE) missing.push('MPESA_SHORTCODE');
  if (!env.MPESA_PASSKEY) missing.push('MPESA_PASSKEY');
  if (env.MPESA_CALLBACK_TOKEN.length < 16) missing.push('MPESA_CALLBACK_TOKEN (16+ random characters)');
  if (env.MPESA_TYPE === 'till' && !env.MPESA_PARTY_B) missing.push('MPESA_PARTY_B (till number)');
  return missing;
}

const base = () => (env.MPESA_ENV === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke');

/** Kenyan phone in the 2547XXXXXXXX / 2541XXXXXXXX form Daraja expects, or null. */
export function normaliseMsisdn(input: string): string | null {
  const d = String(input || '').replace(/[\s\-()+]/g, '');
  let m: RegExpMatchArray | null;
  if ((m = d.match(/^0?([71]\d{8})$/))) return `254${m[1]}`;
  if ((m = d.match(/^254([71]\d{8})$/))) return `254${m[1]}`;
  return null;
}

/** Daraja timestamps are Nairobi local time, YYYYMMDDHHmmss. */
function timestamp(now = new Date()): string {
  const k = new Date(now.getTime() + 3 * 3600 * 1000).toISOString();
  return k.slice(0, 19).replace(/[-T:]/g, '');
}
const password = (ts: string) => Buffer.from(`${env.MPESA_SHORTCODE}${env.MPESA_PASSKEY}${ts}`).toString('base64');

let token: { value: string; until: number } | null = null;
async function accessToken(): Promise<string> {
  if (token && token.until > Date.now()) return token.value;
  const auth = Buffer.from(`${env.MPESA_CONSUMER_KEY}:${env.MPESA_CONSUMER_SECRET}`).toString('base64');
  const res = await fetch(`${base()}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { authorization: `Basic ${auth}` },
    signal: AbortSignal.timeout(15000),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: string | number };
  if (!res.ok || !body.access_token) throw new Error(`M-Pesa authentication failed (${res.status})`);
  token = { value: body.access_token, until: Date.now() + (Number(body.expires_in) || 3599) * 1000 - 60_000 };
  return token.value;
}

async function post<T>(path: string, payload: unknown): Promise<{ ok: boolean; status: number; body: T }> {
  const res = await fetch(`${base()}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  return { ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as T };
}

export function callbackUrl(): string {
  return `${publicBaseUrl()}/api/payments/mpesa/callback/${env.MPESA_CALLBACK_TOKEN}`;
}

export type StkStart = { merchantRequestId: string; checkoutRequestId: string; customerMessage: string };

export async function stkPush(opts: { phone: string; amount: number; accountReference: string; description: string }): Promise<StkStart> {
  const ts = timestamp();
  const r = await post<{ ResponseCode?: string; MerchantRequestID?: string; CheckoutRequestID?: string; CustomerMessage?: string; errorMessage?: string }>(
    '/mpesa/stkpush/v1/processrequest',
    {
      BusinessShortCode: env.MPESA_SHORTCODE,
      Password: password(ts),
      Timestamp: ts,
      TransactionType: env.MPESA_TYPE === 'till' ? 'CustomerBuyGoodsOnline' : 'CustomerPayBillOnline',
      Amount: Math.ceil(opts.amount), // whole shillings only
      PartyA: opts.phone,
      PartyB: env.MPESA_TYPE === 'till' ? env.MPESA_PARTY_B : env.MPESA_SHORTCODE,
      PhoneNumber: opts.phone,
      CallBackURL: callbackUrl(),
      AccountReference: opts.accountReference.slice(0, 12),
      TransactionDesc: opts.description.slice(0, 13),
    },
  );
  if (!r.ok || r.body.ResponseCode !== '0' || !r.body.CheckoutRequestID) {
    throw new Error(r.body.errorMessage || `M-Pesa did not accept the request (${r.status})`);
  }
  return { merchantRequestId: r.body.MerchantRequestID || '', checkoutRequestId: r.body.CheckoutRequestID, customerMessage: r.body.CustomerMessage || '' };
}

export type StkResult = { state: 'paid' | 'failed' | 'pending'; resultCode?: string; resultDesc?: string };

/** Ask Safaricom directly what happened to a push. */
export async function stkQuery(checkoutRequestId: string): Promise<StkResult> {
  const ts = timestamp();
  const r = await post<{ ResponseCode?: string; ResultCode?: string | number; ResultDesc?: string; errorCode?: string; errorMessage?: string }>(
    '/mpesa/stkpushquery/v1/query',
    { BusinessShortCode: env.MPESA_SHORTCODE, Password: password(ts), Timestamp: ts, CheckoutRequestID: checkoutRequestId },
  );
  // Still being processed on Safaricom's side.
  if (r.body.errorCode === '500.001.1001' || (!r.ok && /process/i.test(r.body.errorMessage || ''))) return { state: 'pending' };
  if (r.body.ResultCode === undefined) return { state: 'pending' };
  const code = String(r.body.ResultCode);
  return { state: code === '0' ? 'paid' : 'failed', resultCode: code, resultDesc: r.body.ResultDesc };
}

/** Pull the useful fields out of a Daraja STK callback body. */
export function parseCallback(body: unknown): {
  checkoutRequestId: string; merchantRequestId: string; resultCode: string; resultDesc: string;
  amount?: number; receipt?: string; phone?: string;
} | null {
  const cb = (body as { Body?: { stkCallback?: Record<string, unknown> } })?.Body?.stkCallback;
  if (!cb || typeof cb.CheckoutRequestID !== 'string') return null;
  const items = ((cb.CallbackMetadata as { Item?: Array<{ Name: string; Value?: unknown }> })?.Item) || [];
  const get = (n: string) => items.find((i) => i.Name === n)?.Value;
  return {
    checkoutRequestId: cb.CheckoutRequestID,
    merchantRequestId: String(cb.MerchantRequestID || ''),
    resultCode: String(cb.ResultCode ?? ''),
    resultDesc: String(cb.ResultDesc || '').slice(0, 300),
    amount: get('Amount') !== undefined ? Number(get('Amount')) : undefined,
    receipt: get('MpesaReceiptNumber') !== undefined ? String(get('MpesaReceiptNumber')) : undefined,
    phone: get('PhoneNumber') !== undefined ? String(get('PhoneNumber')) : undefined,
  };
}
