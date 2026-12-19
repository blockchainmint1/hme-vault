# Offline signing — online-wallet integration

Vault signs offline and returns signed raw transactions by QR; the online wallet builds and broadcasts. It never sends seeds or private keys.

## Bitcoin-family PSBT (BIP-174)

The user selects TXC, ISK, BTC, LTC or DOGE before scanning. PSBT does **not** contain a chain ID: never infer a network from the fingerprint or coin-0 path. A valid Bitcoin transaction may also be valid on a fork; the offline device cannot prove network origin.

| Network | Coin type | P2PKH | P2SH | Bech32 | Address purposes |
| --- | --- | --- | --- | --- | --- |
| TXC | 696969 | 0x42 | 0x41 | txc | 44, 49, 84 |
| ISK | 969696 | 0x2d | 0x2c | isk | 44, 49, 84 |
| BTC | 0 | 0x00 | 0x05 | bc | 44, 49, 84 |
| LTC | 2 | 0x30 | 0x32 | ltc | 44, 49, 84 |
| DOGE | 3 | 0x1e | 0x16 | none | 44 only |

- Paths must be `m/<purpose>'/<coin>'/<account>'/<0 or 1>/<index>`. Account/index up to 1,000,000. Coin-0 paths remain accepted as legacy TXC **only when TXC is explicitly selected**; BTC selection treats coin 0 as BTC. Other coin/path mismatches are rejected.
- Each input requires `bip32Derivation` (real master fingerprint, path, matching pubkey), and the previous output. Legacy requires the **full nonWitnessUtxo** with matching previous transaction hash. Segwit permits witnessUtxo; wrapped segwit needs redeemScript. If both previous-output forms are present they must agree.
- Only unsigned inputs and SIGHASH_ALL are accepted. No multisig, Taproot, MWEB, Dogecoin segwit or partially signed PSBTs in this release.
- Change should carry matching output bip32Derivation; otherwise it is shown as a payment, never silently hidden.
- All outputs, change and known input values determine the displayed fee. Input values for segwit are supplied by the online wallet; this phone cannot query the chain.
- TXC/ISK Omni Simple Send property 39 displays TSD amounts; unknown Simple Send properties display raw units. TXC also supports the strictly bounded TSD Send To Many contract below. Only one zero-value supported data output is accepted: either one Omni packet or one validated THORChain swap memo. All other data outputs are blocked, not merely warned about.
- The existing conservative fee cap is explicitly 5,000 base units/vB on all Bitcoin-family networks (not 5,000 coins). Review checks a lower bound on fee rate using the maximum supported signed size; finalization checks the exact rate. No QR field or online quote can raise this cap. This is a safety ceiling, not a recommended network fee, and can reject legitimate DOGE fees.
- Signing requires the same PSBT bytes and keys that passed review and signs a private clone. Failed signing never leaves the reviewed PSBT partially signed. No signed QR is returned on rejection.
- Mainnet networks only. BTC/LTC/DOGE tests cover a signed raw transaction for every supported address purpose; real chain broadcast/payment tests still require the online wallet.

### TXC TSD Send To Many — October 25, 2026

Vault accepts **TXC only**, version 0/type 7/property 39 (TSD), 1–7 recipients, in one zero-value canonical OP_RETURN. The payload is `"omni" | version u16 BE | type u16 BE | property u32 BE | count u8 | (vout u8, amount u64 BE) × count`. Its size is `13 + 9n` bytes including the four-byte Omni marker (76 bytes at seven recipients). Use a direct push for 1–6, OP_PUSHDATA1 for seven; no trailing or extra pushes. Every amount must be positive and the total must not exceed signed-64-bit maximum. Duplicate indices and out-of-range/data/verified-change/zero-value targets are rejected.

Recipients are mapped by **actual transaction output index**, not order in a filtered address list or Simple Send's last-output convention. Vault shows the exact address and TSD amount for every mapping, plus total TSD, coin outputs, network fee and verified change. The existing input/path/script/fingerprint, SIGHASH_ALL, approval binding and review/final fee checks remain. ISK type 7, other properties, multiple OP_RETURN packets and arbitrary Omni commands remain blocked.

