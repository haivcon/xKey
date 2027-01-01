import assert from 'node:assert/strict';
import { getDashboardStatus } from '../src/features/dashboard/status.ts';

assert.deepEqual(getDashboardStatus([]), {
  balance: 'not-recorded', lastSync: 'not-synchronized', backup: 'not-recorded',
});
assert.deepEqual(getDashboardStatus([{ balance: '0.00' }]), {
  balance: 'not-synchronized', lastSync: 'not-synchronized', backup: 'not-recorded',
});
assert.equal(getDashboardStatus([{ lastBackupAt: 123 }]).backup, 'available');
console.log('Dashboard status tests passed');