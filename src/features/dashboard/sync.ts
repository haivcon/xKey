import type { Wallet } from '../../types';

export type DashboardSyncState = 'idle' | 'loading' | 'success' | 'error';
export type ReadOnlyRpc = (method: 'eth_chainId' | 'eth_getBalance', params?: unknown[]) => Promise<unknown>;

export const XLAYER_CHAIN_ID = 196;

export const xLayerRpc: ReadOnlyRpc = async (method, params = []) => {
  const response = await fetch('https://rpc.xlayer.tech/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }), credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('RPC unavailable');
  const reply = await response.json() as { result?: unknown; error?: unknown };
  if (reply.error !== undefined) throw new Error('RPC error');
  return reply.result;
};

function validHexQuantity(value: unknown): value is string {
  return typeof value === 'string' && /^0x[0-9a-f]+$/i.test(value);
}

export async function syncWalletBalance(
  wallet: Wallet,
  rpc: ReadOnlyRpc,
  syncedAt = Date.now(),
): Promise<{ state: Exclude<DashboardSyncState, 'idle' | 'loading'>; wallet: Wallet; error?: string }> {
  try {
    if (wallet.network !== 'XLAYER') throw new Error('Unsupported network');
    if (!wallet.address || !/^0x[0-9a-f]{40}$/i.test(wallet.address)) throw new Error('Invalid account');
    const chainId = await rpc('eth_chainId');
    if (!validHexQuantity(chainId) || Number.parseInt(chainId, 16) !== XLAYER_CHAIN_ID) throw new Error('Wrong network');
    const balance = await rpc('eth_getBalance', [wallet.address, 'latest']);
    if (!validHexQuantity(balance)) throw new Error('Malformed balance');
    const okb = Number(BigInt(balance)) / 1e18;
    if (!Number.isFinite(okb)) throw new Error('Invalid balance');
    return { state: 'success', wallet: { ...wallet, balance: okb.toFixed(6), lastSyncedAt: syncedAt } };
  } catch (error) {
    return { state: 'error', wallet, error: error instanceof Error ? error.message : 'Sync failed' };
  }
}
