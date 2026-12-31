import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { getBytes, keccak256, toUtf8Bytes } from 'ethers';
import { check, schemes, type Scheme } from './protocol';
export function algorithm(scheme: Scheme) {
  check(schemes.includes(scheme));
  return scheme === schemes[0] ? ml_dsa65 : slh_dsa_sha2_128s;
}
export function digest(domain: string, data: string) {
  return getBytes(keccak256(toUtf8Bytes(domain + '|' + data)));
}
