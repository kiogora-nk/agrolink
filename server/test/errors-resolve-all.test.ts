import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorReport, Notification } from '../src/models/misc.js';
import { loggedIn, makeUser, startDb, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);

describe('resolve all error reports', () => {
  it('resolves every open report, notifies each reporter once, reads admin alerts; admins only', async () => {
    const admin = await loggedIn('admin');
    const customer = await loggedIn('customer');
    const { user: reporter } = await makeUser('customer');
    const base = { path: '/', method: 'GET', errorType: 'OperationalError', source: 'server', status: 'open' };
    await ErrorReport.create([
      { ...base, reference: 'ERR-TEST-000001', user: reporter._id },
      { ...base, reference: 'ERR-TEST-000002', user: reporter._id },
      { ...base, reference: 'ERR-TEST-000003' },
    ]);
    await Notification.create({ user: admin.user._id, title: 'New error to resolve', message: 'x', type: 'error', read: false });

    expect((await customer.a.post('/api/admin/errors/resolve-all')).status).toBe(403);
    const res = await admin.a.post('/api/admin/errors/resolve-all');
    expect(res.status).toBe(200);
    expect(res.body.resolved).toBe(3);
    expect(res.body.notified).toBe(1);
    expect(await ErrorReport.countDocuments({ status: 'open' })).toBe(0);
    expect(await Notification.countDocuments({ user: reporter._id, type: 'resolved' })).toBe(1);
    expect(await Notification.countDocuments({ type: 'error', read: false })).toBe(0);
    const again = await admin.a.post('/api/admin/errors/resolve-all');
    expect(again.body.resolved).toBe(0);
  });
});
