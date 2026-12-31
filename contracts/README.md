# Experimental X Layer account and offline signer

Both X Layer mainnet (196) and testnet (1952) support verification. Existing V1 accounts support native OKB. The current XKeyAccount contract implements protocol V2 with contract calls and key rotation. A standard EOA still uses its existing signing scheme. Existing addresses, HD roots, legacy preparation records and wallet backups do not gain spending protection from creating a PQ key.

**Experimental. The contracts and custody design have not been independently audited.** The V1 contract has one immutable signer and no admin, recovery key, key rotation or upgrade path. Loss of the key and its backup can permanently lock funds. Never fund an account before verifying the code, chain, public key fingerprint, algorithm and an independent restore.

## Offline device

1. In **Advanced tools → History & security → X Layer**, select ML-DSA-65 or SLH-DSA-SHA2-128s. Generate and test a new key. The device uses a disposable worker and fresh random key material. It never derives a PQ key from an existing EOA.
2. Save the complete 0x-prefixed fingerprint separately. It is Keccak-256 of the raw public key. Keep the public key JSON for account setup. A test signature uses a fixed message and only checks interoperability. It cannot establish freshness or authenticate a session.
3. Export a separate password-protected **.xkpq** file for every key. Test recovery in a separate offline installation using a trusted copy of the fingerprint, the password and the file. Restore adds a new record. The wallet seed, Shamir shares and ordinary wallet backups cannot restore this key. A full device wipe also removes local PQ records.
4. Optionally sign the exact bytes of your own encrypted V4 **.xKey** backup. Keep its **.xksig** separately. To verify, choose both files and enter the trusted signer fingerprint. The signer checks the V4 structure, both matching descriptors, encrypted envelope and payload hash before signing. Even a newline changes the signature result. A valid signature identifies the file and signer. It cannot confirm the password, contents or most recent backup. The original restore and repair workflow is unchanged.
5. For an existing verified V1 xKey account, obtain its address and current contract nonce on another device. Select the network, enter the contract address, recipient, amount in OKB, nonce and Unix expiry in seconds within one hour. Verify all fields and the clock before signing. Mainnet requires another confirmation. Export the packet as JSON or scan all numbered QR frames. Anyone with the signed packet can submit it before expiry. The signer does not access RPC, check balances, fetch the nonce or broadcast.

The encrypted key records use the existing vault key and AES-256-GCM with separate main and decoy contexts. The portability envelope uses PBKDF2-HMAC-SHA256 (310,000 iterations), AES-256-GCM and a PQ signature over the domain-separated encrypted envelope. The public key is visible in the portable file. Protect backups against disclosure and substitution. A lost password cannot be reset. JavaScript cannot guarantee complete memory erasure.

## V2 and the online Companion

