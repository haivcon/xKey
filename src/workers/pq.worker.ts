import { processJob, type Job } from '../features/pq/engine';
import { MAINNET, TESTNET } from '../features/pq/protocol';

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    if (data.op === 'transfer' && data.chainId !== TESTNET && data.chainId !== MAINNET) throw new Error();
    self.postMessage(await processJob(data));
  } catch {
    self.postMessage(null);
  }
};
