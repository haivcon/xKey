import { Preferences } from '@capacitor/preferences';
import { persistAndVerify } from '../../utils/storage/verifiedPersistence';
import { check } from './protocol';

const prefix = (decoy: boolean) => (decoy ? 'xkey_pq5_decoy_' : 'xkey_pq5_main_');
export async function hasPQKeys() {
  const { keys } = await Preferences.keys();
  return keys.some((key) => key.startsWith(prefix(false)) || key.startsWith(prefix(true)));
}

export async function listKeys(decoy: boolean) {
  const { keys } = await Preferences.keys();
  return keys.filter((key) => key.startsWith(prefix(decoy))).sort();
}
export async function readKey(decoy: boolean, key: string) {
  check(key.startsWith(prefix(decoy)));
  const { value } = await Preferences.get({ key });
  check(value);
  return value;
}
export async function addKey(decoy: boolean, sealed: string) {
  // Append only. Never replace a key on import, even in another open tab.
  const key = prefix(decoy) + crypto.randomUUID();
  await persistAndVerify(sealed, {
    write: (value) => Preferences.set({ key, value }),
    read: async () => (await Preferences.get({ key })).value,
  });
  return key;
}