The supplied public dummy fixture is retained under `src/lib/signer/fixtures` and must never be broadcast. It sends 100 TSD to each of seven recipients (700 total), pays 10,000 base units of TXC per reference output and a 1,000-base-unit fee. **The actual fixture has 0.99929000 TXC change, not the accompanying README's 0.98929000.** Signed output matches the supplied hex exactly, txid `aa960bfea77fc0984529693d29b1b90f9e951ce06af5812f8fe443da239f22fb`, 518 vB. No live transaction has been broadcast.

Source review: TEXITcoin.org snapshot `8efb7361`, `src/routes/build.tsx` section 5b, plus the [public TXC Send To Many patch](https://core.honest.money/patches/send-to-many.patch). The patch confirms version/type/property/count/vout/amount layout and actual-vout destination mapping; site examples have inconsistent output placement but explicit indices remove that ambiguity. The node patch permits broader packets; Vault deliberately narrows acceptance to the readable contract above. Site documentation claims activation at block 364,100 on v0.26.1+, but neither the site nor this dummy fixture proves any live node runs that code or confirms token balances/activation. ISK activation has not been established, so it is not enabled.

For 35 recipients the wallet can prepare five independent seven-recipient requests, each requiring separate review and signature. Previous-change chaining and unconfirmed broadcast policy are the online wallet/node's responsibility and remain unverified; Vault does not automatically authorize a batch. Independent audit, gated APK rebuild, real-device QR round-trip and TXC node/regtest validation are required before real funds.

## EVM transfers

QR is a strict JSON intent (`format: "hm-evm-tx"`, `v: 1`). No RPC, gas estimation, message signing, approvals, arbitrary calldata, contract deployment, access lists, blobs or EIP-7702 authorizations. Vault builds ERC-20 `transfer(address,uint256)` calldata locally. This cannot prove a token contract actually behaves like an ERC-20.

Example native transfer (test addresses; never use these as live payment details):

```json
{
  "format": "hm-evm-tx", "v": 1, "kind": "native-transfer",
  "fp": "73c5da0a", "path": "m/44'/60'/0'/0/0",
  "chainId": 1,
  "from": "0x9858effd232b4033e47d90003d41ec34ecaeda94",
  "to": "0x1111111111111111111111111111111111111111",
  "value": "1000000000000000000", "nonce": 7, "gas": "21000",
  "type": "eip1559", "maxFeePerGas": "30000000000", "maxPriorityFeePerGas": "1000000000"
}
```

- ERC-20: replace `kind` with `erc20-transfer`, omit `value`, add `token` (contract address) and `amount` (integer raw token units). `to` is the recipient, not the contract. No token decimals/symbol are accepted from the online wallet; review shows contract and raw units.
- Legacy type uses `type: "legacy"` plus `gasPrice`, and omits the EIP-1559 fee fields. All fees, gas, amounts are canonical unsigned decimal strings; sender must match the fingerprint and full EVM path. Supported EVM path: `m/44'/60'/<account>'/0/<index>`, each account/index up to 999999.
- Native transfer value and ERC-20 amount must be positive. Zero recipient/sender/contract addresses are rejected. Nonce up to 2^32-1; gas 21,000 to 100,000,000; chain ID positive safe integer. JSON max 8192 characters; unknown fields rejected.
- Chain ID is signed, including custom EVM IDs (so ZCU can use its actual ID without an online lookup). Known Ethereum, Optimism, BNB, Polygon, Base, Arbitrum, Avalanche and Sepolia show their local names/18-decimal native currency. Unlisted chains show the ID plus **raw native base units**, not guessed decimals or symbols.
- Gas fee shown is `gas * gasPrice` or `gas * maxFeePerGas`; it is a gas ceiling, not a guarantee of total fees. L2 data fees and other chain-specific charges may apply. Vault cannot check balance, nonce, gas sufficiency or contract behavior offline. Ordinary native and ERC-20 transfers on Ethereum, BNB Chain and Base are refused above the frozen ceiling of 0.02 ETH, 0.02 BNB or 0.002 ETH respectively. Bulk payments add a bounded per-recipient allowance as detailed below; other chains retain the 5% warning without a hard cap.
- Every EVM address field accepts lowercase or a correct EIP-55 mixed-case checksum. A mixed-case address with a bad checksum is refused rather than silently normalized. The same rule applies to swap request fields and EVM payout destinations.
- Returned EVM signed hex includes `0x`; Bitcoin-family signed hex does not. The online wallet knows the selected network and broadcasts there. Displayed EVM transaction ID is Keccak-256 of the signed bytes.

### Disperse bulk native payments — November 16, 2026

`kind: "native-disperse"` permits only `disperseEther(address[],uint256[])` on the pinned contract `0xD152f549545093347A162Dce210e7293f1452150`, on Ethereum `1`, BNB Chain `56` and Base `8453`. It carries `recipients`, `values` and a `value` exactly equal to their sum; 1–50 unique nonzero recipients are accepted, with no sender or contract self-payment and no supplied calldata. Vault rebuilds the calldata locally and requires scrolling through every recipient and amount before confirmation.

**Own-address labels (owner decision, 24 Nov 2026).** On review, Vault derives the named seed's public-only Ethereum branch `m/44'/60'/0'/0/i` for `i = 0…999` and labels each recipient either **"Your own address #i"** or, in red, **"Not one of your addresses"**. A summary above the list reads "N of M recipients are your own addresses", followed by a red "K recipients are someone else. Only continue if you meant to pay them." when any are not. Labels are display-only: foreign recipients are still allowed (bulk payments to other people remain a feature), and there is no request field or flag that can hide or change them. Addresses beyond index 999, on other accounts, or from other seeds show as strangers.

Release-time `eth_getCode` checks on 2026-11-17 returned 1,780 bytes on each chain. Pinned Keccak-256 code hashes: Ethereum and BNB Chain `0x65660051e320731a70b9ddcd5ec9fd4f565cf85e2f6caf0eb71589fb544b9996`; Base `0xc0a38c227d2c70248fc51ed0dd3a72df3adf5b41494c7f3cc19c16c38523244d`. BNB's official endpoint and PublicNode agreed; Base's official endpoint and PublicNode agreed; Ethereum was checked through PublicNode. A follow-up fetched Ethereum through PublicNode and Base through its official endpoint, removed the final 43-byte CBOR metadata suffix beginning with `a165627a7a72305820`, and obtained identical 1,737-byte executable code on both chains, Keccak-256 `0xab5361a2ceb73b9f4ae4dc31c9079082571483cbd6115cc3010aa93963634d6b`. BNB's full code matches Ethereum, so its stripped code also matches. These are release evidence, not an offline runtime check. The review warns: if any recipient cannot receive, the whole payment fails and nothing is sent.

For `native-disperse`, the maximum-fee ceiling is the ordinary chain ceiling **plus** a per-recipient allowance: Ethereum `0.02 ETH + 0.0005 ETH × recipients`, BNB Chain `0.02 BNB + 0.0005 BNB × recipients`, and Base `0.002 ETH + 0.00005 ETH × recipients`. Thus one recipient allows 0.0205 ETH/BNB on Ethereum/BNB or 0.00205 ETH on Base; fifty allow 0.045 ETH/BNB or 0.0045 ETH on Base. The online wallet must compute `gas × maxFeePerGas` (or `gasPrice` for legacy), show the applicable Vault limit before displaying the QR, and split into smaller batches when necessary. It must never reduce gas below its safe estimate merely to fit the ceiling, because an out-of-gas batch reverts and loses the fee.

## THORChain swaps — November 2, 2026

Vault now signs THORChain swaps offline for **BTC, LTC and DOGE sources (PSBT)** and for **Ethereum, Base and BNB Chain sources (EVM JSON)**. Nothing is fetched: every router, token address and decimal count the Vault needs is frozen in `src/lib/signer/thor.ts`, and any value outside those tables is refused.

**Owner decisions this build enforces:** one trade only — the memo must end `/1/1`, and streaming memos such as `/1/0` are refused; **no affiliate or aggregator tag is ever accepted**; the owner compares the THORChain deposit address against the online wallet by eye; short payout names (`ETH.USDC`) are allowed from UTXO sources with an explicit warning; maximum network fee per swap is **0.02 ETH on Ethereum, 0.002 ETH on Base, 0.02 BNB on BNB Chain**.

### Memo grammar

`<action>:<asset>:<destination>:<minimum>/1/1` — exactly four colon-separated fields, at most 80 bytes, printable ASCII only. Actions `=`, `SWAP`, `s`. The minimum must be a positive whole number in 1e8 units of the payout asset. A fifth field of any kind (affiliate, aggregator, streaming count) is refused with a message naming the reason. Payout assets are the pinned set: `BTC.BTC`, `LTC.LTC`, `DOGE.DOGE`, `ETH.ETH`, `BASE.ETH`, `BSC.BNB`, and the five pinned ERC-20 pools below. The destination must be a valid address on the payout asset's own chain (BTC/LTC/DOGE through their network parameters, EVM through checksummed `0x` form), so a memo can never pay out to a chain it does not belong to.

Pinned routers: Ethereum `1` → `0xD37BbE5744D730a1d98d8DC97c42F0Ca46aD7146`; Base `8453` → `0x00dc6100103BC402d490aEE3F9a5560cBd91f1d4`; BNB Chain `56` → `0xb30ec53f98ff5947ede720d32ac2da7e52a5f56b`. Pinned tokens: Ethereum USDC `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` (6), Ethereum USDT `0xdAC17F958D2ee523a2206206994597C13D831ec7` (6), Base USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` (6), BNB USDC `0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d` (18), BNB USDT `0x55d398326f99059fF775485246999027B3197955` (18). Terse single-letter codes (`b`, `l`, `d`, `e`, `f`, `s`) and short token names are accepted only as a UTXO-source memo field, never as an EVM source.

### UTXO sources (BTC, LTC, DOGE)

The payment must have the swap memo as the **last** output, a positive **first** output (the THORChain deposit), and at most one change output between them. Change must be verifiable as the owner's own **and** must pay the address of input 0, because that is where THORChain refunds. The memo asset must differ from the coin being spent. Every pre-existing rule still applies unchanged: input fingerprint/path/script verification, SIGHASH_ALL only, unsigned inputs only, the frozen per-coin fee cap checked before approval and again after finalization, and signing bound to the reviewed bytes and keys.

Review shows the amount leaving, the payout asset and minimum, the payout address, the deposit address and the refund address, and states plainly that the deposit address cannot be verified offline. It also warns when the payout address is not one this Vault controls.

### EVM sources (`hm-thor-swap` v1)

A strict JSON request of at most 8,192 characters with `format: "hm-thor-swap"`, `v: 1`, the seed fingerprint and full EVM path, `action` of `evm-deposit`, `approval` or `approval-reset`, a `quote` and a `transaction`. Unknown fields, unknown chains, unpinned routers and unpinned source assets are refused.

**The supplied calldata is never trusted.** Vault rebuilds the call from the quote — `depositWithExpiry(vault, asset, amount, memo, expiry)` to the pinned router for a deposit, or `approve(router, amount)` / `approve(router, 0)` on the pinned token contract for an allowance — and refuses to display or sign unless the result matches the request's `to`, `value` and `data` byte for byte. The quote must also agree with the memo on payout address, payout minimum and payout asset, and the expiry must be in the future and no more than one hour ahead. Sender, fingerprint and path must match a stored seed.

### What Vault still cannot verify

A swap payout minimum is only required to be positive — Vault has no pinned table of THORChain's own minimum payouts, so an unreasonably small minimum is shown, not blocked. The deposit (inbound) address is fresh from a live pool and cannot be checked offline; the owner's eye is the control. Pool state, balances, halted chains and eventual delivery are all outside the Vault. `quote.rawIn`, `amountIn` and `expectedOut` are checked as well-formed quantities and against the rebuilt calldata, not against a live price.

**Not released.** Swap signing is in the web preview only: it is not in any APK, and no swap has been broadcast. Before real funds: independent audit of this code, HME Wallet switching its memos to `/1/1` (and dropping affiliate tags), and three tiny funded tests — one BTC→ETH, one ERC-20 deposit with an allowance reset first, and one refused streaming-memo payment.

## QR transport

Raw base64/hex PSBT or EVM JSON. Long values use content-labelled `HMQR2:<8-hex label>:<n>/<total>:<chunk>` (600 characters per frame, ~700 ms cycling). Read both HMQR2 and legacy HMQR; reject conflicting parts. See `src/lib/signer/qr-parts.ts` for bounds. Vault returns signed raw transaction bytes, not a JSON response wrapper.

### Webcam-friendly full pairing — October 25, 2026

The full watch-only pairing QR now uses **240-character chunks**, **1,000 ms per frame**, and a **280 px** display instead of 600-character chunks at 700 ms and 240 px. Every displayed QR has a four-module quiet zone. The complete JSON and all public receiving data remain identical; only transport density and timing change. Pause/previous/next controls remain available. Individual addresses remain static.

Readers must collect numbered HMQR2 chunks in any order with repeats and concatenate exactly before parsing JSON; do not assume 600 characters per chunk. Verify the content label over the assembled text independent of chunk size. Vault's collector now handles 240–2,000-character chunk sizes (default writer 600), including transfers whose combined text is shorter than 600. The 3 MiB assembled-text bound, conflicting-part rejection and legacy HMQR reading remain. The bounded part-count ceiling becomes 13,108 to accommodate the existing maximum at 240 characters. FNV-1a labels detect accidental mixing/damage, not malicious authentication.

Backup and payment transfers retain their 600-character/700 ms defaults. Real webcam focus, Nectar.Pay and existing HME Wallet scanning still need partner/device checks; software decoding alone does not establish physical webcam performance. A gated APK rebuild and independent audit remain necessary before phone release.

## Watch-only pairing

`hmvault: 1` remains backward-compatible; additional keys are optional to old readers:

```json
{
  "hmvault": 1, "fp": "73c5da0a",
  "txc": { "84": "xpub…", "49": "xpub…", "44": "xpub…" },
  "isk": { "84": "xpub…", "49": "xpub…", "44": "xpub…" },
  "btc": { "84": "xpub…", "49": "xpub…", "44": "xpub…" },
  "ltc": { "84": "xpub…", "49": "xpub…", "44": "xpub…" },
  "doge": { "44": "xpub…" },
  "bch": { "44": "xpub…" },
  "dash": { "44": "xpub…" },
  "tron": { "44": "xpub…" },
  "sol": { "address": "<base58 raw ed25519 public key>", "path": "m/44'/501'/0'/0'" },
  "evm": { "address": "0x…", "path": "m/44'/60'/0'/0/0", "xpub": "xpub…" }
}
```

BIP-32 account keys use standard **xpub version bytes on all coins** at `m/<purpose>'/<coin>'/0'`; apply the selected chain's address encoding when deriving `/0/i` and `/1/i`. Solana instead exports a fixed public address/path, not an xpub. No xprv is exported. These watch-only keys cannot spend, but reveal wallet history and should be shared privately.

`evm.xpub` is the public account key at **`m/44'/60'/0'`**, with standard BIP-32 public version `0x0488b21e`. It is an additive field: the existing `evm.address` and `evm.path` still describe address #0. Old readers may ignore `xpub`; no pairing version or QR framing change is required. The seed's optional passphrase applies to this key just as it does to every other pairing key.

Nectar.Pay derives relative `m/0/n` from this EVM account xpub, starting at **n = 1** (never sale address #0). Convert each compressed child public key to uncompressed form, take Keccak-256 of the 64-byte X/Y coordinates (without the `0x04` prefix), and use the last 20 bytes as the EVM address. This supplies fresh receiving addresses for ETH and EVM networks such as Base, BSC and ZCU without network access or spending keys in Vault. Nectar.Pay reports that presence of this field enables ETH linking automatically; merchant-side linking still needs an integration test.

Privacy warning: an account xpub reveals all non-hardened receiving addresses. Never share a child private key with an xpub recipient: BIP-32 non-hardened derivation can expose the account private key when both are known. Vault's pairing QR contains public keys only; seed words, passphrases and private keys are not included.

### Dedicated Nectar.Pay pairing QR — removed November 17, 2026

The seed screen previously showed a second, EVM-only **Pair with Nectar.Pay** QR beside the full
wallet QR. The owner removed it: the full wallet QR already carries every network Nectar.Pay needs,
so a second code only added confusion. Vault now shows one pairing QR.

`nectarPairingPayload` and its tests were deleted with the QR. The full pairing JSON is unchanged —
the same `fp`, `evm.xpub` and every other field are still delivered by the full QR, and Nectar.Pay
must read them from there.

## Before real funds

### Nectar.Pay requested network coverage — October 22, 2026

The owner requires the Nectar.Pay integration handoff to cover **EVM, BTC, LTC, DOGE, BCH, TXC, ISK, ZCU, DASH, TRON and Solana**. All eleven categories now have receiving data; merchant integration, phone verification and spending support are not implied.

| Requested network | Current full pairing field | Public account path | Nectar.Pay receiving convention / status |
| --- | --- | --- | --- |
| EVM (ETH, Base, BSC and other EVM networks) | `evm.xpub` | `m/44'/60'/0'` | Derive `/0/n`, n starts at 1; EVM address encoding. Export implemented; partner scan/link check pending. |
| BTC | `btc["84"]` | `m/84'/0'/0'` | Native SegWit P2WPKH. Export implemented; Nectar.Pay reports using this field. |
| LTC | `ltc["84"]` | `m/84'/2'/0'` | Native SegWit P2WPKH with Litecoin encoding. Export implemented; Nectar.Pay reports using this field. |
| DOGE | `doge["44"]` | `m/44'/3'/0'` | Legacy P2PKH with Dogecoin encoding. Export implemented; Nectar.Pay reports using this field. |
| BCH | `bch["44"]` | `m/44'/145'/0'` | Public account export implemented. Derive P2PKH hash160 and encode as mainnet CashAddr (`bitcoincash:`) in Nectar.Pay. Merchant address verification pending; BCH signing is not supported by Vault. |
| TXC | `txc["44"]` | `m/44'/696969'/0'` | Legacy P2PKH using TXC network bytes, also used for TSD. Export implemented; Nectar.Pay reports using this field. |
| ISK | `isk["44"]` | `m/44'/969696'/0'` | Legacy P2PKH using ISK network bytes. Export implemented; Nectar.Pay's ISK field/address convention still needs confirmation. |
| ZCU | `evm.xpub` (no separate `zcu` field) | `m/44'/60'/0'` | Same EVM account derivation; Nectar.Pay must identify ZCU's actual network/chain configuration independently. No chain ID is supplied by pairing. |
| DASH | `dash["44"]` | `m/44'/5'/0'` | Public account export implemented. Mainnet P2PKH Base58Check version `0x4c` (76). Merchant address verification pending; DASH signing is not supported by Vault. |
| TRON | `tron["44"]` | `m/44'/195'/0'` | Standard public xpub; derive `/0/n`, apply TRON Base58Check encoding. Merchant recognition/index policy pending; no TRON signing. |
| Solana | `sol.address`, `sol.path` | `m/44'/501'/0'/0'` | One fixed receiving address: Base58 of raw 32-byte SLIP-0010 ed25519 public key. No public derivation of further accounts; no Solana signing. |

For implemented Bitcoin-family account keys, derive relative `/0/n` receiving children and apply the chosen chain's address encoding. The original Nectar.Pay request explicitly confirms n starts at 1 for EVM; confirm the starting index and reserved address #0 policy on each other chain rather than assuming it. All exported account keys use standard `xpub` public version bytes `0x0488b21e`, not network-specific extended-key prefixes. The master fingerprint and optional seed passphrase must remain consistent across all keys.

**Which QR to scan:** the **full wallet QR** is the only pairing QR Vault shows. It carries all
eleven requested network categories, including the additive BCH, DASH and TRON public account
fields, the Solana public address/path and `evm.xpub`. ZCU uses `evm.xpub`, not a duplicate ZCU key.
Nectar.Pay must accept plain JSON and multi-part HMQR2. APK rebuilding, independent review and
merchant-device testing remain pending.

**Partner integration contract:** Nectar.Pay should read additive `bch["44"]` and `dash["44"]` account fields at the exact paths above, with standard xpub public versions. Existing full-pairing fields and version remain unchanged. Confirm receiving address encodings and sale indexes against independent references before use. The
dedicated EVM-only Nectar.Pay QR was removed on November 17, 2026; the full wallet QR is the only
pairing handoff. Any future service-specific QR must filter this same payload rather than derive
keys separately.

### TRON and Solana receiving contract

Nectar.Pay must read `tron["44"]` and `sol` from the full QR, the only pairing QR Vault shows. TRON uses standard xpub version `0x0488b21e` and public children `/0/n`. Convert compressed secp256k1 children to uncompressed X/Y, Keccak-256 the 64 bytes without the `0x04` prefix, take the last 20 bytes, prefix `0x41`, and Base58Check encode with the double-SHA-256 checksum. Confirm sale starting indexes independently; EVM's n=1 policy does not automatically apply to TRON.

Solana uses `m/44'/501'/0'/0'`, a common Phantom recovery-phrase path; other wallet paths differ. The seed passphrase applies to both curves. `fp` remains the existing secp256k1 master fingerprint and is a pairing identifier, not a Solana master fingerprint. Solana SLIP-0010 is hardened-only and cannot derive children from public keys. Nectar.Pay must accept one fixed receiving address, or agree a future finite address-list export; never request private keys, derive `/0/n` from this address, or pretend an ed25519 xpub exists. Only raw 32-byte public address and path are exported, no chain code or private material. Token-account discovery/creation (SPL, TRC-20) and merchant tracking belong to Nectar.Pay; token integration is not established by this export.

Public dummy vectors (`abandon` × 11 + `about`; never receive real funds): TRON `/0/0` = `TUEZSdKsoDHQMeZwihtdoBiN46zxhGWYdH`, `/0/1` = `TSeJkUh4Qv67VNFwY8LaAxERygNdy6NQZK`. Solana at the path above = `HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk` (empty passphrase), or `nfPtm3Bu5wtxSWRN4wxP9C6knv8UR3dUQ8uy3ykUMfi` (literal dummy passphrase `Nectar dummy passphrase`). Independent Python HMAC/ed25519 derivation agrees with both Solana fixtures.

References: [TRON wallet guide](https://developers.tron.network/docs/wallet-developer-guide), [TRON encoding](https://developers.tron.network/docs/account), [SLIP-0010](https://github.com/satoshilabs/slips/blob/master/slip-0010.md), [Phantom paths](https://help.phantom.com/hc/en-us/articles/12988493966227-Which-derivation-paths-does-Phantom-use).

Dummy reference addresses (mnemonic `abandon` × 11 + `about`, empty passphrase; never receive real funds here):

| Network | Relative child | Reference P2PKH address |
| --- | --- | --- |
| BCH | `/0/1` | `18Cp2ivkLHyJwHMm9NzDRBh6Gi7m4MC2we` |
| BCH | `/0/2` | `15Ax9BJRJ4TABF85UsPpz9QvuBpiJhCfsw` |
| DASH | `/0/1` | `XbctnEsgWTn5j1co3emZynemxSFPqkLRKZ` |
| DASH | `/0/2` | `XdD2biTJ3saZtcR6ravwJ9bvmkvmDq49Xg` |

BCH reference addresses above use legacy Base58Check version 0 solely for hash160 comparison. Nectar.Pay should display the equivalent mainnet CashAddr and verify it maps to the same P2PKH hash; Vault exports an account xpub, not a BCH address encoder. DASH references use mainnet version 76. Tests pin both account xpubs and these addresses and check passphrase-dependent public child derivation.

**Acceptance before release:** verify each of the eleven requested network entries with Nectar.Pay, including first/next sale addresses (Solana is fixed), passphrase handling, real-phone QR collection and existing HME Wallet compatibility. Receiving-key export alone does not mean Vault can sign BCH, DASH, TRON or Solana transactions; none is currently supported. ZCU spending uses the existing chain-bound EVM intent, with the actual chain ID and readable offline review. No internet, balances, broadcasting or online merchant features are added to Vault. Independent audit and the gated APK workflow remain required.

THORChain swap signing now exists in Vault and enforces the memo, payout asset and address, minimum, refund ownership and rebuilt-calldata checks above. The online wallet still owns everything an offline phone cannot see: it must build the swap with the deposit output first and change back to the first input, must use a single-trade `/1/1` memo with no affiliate tag, must supply a fresh expiry and a live inbound address, and must broadcast and monitor delivery. HME Wallet's current builder emits `/1/0` memos with an affiliate tag and must be changed before its swap QRs can be signed here. An offline phone cannot independently verify a live quote, vault address, halted chain or eventual delivery. Do not fix a failed swap by bypassing fee checks or treating the memo as an ordinary transfer.

Online-wallet implementation, device QR signing/return tests, actual small payment broadcasts on each chain, and independent security review remain required. Unit/browser tests use dummy seeds and do not establish production safety.

## Batch sweep (`sweep-batch`) — added November 17, 2026

Pairing `caps` now includes `"sweep-batch"`. Request: `{"format":"hm-evm-tx","v":1,"kind":"sweep-batch","fp","chainId","destination","items":[…]}`; each item is an ordinary `native-transfer` or `erc20-transfer` without `format`/`v`/`fp`/`chainId` (unknown keys rejected). For ERC-20 items `to` is the destination and `token` is the contract.

Vault rules: chains 1, 56, 8453, 90031273; 1–25 items; paths `m/44'/60'/0'/0/i`, 0 ≤ i ≤ 999, and `from` must equal the derived address; every `to` equals `destination`; destination is never a sender; native gas exactly 21,000, token gas 30,000–200,000; per-item single-payment fee ceilings plus a whole-batch ceiling of 5× (0.1 ETH / 0.1 BNB / 0.01 ETH on Base; Zero Chill has none and shows a warning); per address, nonces consecutive in batch order, each asset once, the native item last. Vault labels the destination "your own address #k" (first 1,000) or external, which needs a second confirmation. All-or-nothing.

Reply: `{"format":"hm-evm-signed-batch","v":1,"intentHash":keccak256(exact UTF-8 request bytes),"signed":[base64 raw tx, …]}` in item order, shown as rotating 240-character QR parts (owner choice; not the auditor's 600). The wallet must still verify every transaction field and reject duplicates; the hash is only a convenience binding.

Wallet-side items from the audit (not Vault work): pause idle lock while a request is pending, refuse native items to contract destinations, reserve/release nonce ranges, align path range to 999, native amount = `balance − Σ token-item fee ceilings − 21000 × maxFee`, broadcast immediately after scan-back.

## TSD gather group (`hm-tsd-gather-batch`) — added December 19, 2026 (Vault 1.0.7, exact APK cleared, not yet distributed)

Answers HME Wallet's request of 2026-12-15 (commit `f924db9e`); plan and reviewer answers in `docs/vault-tsd-gather-batch-plan.md`. Code: `src/lib/signer/tsd-gather.ts`.

Request, inside the usual QR framing, scanned with **TXC** selected: `{"format":"hm-tsd-gather-batch","v":1,"coin":"TXC","fp":"<8 hex>","items":["<PSBT base64>", …]}`. Exactly these five fields; 1–20 items; at most 32,768 characters in total; each item must be base64 (it starts with `cHNidP8`), and no item may repeat.

Vault rules. Each item first passes the ordinary `parsePsbt`/`reviewPsbt` unchanged, against the one seed named by `fp` only. Then, or the whole group is refused:

- every input carries exactly one key derivation, for `fp`, on `m/44'/696969'/0'/0/i` with `i` 0–999, and its previous output must equal the script Vault derives itself for that index;
- input 0 has `i` ≥ 1 (the holder); the holder's inputs come first and are all one address; any later inputs are address 0 only; at most 10 inputs;
- exactly two outputs: a zero-value canonical Omni Simple Send of property 39 with an amount above zero, then Vault's own derivation of `m/44'/696969'/0'/0/0` with a value above zero;
- no outpoint twice and no holder twice across the group.

Fixed fee limits (`TSD_GATHER_FEE_LIMITS`), on top of the 5,000 base units/vB ceiling on each item: **2,000,000 base units (0.02 TXC) per payment** and **40,000,000 base units (0.4 TXC) per group**. A fee above either refuses the whole group. The independent reviewer set them on 2026-12-19 from eight real gathers on the public explorer (369–371 bytes, 373 base units each); HME Wallet carries the same figures. A test pins the values and the exact boundary.

Reply: `{"format":"hm-tsd-signed-batch","v":1,"requestHash":"<SHA-256 of the exact UTF-8 request text, lowercase hex>","items":[{"txid":"<64 hex>","tx":"<signed transaction, base64>"}, …]}` in request order, shown as rotating 240-character parts. All items are signed or none is returned. The wallet must still recompute each transaction ID, compare every signed item with its own unsigned copy and verify the signatures before sending anything.

Differences from the wallet's request: 20 items and 32,768 characters (not 10 and 64 KB); no optional third "change" output (the wallet's builder never makes one); `requestHash` added; `tx` is base64 instead of `hex`.

Advertised in pairing (reviewer recommendation, rev 64): the pairing `caps` list now ends with `"tsd-gather"`, so the wallet can offer a group only to a Vault that advertises it; the wallet must add that name to the capabilities it recognises and re-scan pairing after the phone is updated. A 1.0.6 Vault does not advertise it and answers a gather group with "That QR isn't an unsigned payment (PSBT)".

Release state on 2026-12-19: the reviewer directly verified the exact 1.0.7 APK from source `30293ff` / run `50513657406`—checksum, established signing certificate, package and versions, permissions and bundled gather code—and cleared it for distribution on two conditions. Bobby must still confirm the installed Pixel version, APK/certificate fingerprints and offline checklist before the public download pointer and displayed digest move together. Nothing turns on in Wallet yet: the joint two-holder test precedes Wallet's `tsd-gather` capability rename, publication and member enablement. The realistic-group scan/frame count and ordinary #0-to-#0 fee-split phone review remain open but explicitly do not block Vault distribution.
