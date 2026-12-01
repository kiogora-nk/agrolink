# Subscriptions (buyers & sellers)

**Default: OFF.** While off, nobody sees prices, banners or payment prompts, and nothing is blocked.

## Who is who
- **Buyers** = customer accounts. Covered action: placing orders.
- **Sellers** = farmer accounts. Covered action: listing new products.
- Admins, chief admins and cashiers are never charged.

Login, profile, notifications, support, order history, receipts and the subscription page itself are never blocked.

## Chief admin workflow (`/chief-admin/subscriptions`)
1. Set each plan: name, price (KES), duration, grace period, renewal reminder, what happens when someone hasn't paid (**block** or **notice only**), the reason shown to users, and the benefits.
2. **Save configuration**. Saving never switches anything on.
3. **Activate buyers / sellers / both**. A confirmation dialog appears first. The change takes effect immediately (no redeploy or restart), and every affected user gets an in-app announcement.
4. **Deactivate** at any time. Normal access comes back at once, and prices, plans, history and payments are all kept.

Every save, activation, deactivation and manual payment goes in the change log, with the admin, the before/after settings and the IP address.

## Enforcement
`requireSubscription()` (server/src/services/subscriptions.ts) runs on `POST /api/orders` and `POST /api/products`. When access is refused it returns **402** with code `subscription_required`. The grace period counts from when the group was switched on, or from when the user's last paid period ended.

## Payments: M-Pesa (Daraja STK push)
Until M-Pesa is configured, users see "contact us to pay". The chief admin then records the payment under **Record a payment** with the M-Pesa code, and each code can only be used once.

To turn on M-Pesa PIN prompts, set these on Render (from developer.safaricom.co.ke):

| Variable | Value |
|---|---|
| `MPESA_ENV` | `sandbox` to test, `production` for real money |
| `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET` | from your Daraja app |
| `MPESA_SHORTCODE` | paybill number, or the store number for a till |
| `MPESA_PASSKEY` | Lipa na M-Pesa Online passkey |
| `MPESA_TYPE` | `paybill` or `till` |
| `MPESA_PARTY_B` | the till number (only for `till`) |
| `MPESA_CALLBACK_TOKEN` | 32+ random characters; Safaricom calls `https://<site>/api/payments/mpesa/callback/<token>` |

How payment is protected:
- A subscription becomes active **only** after the server asks Safaricom (STK Query) whether that exact request was paid.
- The browser's word is never accepted.
- An underpaid amount, a reused M-Pesa receipt, or a repeated callback can't activate anything.
- Payments Safaricom never reports back on are checked again every hour, and cancelled after 24 hours.

## Notifications
In-app notifications are sent for: the activation announcement, payment confirmed, renewal reminder, and expiry. **Push notifications to phones are not built**: the site has no push service (that needs web-push VAPID keys or Firebase). Nothing claims a push was delivered.
