import { check, MAINNET, schemes, fingerprint, type Identity } from './protocol';
import { mainnetFactory, predict, checkSync, type Sync } from './v2';

export function originalAddress(id: Identity) {
  return predict(mainnetFactory, MAINNET, schemes.indexOf(id.scheme), fingerprint(id));
}

// A link constrains the request, but is not proof of current network state.
export function checkManagerSend(request: Sync, expectedAccount: string, link: string, id: Identity) {
  const status = inspectLink(link, id);
  checkSync(request, MAINNET);
  check(status.account === expectedAccount && request.account === expectedAccount);
  check(request.deployed && request.epoch === '0' && request.scheme === status.scheme &&
    request.keyHash === status.keyHash && request.nonce === status.nonce);
  check(request.action.kind === 'execute');
  const [call] = request.action.calls;
  check(call.data === '0x' && BigInt(call.value) > 0n);
}

// Companion's status request expires 900 seconds after construction. Never renew it on display.
export function encodeLink(status: Sync) {
  // Validate at issuance. Display and import each enforce expiry against their own clock.
  checkSync(status, MAINNET, Number(status.deadline) - 900);
  check(status.action.kind === 'status' && status.deployed && status.epoch === '0');
  check(status.account === predict(mainnetFactory, MAINNET, status.scheme, status.keyHash));
  return JSON.stringify({ type: 'xkey-account-v2-link-v1', factory: mainnetFactory, status });
}

export function inspectLink(raw: string, id: Identity, now = Math.floor(Date.now() / 1000)): Sync {
  check(raw.length <= 2048 && /^[ -~]+$/.test(raw));
  const { status: s } = JSON.parse(raw) as { status: Sync };
  checkSync(s, MAINNET, now);
  check(Number(s.deadline) <= now + 900);
  check(s.scheme === schemes.indexOf(id.scheme) && s.keyHash === fingerprint(id));
  check(s.account === originalAddress(id) && s.action.kind === 'status' && s.deployed && s.epoch === '0');
  check(raw === JSON.stringify({ type: 'xkey-account-v2-link-v1', factory: mainnetFactory, status: s }));
  return s;
}
