import { hexlify } from 'ethers';
import {
  parseV4BackupContainer,
  V4_BEGIN,
  V4_HEADER,
  V4_PAYLOAD,
  V4_PAYLOAD_END,
  V4_FOOTER,
  V4_END,
  sha256,
} from '../../utils/backup/backupFormat';
import { MAX_IMPORT_FILE_BYTES } from '../../utils/importFileLimits';
import { isCryptoEnvelope } from '../../utils/crypto/cryptoEnvelope';
import { check } from './protocol';

// Detached signatures cover all original bytes, including both V4 descriptors.
// No decryption, rewrite or Reed-Solomon repair before authentication.
export async function hashWalletFile(file: Blob) {
  check(file.size > 0 && file.size <= MAX_IMPORT_FILE_BYTES);
  const bytes = await file.arrayBuffer();
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const lines = text.trimEnd().split(/\r?\n/);
  check(
    lines.length === 9 &&
      lines[0] === V4_BEGIN &&
      lines[1] === V4_HEADER &&
      lines[3] === V4_PAYLOAD &&
      lines[5] === V4_PAYLOAD_END &&
      lines[6] === V4_FOOTER &&
      lines[8] === V4_END
  );
  check(lines[2].length > 0 && lines[2] === lines[7]);
  const container = parseV4BackupContainer(text);
  check(
    container?.app === 'xKey' &&
      container.portable &&
      container.payload === lines[4] &&
      isCryptoEnvelope(container.payload)
  );
  check(container.integrity?.payloadHash === sha256(container.payload));
  return hexlify(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}
