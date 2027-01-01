import type { Wallet } from '../../types';

export type DashboardStatus = 'available' | 'not-synchronized' | 'not-recorded';

export function getDashboardStatus(wallets: Wallet[]): {
  balance: DashboardStatus;
  lastSync: DashboardStatus;
  backup: DashboardStatus;
} {
  const hasRecordedBalance = wallets.some(wallet => typeof wallet.balance === 'string');
  const hasBackupMetadata = wallets.some(wallet => typeof wallet.lastBackupAt === 'number');

  const hasSync = wallets.some(wallet => typeof wallet.lastSyncedAt === 'number');
  return {
    balance: hasSync ? 'available' : hasRecordedBalance ? 'not-synchronized' : 'not-recorded',
    lastSync: hasSync ? 'available' : 'not-synchronized',
    backup: hasBackupMetadata ? 'available' : 'not-recorded',
  };
}