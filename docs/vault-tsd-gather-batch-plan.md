# Plan: sign a group of "Gather TSD to address #0" payments in one approval

Status: **built as Vault 1.0.7 and fully cleared by the reviewer against the exact APK on 2026-12-19; not yet distributed.** The two fixed fee limits are 0.02 TXC per payment and 0.4 TXC per group. Bobby’s installed Pixel/offline-checklist confirmation remains the distribution gate. Implementation notes: `docs/offline-signing-handoff.md`. Plan written 2026-12-18 for the owner, the independent reviewer and the HME Wallet team. Vault source at the time of writing was 1.0.6.

It answers HME Wallet's request `docs/Vault-TSD-Gather-Batch-Request-2026-12-15.md` (HME Wallet commit `f924db9e`).

## The problem

NectarPay gives every sale its own TXC receiving address, starting at address #1, and keeps address #0 reserved as the main address. That is by design and stays. The result is TSD spread over many addresses (39 in the owner's example, 400 TSD each), while HME Wallet sends TSD only from address #0.

HME Wallet can already move each balance back to #0, and Vault 1.0.6 already signs those payments, but only one at a time: 39 addresses means 39 rounds of scan, review, sign and scan back.

A TSD transfer is tied to the one address that sends it, so the number of transactions cannot shrink. The number of approvals can.

## What changes for the owner

1. HME Wallet shows one rotating code for a group of gather payments.
2. Vault's Sign screen (TXC selected) shows one list: address number, TSD amount and fee per line, plus totals, under the sentence "All of these go to your own address #0."
3. The owner scrolls the list, ticks one box and approves once.
4. Vault shows one rotating reply code. HME Wallet checks and sends the payments.

With 20 per group, 39 addresses take 2 rounds instead of 39.

## Request (wallet to Vault)

```json
{
  "format": "hm-tsd-gather-batch",
  "v": 1,
  "coin": "TXC",
  "fp": "<8 hex characters>",
  "items": ["<PSBT base64>", "..."]
}
```

- Exactly these five fields; anything else is refused.
- 1 to 20 items, and at most 32,768 characters in total (the same ceiling as the EVM batch sweep). Whichever limit is hit first applies.
- Each item is the same single gather payment HME Wallet builds today.

## Rules Vault enforces