[Open Companion](https://xkey.xlayer.my/companion/) on a separate connected device. The public web page and the original web app share an origin. Use the installed offline app for custody. Never open your vault or enter a seed, password, key backup or private key in Companion. Use xKey 6.0.38 or later for V2 signing.

1. Try Sandbox without a wallet. The browser creates a disposable key and verifies a fresh signature locally and through an X Layer Mainnet precompile using `eth_call`. No persistent deployment or payment is needed.
2. Mainnet uses the deployed Shanghai Factory at `0x6f5e694251A6239249Cf23a23856b43703c40000`. Companion verifies its runtime and checks the predicted address before account creation. Never send funds to the Factory. The online wallet pays network gas.
3. On the offline signer, open a backed-up PQ key and expand V2. Check the built-in Factory address. Both devices derive the address using CREATE2 with a zero salt and constructor parameters bound to chain ID, scheme and key fingerprint. Use a public xkey-proof-v1 test packet for creation. Plain public key JSON only supports prediction. Compare the full predicted addresses. Verify the deployed account runtime and current signer separately before considering funding. A rotated account keeps its original address. Look it up with the original parameters or the saved address. Compare the current fingerprint and rotation count against an independent source. The replacement key alone predicts a different account.
4. Read state on the web and scan the status QR offline. An `xkey-sync-v1` status packet cannot authorize spending. All QR state, including balances, is untrusted. For a transaction, prepare up to 16 calls, review the QR offline and compare the exact account, nonce, expiry, targets, amounts and calldata. Token amounts use raw integer units. Only OKB sends, ERC-20 transfers, individual ERC-721 and ERC-1155 safe transfers with empty callback data, self-mints, revocations and temporary approvals paired with swapExactTokensForTokens are supported. Check token and router identities independently. Check recipient, spender, minimum output and every approval. A selector name is only a hint. Reject unknown data. The Mainnet swap template uses the [Uniswap V2 Router02](https://docs.uniswap.org/contracts/v2/reference/smart-contracts/v2-deployments) at 0x182a927119D56008d921126764bF884221b10f59. Companion checks the router and factory bytecode, wrapped token and getAmountsOut before presenting a swap. Check the output asset and choose your own minimum from an independent price. A pool quote does not guarantee a fair price.
5. V2 transactions are bound to the signed OKX payer address. Verify it offline before signing. The web verifier sends calldata to the RPC for simulation. It checks chain 196, deployed bytecode, key, epoch, nonce and signature before offering OKX Wallet submission. Check the wallet prompt and final receipt. ERC-1271 returns a signature for the supplied digest without sending a transaction. ERC-1271 uses the xKey.message.v3 domain, the separate messageNonce, the current epoch and a one-hour maximum remaining lifetime. Payments preserve signatures. A confirmed revokeMessages transaction consumes the transaction nonce and increments messageNonce, invalidating current signatures. It leaves token allowances intact. Pending transactions with the same transaction nonce must be signed again. Regenerate old experimental QR requests without messageNonce. DApps must prevent reuse. Sign only independently verified message hashes.
6. The web requests rotation without naming a replacement. Select the replacement on the offline device. The current key and replacement must sign the same change in separate domains. Verify a backup and a test signature with the replacement key first. A valid replacement signature does not prove that a backup exists. Rotation increments the epoch and invalidates prior signatures. Existing third-party token allowances remain active.

Factory creation and rotation to ML-DSA store the verified public key in a STOP-prefixed code blob. The first execution packet can already omit it. Companion fetches it from the account and checks the fingerprint. Use Companion to verify packets with an omitted key. The offline library also accepts the cached public key as the third argument of `inspectPacket`. Each xq2 QR contains a Base64url binary shard. The decoder checks the packet hash after Reed–Solomon recovery. Timing depends on the camera.

Run `npm run test:v2` after installing both locked dependency sets. Add `-- --testnet --mainnet` to run read-only simulations with temporary state overrides. Set `XLAYER_SDK_JS` to a trusted local copy of the upstream `pqc/js` folder with dependencies installed for optional SDK interoperability checks. Run `node contracts/build-v2.mjs --standard-json` for compiler input. Any bytecode change affects predicted addresses and must be reviewed before regenerating with `--write`. Build the website with `npm run build:companion` and publish only `companion/dist` under `/companion/` with HTTPS and camera access for this page.

## Offline CLI and V1 testing

Use Node.js compatible with the project and install locked dependencies once from the repository root. The app itself does not need Node.js. The companion accepts **public data only**. The commands below use PowerShell.

```powershell
npm ci
npm ci --prefix contracts --ignore-scripts
npm run test:pq
node --import tsx contracts/test.mjs
Get-Content -Raw public-key.json | node --import tsx scripts/pq-packet.mjs
Get-Content -Raw packet.json | node --import tsx scripts/pq-packet.mjs
Get-Content -Raw frames.txt | node --import tsx scripts/pq-packet.mjs
```

* Supply one QR frame per line in any order, exactly once. The checksum detects framing errors. The companion also verifies the signature and reconstructs the transfer from calldata.
* The default chain is 196. For 1952, specify `--testnet` after the companion filename. A mismatched transfer is rejected. Public key JSON yields the constructor arguments (chain ID, algorithm 0 or 1, fingerprint). Check all three against the offline device. Existing V1 accounts are checked against the frozen runtime and immutable offsets in legacy-runtime.json. V1 creation code is no longer generated.
* A test packet yields a read-only `eth_call` for the verifier. A transfer yields a human-readable review plus the target, zero outer value and calldata. Independently verify the review, chain, deployed code and current nonce before any submission. A separate fee payer would need to sign an outer transaction. The offline signer never broadcasts.
* For an **optional online simulation** run `node --import tsx contracts/test.mjs --testnet --mainnet` on a connected development machine. It generates disposable test material, calls read-only RPC methods with temporary code and balance overrides, and checks the two precompiles and valid transfers. The account must reject a different chain, incorrect nonce, changed recipient, changed amount and altered signature. No wallet or persistent account is used.

To test an update with the browser harness, extract the verified previous GitHub APK's `assets/public` web files into a temporary directory. Set `XKEY_PREVIOUS_WEB` to this directory and `PLAYWRIGHT_PREVIEW=1` after building. Run `npx playwright test tests/smoke/pq.spec.js --workers=1 --trace=off`. The upgrade case creates disposable wallets, loads the new build on the same origin and compares wallet storage before and after PQ use. Native Android security still needs device testing.

## Wire format

| Scheme | Precompile | Input bytes with empty FIPS context |
| --- | --- | --- |
| ML-DSA-65 | `0x786c617965720000000000000000000000000100` | public key (1952), signature (3309), digest (32) |
| SLH-DSA-SHA2-128s | `0x786c617965720000000000000000000000000101` | public key (32), digest (32), signature (7856) |

The contract accepts a successful static call returning exactly one 32-byte word equal to 1. The signed digest binds the xKey operation domain, chain ID, contract, algorithm, key fingerprint, recipient, amount, nonce and deadline. See [protocol.ts](../src/features/pq/protocol.ts), [XKeyAccount.sol](./XKeyAccount.sol), the [X Layer release](https://github.com/okx/xlayer-reth/releases/tag/v0.0.8.2) and the upstream [ML-DSA](https://github.com/okx/optimism/blob/ebaff34266fd161d3ea0c546b60b626e8cd9edb4/rust/alloy-op-evm/src/xlayer_ml_dsa.rs) and [SLH-DSA](https://github.com/okx/optimism/blob/ebaff34266fd161d3ea0c546b60b626e8cd9edb4/rust/alloy-op-evm/src/xlayer_slh_dsa.rs) implementations.
