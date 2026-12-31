// Optional X Layer simulation using temporary state. No account credentials.
import https from 'node:https';

let id = 1;
const agent = new https.Agent({ keepAlive: true });
export async function rpc(mainnet, method, params = []) {
  if (!['eth_call', 'eth_chainId', 'eth_blockNumber', 'eth_getCode'].includes(method))
    throw new Error('Read only');
  const body = JSON.stringify({ jsonrpc: '2.0', method, params, id: id++ });
  for (const hostname of mainnet
    ? ['rpc.xlayer.tech', 'xlayerrpc.okx.com', 'rpc.xlayer.tech']
    : ['testrpc.xlayer.tech', 'xlayertestrpc.okx.com', 'testrpc.xlayer.tech']) {
    try {
      const value = await new Promise((resolve, reject) => {
        const req = https.request(
          {
            agent,
            hostname,
            path: mainnet ? '/' : '/terigon',
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
          },
          (res) => {
            let data = '';
            res.on('data', (c) => (data += c));
            res.on('end', () => resolve(data));
          }
        );
        req.setTimeout(6500, () => req.destroy(new Error('timeout')));
        req.on('error', reject);
        req.end(body);
      });
      const res = JSON.parse(value);
      if (res.error?.code === 3 || /execution reverted/i.test(res.error?.message || '')) return 'revert';
      if (res.error) throw new Error('rpc ' + res.error.code + ' ' + String(res.error.message).slice(0, 100));
      return res.result;
    } catch (err) {
      console.log(hostname, method, err.code || err.message.slice(0, 70));
    }
  }
  throw new Error('Could not read RPC');
}