Every item first passes the existing single-payment review unchanged (`parsePsbt`, `reviewPsbt`: SIGHASH_ALL only, unsigned only, full previous transaction for every input, every input proven to be this seed's address, fee-rate ceiling of 5,000 base units per virtual byte, one zero-value data output).

On top of that, the whole group is refused if any of these fails:

1. TXC must be the selected network, and every input of every item belongs to the one seed named by `fp`.
2. Input 0 is on `m/44'/696969'/0'/0/i` with `i` from 1 to 999 (the holder). Holder inputs come first and are all the same address. Any remaining inputs are on `m/44'/696969'/0'/0/0` only.
3. Exactly two outputs: a canonical Omni Simple Send of property 39 (TSD) with an amount above zero, then this seed's own address #0, proven by Vault's own derivation of `m/44'/696969'/0'/0/0`. No third output, no other destination.
4. At most 10 inputs per item.
5. No coin is spent twice across the group, and no holder address appears twice.
6. The group is approved and signed as a whole or not at all; signing is bound to the exact bytes reviewed, as for every other payment.

There is no "external destination" confirmation because an external destination is impossible under rule 3.

## Review screen

- Heading: "Gather TSD to your address #0", the seed name and the full #0 address.
- One row per item: `#i`, the holder address, the TSD amount, the TXC fee.
- Totals: TSD moved, TXC moved, total TXC fee.
- The existing "scroll to the end of the list first" gate, then one checkbox and one "Sign all N" button.
- The existing near-ceiling fee warning, shown once if any item triggers it.

## Reply (Vault to wallet)

```json
{
  "format": "hm-tsd-signed-batch",
  "v": 1,
  "requestHash": "<SHA-256 of the exact request text received, hex>",
  "items": [{ "txid": "<64 hex>", "tx": "<signed transaction, base64>" }]
}
```

Same order as the request, shown as rotating 240-character parts like every other signed reply. The wallet must still recompute each transaction ID itself and compare every signed item with its own unsigned copy before sending anything.

## Answers to HME Wallet's three questions

1. **Group size:** 20 items and 32,768 characters, not 10 items and 64 KB. Measured with a stand-in payment: about 700 characters per item when the holder's own coin pays the fee, and about 1,550 when a fee coin from a 10-way split is attached. So 20 items is roughly 14,000 to 31,000 characters, or about 23 to 52 parts at the wallet's 600-character part size.
2. **Transaction ID:** Vault includes it for display; the wallet computes its own and never trusts Vault's.
3. **Field names:** accepted, with two changes in the reply: add `requestHash`, and carry the signed transaction as base64 in `tx` instead of hex (about a third fewer parts to scan back).

## Two things for HME Wallet to look at

- **The 10,000-unit minimum.** The wallet requires the output to #0 to be at least 10,000 base units of TXC. NectarPay sale addresses hold exactly 10,000 (0.0001 TXC), so the holder's own coin can never pay the fee and every item needs a fee coin from #0 plus the "prepare fee coins" step. If the TXC network accepts a smaller output, lowering this number removes the fee coins, the prepare step and more than half of the scanning. Not verified from here whether the network allows it.
- **Fee-coin splits.** Each item carries a full copy of the transaction that created its fee coin. Splitting #0 into 10 coins per preparation payment keeps items near 1,550 characters; a 25-way split pushes them past 2,200.

## What Vault cannot check offline

- **Balances.** Vault shows the TSD amount written in each payment. If an address holds less, that one transfer simply does not happen on the network; nothing is lost.
- **Which input counts as the sender.** HME Wallet states that TEXITcoin takes the token sender from the first input. Vault cannot confirm network rules offline, and this was not verified independently for this plan. If it were wrong, the worst case is that #0 sends TSD to itself. Under rule 3 nothing can leave the owner's own addresses either way.
- **Whether the fee is sensible for today's network.** The fixed ceiling still applies to every item.

The only money an incorrect or hostile request could cost is fees. Under these rules the theoretical maximum is about 1.5 TXC for a full group (20 items, 10 inputs each, just under the ceiling), and each item is refused at the ceiling as today.

## Reviewer's answers (rev 63, 2026-12-18)

The reviewer agreed the plan. These answers replace the suggestions in the questions below.

1. Fixed fee ceiling: yes, per item **and** for the whole group. Both are to be set from measured TXC fees with tenfold headroom, not the guessed 0.001 TXC. The figures are not chosen yet.
2. Inputs per item: five is enough, ten is acceptable. The bound stays at ten unless HME Wallet confirms no holder needs more than five.
3. No shared previous-transaction table in version 1; every item stays an ordinary payment.

Two points only the live test can settle, before HME Wallet turns the feature on:

- Whether TEXITcoin takes the token sender from the first input. If the rule were value-based and the address 0 fee coin is larger than the holder coin, address 0 would send TSD to itself: no loss, but nothing gathered and the fee spent. The two-address test answers this in one transaction.
- Whether the 10,000-unit minimum is the network dust threshold; check before removing the fee-coin step.

## Open questions for the reviewer

1. Should a gather item also have a fixed fee ceiling in TXC (suggested: 0.001 TXC per item), on top of the rate ceiling?
2. Is 10 inputs per item the right bound?
3. Optional size saving: let the request carry each previous transaction once in a shared table that Vault re-attaches before review (each is still checked against its transaction ID). It roughly halves the scan when fee coins share a parent. Left out of version 1 to keep every item an ordinary payment.

## Build steps on the Vault side (after approval of this plan)

1. `src/lib/signer/tsd-gather.ts`: parse the request, run the rules above over the existing review, sign, build the reply. One seed derivation shared across the group.
2. Tests beside it, one per rule, plus: a 20-item group signs and each signed item matches its unsigned copy; a 21st item, an oversize text, an unknown field, a wrong network, a third output, a non-TSD property, a second seed, a repeated coin and a repeated holder are each refused; a changed request cannot reuse an approval.
3. Sign screen: route the new format, show the review list with the existing scroll gate, show the reply at 240-character parts.
4. Supported-transactions screen, owner's guide, format notes and the signer rules file.
5. Version 1.0.7, auditor write-up with the commit ID.

## Reviewer clearance (rev 65, 2026-12-19)

The reviewer cleared the pairing capability change at `4cb96b36e450b362bbd6e346f21cb6a672edb1ae`. His note reports 774 tests, TypeScript, whole-repository ESLint, Prettier and build passing at that revision. He checked HME Wallet’s parser: unknown capabilities are dropped, so existing wallets safely ignore `tsd-gather` until it is recognised. Keys, paths and derivation are unchanged; the pairing remains public-only. A 1.0.7 phone must pair again.

At rev 65 this was source clearance, not APK clearance; the fixed fee limits were still unset. The measured figures, exact-APK build and full binary clearance below supersede that release state.

## Reviewer's fee figures (written note, 2026-12-19, Vault at `e7b0b949`)

The reviewer measured eight real gathers to address #0 on the public explorer: 369 to 371 bytes, 373 base units each. He set `perItem` to 2,000,000 base units (0.02 TXC), equal to the rate ceiling on a gather-sized payment, and `group` to 40,000,000 base units (0.4 TXC). These replace the earlier "tenfold headroom" wording and match HME Wallet's figures. Vault now enforces both; steps 1 and 2 below are done.

Still to show him, neither a code change: a measured 20-payment scan with its frame count from a Wallet-made request, and how the #0-to-#0 fee-split payment (up to 46 own outputs) reads on the ordinary review screen on a phone. His full exact-build clearance explicitly makes both non-blocking for Vault distribution.

## Full exact-build clearance (2026-12-19)

The reviewer directly inspected the APK from source `30293ff2431510678773c97429562fc41a99618a`, run `50513657406` / artifact `17320515307`. He verified SHA-256 `0f3b6b805b59078372e4b4345bec1cb86e0ef83648660f935aff141344623afe`, 9,005,656 bytes, the established signing certificate, package `money.honest.seedvault`, version 1.0.7 / versionCode 26101945, minSdk 28 / targetSdk 36, no network permission, and the bundled gather signer, reply, fee limits and `tsd-gather` capability. This replaces his earlier clearance that had accepted recorded artifact verification without downloading the binary.

Distribution still requires Bobby’s installed Pixel version/hash/certificate and offline-checklist confirmation. The APK pointer and displayed digest move together in the change that publishes the download. Wallet activation remains separate: the joint two-holder test precedes its capability rename, publication and member enablement.

## Release order

1. DONE: HME Wallet supplied gather-fee figures; Vault set both fixed limits and the reviewer checked them.
2. DONE: the gated build from `30293ff` produced run `50513657406`; the exact ZIP/run went to the reviewer first, and he directly verified and cleared the APK.
3. OPEN: Bobby installs this exact APK and confirms its version, fingerprints and offline checklist. Only then replace the public APK pointer and displayed digest together and publish.
4. OPEN: joint two-holder test first; then HME Wallet renames its capability to `tsd-gather`, publishes/enables it and proceeds to the full gather. The realistic-group scan/frame count and fee-split phone review remain non-blocking follow-ups.

No change is needed in NectarPay.
