// Offline companion. No network access or transaction submission.
import { inspectPacket } from '../src/features/pq/packet.ts';
import { MAINNET, TESTNET } from '../src/features/pq/protocol.ts';
try {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || !['--mainnet', '--testnet'].includes(args[0]))) throw new Error();
  const chain = args[0] === '--testnet' ? TESTNET : MAINNET;
  let raw = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    raw += chunk;
    if (raw.length > 100000) throw new Error();
  }
  console.log(JSON.stringify(inspectPacket(raw.trim(), chain)));
} catch {
  console.error('Invalid, incomplete, wrong-network or expired xKey packet.');
  process.exitCode = 1;
}
