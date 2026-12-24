# Experimental X Layer account and offline signer

Both X Layer mainnet (196) and testnet (1952) support verification. The account is an experimental xKey contract for native OKB. A standard EOA still uses its existing signing scheme. Existing addresses, HD roots, legacy preparation records and wallet backups do not gain spending protection from creating a PQ key.

**Use testnet. The contract and custody design have not been independently audited.** The contract has one immutable signer and no admin, recovery key, key rotation or upgrade path. Loss of the key and its backup can permanently lock funds. Never fund an account before verifying the code, chain, public key fingerprint, algorithm and an independent restore.

## Offline device

1. In **Advanced tools → History & security → X Layer**, select ML-DSA-65 or SLH-DSA-SHA2-128s. Generate and test a new key. The device uses a disposable worker and fresh random key material. It never derives a PQ key from an existing EOA.
2. Save the complete 0x-prefixed fingerprint separately. It is Keccak-256 of the raw public key. Keep the public key JSON for account setup. A test signature uses a fixed message and only checks interoperability. It cannot establish freshness or authenticate a session.
3. Export a separate password-protected **.xkpq** file for every key. Test recovery in a separate offline installation using a trusted copy of the fingerprint, the password and the file. Restore adds a new record. The wallet seed, Shamir shares and ordinary wallet backups cannot restore this key. A full device wipe also removes local PQ records.
4. Optionally sign the exact bytes of your own encrypted V4 **.xKey** backup. Keep its **.xksig** separately. To verify, choose both files and enter the trusted signer fingerprint. The signer checks the V4 structure, both matching descriptors, encrypted envelope and payload hash before signing. Even a newline changes the signature result. A valid signature identifies the file and signer. It cannot confirm the password, contents or most recent backup. The original restore and repair workflow is unchanged.
5. For an existing verified xKey account, obtain its address and current contract nonce on another device. Select the network, enter the contract address, recipient, amount in OKB, nonce and Unix expiry in seconds within one hour. Verify all fields and the clock before signing. Mainnet requires another confirmation. Export the packet as JSON or scan all numbered QR frames. Anyone with the signed packet can submit it before expiry. The signer does not access RPC, check balances, fetch the nonce or broadcast.

The encrypted key records use the existing vault key and AES-256-GCM with separate main and decoy contexts. The portability envelope uses PBKDF2-HMAC-SHA256 (310,000 iterations), AES-256-GCM and a PQ signature over the domain-separated encrypted envelope. The public key is visible in the portable file. Protect backups against disclosure and substitution. A lost password cannot be reset. JavaScript cannot guarantee complete memory erasure.

## Companion and testing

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
* The default chain is 1952. For 196, specify `--mainnet` after the companion filename. A mismatched transfer is rejected. Public key JSON yields the constructor arguments (chain ID, algorithm 0 or 1, fingerprint). Check all three against the offline device. `node --import tsx contracts/test.mjs --bytecode` prints the creation code. Use creation code followed by the ABI-encoded constructor arguments with a separate deployer on testnet. Check deployed code and the getters `keyHash()`, `scheme()` and `nonce()` independently.
* A test packet yields a read-only `eth_call` for the verifier. A transfer yields a human-readable review plus the target, zero outer value and calldata. Independently verify the review, chain, deployed code and current nonce before any submission. A separate fee payer would need to sign an outer transaction. There is no automatic deployer, relay or payment in this repository.
* For an **optional online simulation** run `node --import tsx contracts/test.mjs --testnet --mainnet` on a connected development machine. It generates disposable test material, calls read-only RPC methods with temporary code and balance overrides, and checks the two precompiles and valid transfers. The account must reject a different chain, incorrect nonce, changed recipient, changed amount and altered signature. No wallet or persistent account is used.

To test an update with the browser harness, extract the verified previous GitHub APK's `assets/public` web files into a temporary directory. Set `XKEY_PREVIOUS_WEB` to this directory and `PLAYWRIGHT_PREVIEW=1` after building. Run `npx playwright test tests/smoke/pq.spec.js --workers=1 --trace=off`. The upgrade case creates disposable wallets, loads the new build on the same origin and compares wallet storage before and after PQ use. Native Android security still needs device testing.

## Wire format

| Scheme | Precompile | Input bytes with empty FIPS context |
| --- | --- | --- |
| ML-DSA-65 | `0x786c617965720000000000000000000000000100` | public key (1952), signature (3309), digest (32) |
| SLH-DSA-SHA2-128s | `0x786c617965720000000000000000000000000101` | public key (32), digest (32), signature (7856) |

The contract accepts a successful static call returning exactly one 32-byte word equal to 1. The signed digest binds the xKey operation domain, chain ID, contract, algorithm, key fingerprint, recipient, amount, nonce and deadline. See [protocol.ts](../src/features/pq/protocol.ts), [XKeyAccount.sol](./XKeyAccount.sol), the [X Layer release](https://github.com/okx/xlayer-reth/releases/tag/v0.0.8.2) and the upstream [ML-DSA](https://github.com/okx/optimism/blob/ebaff34266fd161d3ea0c546b60b626e8cd9edb4/rust/alloy-op-evm/src/xlayer_ml_dsa.rs) and [SLH-DSA](https://github.com/okx/optimism/blob/ebaff34266fd161d3ea0c546b60b626e8cd9edb4/rust/alloy-op-evm/src/xlayer_slh_dsa.rs) implementations.
