import { getBytes, hexlify, keccak256 } from 'ethers';
import { check, MAX_FILE, joinParts } from './protocol';
import { encodeReedSolomon, decodeReedSolomon } from '../../utils/crypto/reedSolomon';

// Preserve the exact ASCII packet, replacing quoted lowercase hex with
// 0x7e, a two-byte length and raw bytes. No change to the signed message.
const WIDTH = 320;
function pack(raw: string) {
  check(raw.length > 0 && raw.length <= MAX_FILE && /^[\x20-\x7e]+$/.test(raw) && !raw.includes('~'));
  const binary = raw.replace(/"0x(?:[0-9a-f]{2}){32,}"/g, (hex) => {
    const bytes = getBytes(hex.slice(1, -1));
    return '~' + String.fromCharCode(bytes.length >> 8, bytes.length & 255, ...bytes);
  });
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
function unpack(bytes: Uint8Array) {
  let raw = '';
  for (let i = 0; i < bytes.length; ) {
    const c = bytes[i++];
    if (c !== 126) {
      raw += String.fromCharCode(c);
      continue;
    }
    check(i + 2 <= bytes.length);
    const n = bytes[i++] * 256 + bytes[i++];
    check(n >= 32 && i + n <= bytes.length);
    raw += JSON.stringify(hexlify(bytes.subarray(i, i + n)));
    i += n;
  }
  check(hexlify(pack(raw)) === hexlify(bytes));
  return raw;
}
const encode = (part: Uint8Array) =>
  btoa(String.fromCharCode(...part))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
function sizes(length: number) {
  check(length >= 1 && length <= MAX_FILE);
  const dataShards = Math.ceil(length / WIDTH);
  const parityShards = dataShards === 1 ? 0 : Math.ceil(dataShards / 4);
  return { dataShards, parityShards, originalLength: length };
}
export function animatedFrames(raw: string) {
  const bytes = pack(raw);
  const hash = keccak256(bytes).slice(2, 34);
  const options = sizes(bytes.length);
  const { data, parity } = options.parityShards
    ? encodeReedSolomon(bytes, options)
    : { data: [bytes], parity: [] };
  return [...data, ...parity].map((part, i) => ['xq2', hash, i, bytes.length, encode(part)].join(':'));
}
export class Assembler {
  private parts = new Map<number, Uint8Array>();
  private group = '';
  private legacy = new Map<number, string>();
  accept(raw: string) {
    if (raw.startsWith('[')) {
      check(!this.parts.size && raw.length <= 650);
      const frame = JSON.parse(raw);
      check(Array.isArray(frame) && frame.length === 5);
      const [tag, hash, index, total] = frame;
      check(tag === 'xkey-pq-v1' && typeof hash === 'string' && /^0x[0-9a-f]{64}$/.test(hash));
      check(
        Number.isInteger(total) &&
          total > 0 &&
          total <= Math.ceil(MAX_FILE / 250) &&
          Number.isInteger(index) &&
          index >= 0 &&
          index < total
      );
      check(!this.group || this.group === hash + total);
      this.group = hash + total;
      check(!this.legacy.has(index) || this.legacy.get(index) === raw);
      this.legacy.set(index, raw);
      const count = this.legacy.size;
      return { count, total, result: count === total ? joinParts([...this.legacy.values()]) : undefined };
    }
    check(!this.legacy.size);
    check(raw.length <= 490);
    const match = /^xq2:([a-f0-9]{32}):(\d{1,3}):(\d{1,5}):([a-zA-Z0-9_-]+)$/.exec(raw);
    check(match);
    const [, hash, i, n, encoded] = match;
    const index = Number(i),
      options = sizes(Number(n));
    const { dataShards: total, parityShards } = options;
    check(index < total + parityShards && (!this.group || this.group === hash + n));
    const part = Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    check(part.length === Math.ceil(Number(n) / total) && encode(part) === encoded);
    const prior = this.parts.get(index);
    check(!prior || encode(prior) === encoded);
    this.group = hash + n;
    this.parts.set(index, part);
    const count = this.parts.size;
    if (count < total) return { count, total };
    const shards = Array.from(
      { length: total + parityShards },
      (_, j) => this.parts.get(j) ?? new Uint8Array()
    );
    let bytes: Uint8Array;
    try {
      bytes = decodeReedSolomon({ ...options, shards, present: shards.map((s) => s.length > 0) });
    } catch (e) {
      if (count < shards.length) return { count: total - 1, total };
      throw e;
    }
    check(keccak256(bytes).slice(2, 34) === hash);
    return { count: total, total, result: unpack(bytes) };
  }
}
