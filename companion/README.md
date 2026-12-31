# Host your own X Layer Companion

[Tiếng Việt](README.vi.md) · [UI and RPC client](../src/companion/) · [Shared protocol](../src/features/pq/) · [Contracts](../contracts/)

Companion is a static, online web app. It reads X Layer Mainnet (chain 196), exchanges public packets with the offline signer and asks the browser's OKX Wallet to submit transactions. No xKey server account, Android signing key or private API token is required. It depends on the configured public RPCs and the deployed Factory. Hosting a copy does not create a separate chain or change who controls existing accounts.

## Build the website

Use Node.js 22 and npm. Clone the full repository because the two web builds share components, protocol code, translations and the root lockfile.

```sh
git clone https://github.com/haivcon/xKey.git
cd xKey
npm ci
npm run build:companion
npm run preview:companion
```

Open the printed local address with the path `/companion/` (normally `http://127.0.0.1:4173/companion/`). Stop the preview with Ctrl+C. To run the isolated tests after building, use `npx playwright install chromium` then `npm run test:companion`. The activation test uses a simulated wallet and RPC.

## Publish the static files

1. Serve the **contents** of `companion/dist/` under `https://your-domain.example/companion/`. The entry point is `/companion/index.html` and bundles are under `/companion/assets/`. Use the trailing slash. Keep this route ahead of any root app fallback.
2. Use HTTPS. Preserve the CSP in [index.html](index.html). Allow camera access only for the Companion origin where scanning is needed, for example with `Permissions-Policy: camera=(self)`. Public JSON import also works without a camera. Avoid caching the HTML across releases and publish its matching hashed assets together.
3. Confirm the page loads on mobile, try the sandbox and check a known receipt at `/companion/?tx=0x…` with a full 32-byte transaction hash. Append `#vi` or `#en` to select a language on entry. The receipt page is read-only. OKX Wallet is needed to submit real transactions.
4. Only publish generated static files. Keep environment files, signing keys, backups and the repository itself outside the document root. No private information belongs in a Vite `VITE_*` variable.

### Optional web vault

The offline Android application works with a separately hosted Companion. If also serving the xKey web vault, build it independently. Provide your own matching RSA public and private PEMs through `XKEY_INTEGRITY_PUBLIC_KEY_PEM` and `XKEY_INTEGRITY_PRIVATE_KEY_PEM` at build time (SPKI public, PKCS#8 private, RSA 2048 bits or stronger). Keep the private key in a protected build environment. Use a dedicated web integrity key, never a wallet or Android release key. See [the build configuration](../vite.config.ts) and the temporary key example for testing in [CI](../.github/workflows/ci.yml).

Set `VITE_XKEY_COMPANION=true` before `npm run build` to show the link on a custom host. Publish the root `dist/` at `/`, keeping `/companion/` separate. The link is same-origin. Both paths then share browser storage privileges, so only serve trusted code on that origin. For stronger isolation use a separate origin for Companion and open its URL directly. Never import a real vault into the online browser to test the site.

## How a smart account works

- Back up each PQ key separately as an encrypted V5 file and retain the trusted fingerprint. A regular recovery phrase or V4 wallet backup cannot restore that key.
- Create a proof QR on the offline device. Import the public proof in Companion. Compare the predicted account on both devices. Confirm activation in OKX, then check the receipt, deployed account and current signer. Never send funds to the Factory.
- The account contract address is the receiving address on X Layer. The offline PQ key authorizes spending. The connected wallet pays gas and submits the signed request. Switching gas wallets requires preparing and signing a fresh request.
- To send, enter the account under **Prepare transaction**, sync status, prepare a supported action, check and sign on the offline device, then import the signed packet under **Verify packet**. Check the simulation and confirm in OKX. A status QR alone cannot authorize a payment.

The implementation is experimental and unaudited. Review [network.ts](../src/companion/network.ts), [v2.ts](../src/features/pq/v2.ts) and [the allowed contract operations](../contracts/XKeyAccount.sol) before use. Changing RPC hosts also requires updating the CSP. No contract deployment is needed for the default network.
