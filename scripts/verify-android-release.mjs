// Check the public release identity without accessing the signing keystore.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { readAndroidVersionMetadata } from './android-version.mjs';

const cert = '1f400838b2f3e87d478ec11212ba0dff37ef394131c90c1be417f544411d2267';
const windows = process.platform === 'win32';
const [apk, aab] = process.argv.slice(2);
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
const tools = join(sdk, 'build-tools', process.env.BUILD_TOOLS_VERSION || '34.0.0');
const metadata = readAndroidVersionMetadata(
  readFileSync(new URL('../android/app/build.gradle', import.meta.url), 'utf8')
);
const run = (exe, args) =>
  execFileSync(exe, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
const javaLocale = ['-J-Duser.language=en', '-J-Duser.country=US'];
const verify = (output, pattern, label) => {
  const hashes = [...output.matchAll(pattern)].map((m) => m[1].replaceAll(':', '').toLowerCase());
  assert.deepEqual(hashes, [cert], label + ' must have exactly the established xKey signing certificate');
};

assert.equal(apk, 'xKey-GitHub-v' + metadata.versionName + '.apk');
assert.equal(aab, 'xKey-GooglePlay-v' + metadata.versionName + '.aab');
const args = ['verify', '--verbose', '--print-certs', apk];
const result = windows
  ? run('java', ['-jar', join(tools, 'lib', 'apksigner.jar'), ...args])
  : run(join(tools, 'apksigner'), args);
verify(result, /^Signer #\d+ certificate SHA-256 digest: ([\da-f]+)\s*$/gim, 'APK');
const info = run(join(tools, windows ? 'aapt.exe' : 'aapt'), ['dump', 'badging', apk]);
assert.ok(
  info.startsWith(
    "package: name='com.haivcon.xkey' versionCode='" +
      metadata.versionCode +
      "' versionName='" +
      metadata.versionName +
      "'"
  ),
  'Unexpected APK identity or version'
);
const jar = run('jarsigner', [...javaLocale, '-verify', aab]);
assert.match(jar, /jar verified\./i);
assert.doesNotMatch(jar, /unsigned entries|treated as unsigned/i);
verify(
  run('keytool', [...javaLocale, '-printcert', '-jarfile', aab]),
  /^\s*SHA256:\s*([0-9a-f:]+)\s*$/gim,
  'AAB'
);
console.log('Verified xKey package, version and APK/AAB certificate SHA-256', cert);
