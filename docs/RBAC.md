# Roles, permissions and the audit log

Every protected API route checks a **permission**, never a role name (`requirePermission(...)` in `server/src/services/rbac.ts`). The interface hides what you can't use, but that is only for convenience: the server refuses it either way.

## Roles

| Role (key) | Who | Permissions |
|---|---|---|
| Chief admin (`chief_admin`) | Owner / super administrator | **All**, always. Can't be reduced. |
| Admin (`admin`) | Office administrators | Set by the chief admin (defaults below) |
| Staff (`staff`) | Operational staff | Set by the chief admin |
| Cashier (`cashier`) | Till operators | Set by the chief admin |
| Farmer (`farmer`) | Sellers | None. They list their own produce as an ordinary account feature. |
| Buyer (`customer`) | Customers | None. They order as an ordinary account feature. |

"Buyer" and "customer" are one role (`customer`). Splitting it would have broken existing accounts and the subscription system, which already treats customers as buyers.

## Default permission matrix

Chief admins can change the Admin, Staff and Cashier columns at **Chief Admin → Roles & permissions**.

| Permission | Chief | Admin | Staff | Cashier |
|---|:-:|:-:|:-:|:-:|
| users.read / create / update / suspend / manage_roles / reset_password | ✓ | ✓ | | |
| users.delete | ✓ | | | |
| admins.create / update / delete | ✓ | | | |
| products.manage, orders.manage | ✓ | ✓ | ✓ | |
| messages.manage, training.manage | ✓ | ✓ | ✓ | |
| content.manage, notifications.send, errors.manage | ✓ | ✓ | | |
| payments.read, analytics.read | ✓ | ✓ | | |
| payments.manage, subscriptions.manage, reports.read, settings.manage, audit_logs.read | ✓ | | | |
| pos.use | ✓ | ✓ | ✓ | ✓ |
| pos.manage | ✓ | ✓ | | |

## Rules the server enforces (whatever the permissions say)

- **Chief admins:**
  - Only a chief admin can create, appoint, edit, suspend, reset or delete a chief admin.
  - The **last active chief admin** can't be demoted, suspended or deleted.
  - Only a chief admin can open **Roles & permissions**, and the chief admin's own permissions can't be reduced.
- **Admins:**
  - Admin accounts can only be created or changed by someone holding `admins.create` / `admins.update` / `admins.delete`. Admins don't get these by default.
  - Taking the admin role away needs the same authority as giving it.
- **Yourself:** nobody can change their own role or permissions, or suspend or delete themselves.
- **Password re-entry** is required to:
  - create an admin or chief admin;
  - change a role to or from admin or chief admin;
  - delete an account;
  - save role permissions.
- **Changes apply at once:**
  - A **role change or suspension** signs the person out everywhere.
  - **Permission changes** apply on everyone's next request.
- **New accounts get no password from the admin.** The person receives a single-use "choose your password" link, valid 3 days. If email fails, the admin is shown the link to pass on privately.
- **Passwords** use scrypt (N=32768, r=8, p=1), a memory-hard algorithm in the same class as bcrypt. Older pbkdf2 hashes are upgraded at the next sign-in.

## Audit log

The audit log is the `auditlogs` collection, shown at **Admin → Audit log** (needs `audit_logs.read`). It records:

- **Your own actions:** sign-ins, failed sign-ins, blocked (suspended) sign-ins, password resets and changes.
- **People and access changes:** user create/edit/role/suspend/activate/delete/reset-link and permission changes, with before/after values.
- **Every other admin, chief or POS change:** products, orders, blog, content, voids, subscriptions and so on, each with success or failure.
- **Refused attempts:** "access denied" and wrong passwords on sensitive actions.

Each entry has who (and their role), what, the target, when, IP address, browser and result. **Entries can't be edited or deleted.** There is no API for it, and the database model itself refuses updates and deletes.

## Setting up the first chief admin

Normally a fresh database creates one at first start: user `admin`, with the password from `SEED_ADMIN_PASSWORD`, or a random one printed to the log.

If you ever need to set one up by hand, for example after every chief admin has been lost:

```bash
cd server
npm run init-chief -- <username> <email>
```

- It **refuses** if an active chief admin already exists. Further chief admins are appointed in the dashboard (Users → user → Role), with password confirmation.
- No password is typed on the command line. It prints and emails a single-use "choose your password" link, valid 72 hours.
- **Lock-out recovery only:** run it once with `INIT_CHIEF_RECOVERY=I-UNDERSTAND` set. That run is recorded in the audit log.
- There is no public way to become chief admin. Self-registration only ever creates buyer or farmer accounts.
