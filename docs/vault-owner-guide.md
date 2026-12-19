# Vault owner's guide

**What goes where, how to use it, and what you are sharing.**

Last checked against the project source: **19 December 2026**.

Vault is the offline safe in the [Honest Money Ecosystem](https://honest.money). It stores seeds and other secrets on an Android device that stays offline. An online wallet watches balances, prepares payments and broadcasts them; Vault holds the seeds and signs supported requests. Vault itself does not look up balances, prices, payment confirmations or network conditions on the blockchain.

> **Use the offline Android app for real secrets. The website is a demonstration, not a replacement for the phone's protections.**

## Start here: which version do I have?

The installed phone version is shown on its home screen/footer. The website can announce a newer version **before** its downloadable APK is replaced. A website version alone is not proof that your phone or the download has that version.

At this guide's date:

- **1.0.6** is the APK offered by the website. It includes all 19 trading-pocket key families, single private-key export and the related backup-history improvements described below.
- It was put on the website on 17 December 2026 after Bobby confirmed the installed version and offline checklist on the Pixel. The independent reviewer had not yet seen this APK at that point; he verified it the next day (matching checksum, signing certificate and a byte-for-byte rebuild) and found it good. The TXC and ISK wallet-import check is still outstanding.
- **1.0.7** is built and has the reviewer’s full exact-build clearance, but is **not yet distributed**. It adds the one-approval TSD gather group described under Special payment types, with fee limits of 0.02 TXC per payment and 0.4 TXC per group. The reviewer directly verified the APK’s checksum, signing certificate, package, versions, permissions and bundled gather code on 2026-12-19. Bobby’s installed Pixel version/hash/certificate and offline-checklist confirmation is still required before the website download moves; the website still offers 1.0.6. The matching HME Wallet side is not switched on, and a 1.0.6 phone refuses a gather group.
- Reference-wallet TXC/ISK key-import checks have not been reported here; verify an exported key's receiving address in the intended wallet with a disposable seed before using it for real funds. The new key-export section does not exist on a 1.0.5 phone.

## Where to find things

After unlocking, **Seeds**, **Secrets** and **Authenticator** are the main sections.

| I want to… | Go here | What it does |
| --- | --- | --- |
| Add or create a seed | Seeds → add/create seed | Saves it inside the encrypted Vault |
| View or rename a seed | Seeds → tap its name | Opens that seed's details |
| Compare an entered seed with another wallet | Seed details → Addresses & watch-only keys | Shows its first TXC address and exact path |
| Show a public receiving address | Receive → choose seed and network | Shows an address QR; no linking required |
| Pair an online watch-only wallet | Seed details → Addresses & watch-only keys → Show addresses & watch-only QR | Exports public information, not private keys |
| Sign a prepared payment | Sign, above the seed list | Scans, reviews and signs a supported unsigned request |
| Give someone an entire seed | Seed details → Give a copy of this seed | Sends just that seed in encrypted transfer QRs |
| Share keys for a trading pocket | Seeds → Share a trading pocket | Reviews an authenticated service request and seals pocket keys to its recipient |
| Export one address's private key | Seed details → Export one private key **(1.0.6)** | Shows a directly usable private-key QR and saves a record |
| Store a password, note or small file | Secrets | Keeps it inside the same encrypted Vault |
| Generate two-factor codes | Authenticator | Stores setup secrets and generates codes offline |
| Save a backup or copy to another phone | Seeds → Backup | Offers Save file / USB, Send QR and Receive |
| Save a recovery tool that works without Vault | Backup → Save offline unlocker | Saves a standalone HTML recovery page |
| Change the unlock credential or fingerprint setting | Seeds → Settings | Changes access on this phone |
| Prepare an offline device | Website → Setup tutorial | Explains setup before the phone goes offline |

## Unlocking and the offline checklist

Before unlocking on Android, check the offline checklist. Turn off the radios and unsafe connections it calls out. The app is built without network permissions, but the checklist also helps keep the **device** suitable for offline custody.

- Only **SIM** and **NFC** can be permanently ignored.
- Other failed or unknown checks require a temporary owner override; an unknown result is not a confirmed pass.
- A phone with no SIM can pass the mobile-data check; Wi-Fi and Bluetooth still need attention.
- The e-ink device we discussed is the **Onyx Boox Palma**. It is not automatically approved just because it runs Android; practice the checklist, camera and backup flows on the actual device first.

Unlock with the typed password or hidden coin QR configured for this Vault. If the coin has an **extra secret word**, the coin and word together are the credential. Use the hidden/secret QR, not a publicly visible QR: the app accepting a scan does not make its content secret.

Fingerprint is convenience unlock **on that phone**. It does not recover a backup on another phone. Changing the Vault password disables the old fingerprint enrollment; enable it again explicitly if wanted.

Vault locks after inactivity or leaving the app, with limited handling for its own document picker. If Android locks it while opening a backup, unlock again and return to **Backup → Receive**. Only encrypted import data can wait through a lock.

## Seeds and public receiving addresses

Create a new seed or add existing words. A stored seed's optional BIP39 passphrase is different from the **Vault unlock password** and different from a coin's **extra secret word**. Those are three separate things.

New seeds are saved directly into the encrypted Vault. There is no write-it-on-paper instruction or retyping quiz. **Until you make a backup, that seed exists only on this phone.**

To check a manually entered seed, open **Addresses & watch-only keys** and compare the entire first TXC address and printed path with the other wallet. Both wallets must use the same path and seed passphrase. Do not share recovery words merely to compare wallets.

**Receive** shows the fixed first receiving address for the selected seed/network. The dropdown in the seed's address section also shows individual public address QRs. Neither action imports or links your seed anywhere. Receiving to an address does **not** mean Vault can sign every kind of payment on that network.

## Four different things people call “sharing a QR”

These are not interchangeable.

| QR | What is inside | What the receiver gains |
| --- | --- | --- |
| Public address / watch-only pairing | Public address, public account keys and related identifiers | Can receive or watch activity; cannot spend from these public data alone |
| Give a copy of this seed | One seed encrypted under a separate transfer password | Whoever decrypts it has that seed's spending power |
| Share a trading pocket | Pocket private keys encrypted to the requesting session's recipient key, plus public identity/verification information | The intended recipient can decrypt and spend from the shared pocket |
| Export one private key **(1.0.6)** | The private key itself, not an encrypted backup | Anyone who scans or photographs it can spend from that address; see the account-exposure warning below |

Even public pairing information can reveal financial activity. “Public-only” does not mean “no privacy consequences.”

### Give a copy of this seed

1. Open the seed → **Give a copy of this seed**.
2. Type the seed's exact name and confirm with your Vault credential or available fingerprint option.
3. Choose the copy's name and a strong, separate **one-time transfer password**. Keep this password off the screen showing the QRs.
4. Show the encrypted rotating QRs.
5. On the receiving Vault, open **Backup → Receive**, scan every part, choose **Different key or older backup?** and supply the transfer password.
6. Stop displaying the codes when finished.

The transfer includes only this seed, not your other seeds, secrets or private sharing history. The sender keeps a “copy given” date. That is a record, not proof of who scanned or imported it.

Both holders can spend from the seed. Giving a copy cannot be undone by deleting a record or changing your Vault password.

**Hands-off copy:** Vault can hide the recipient's words and block re-sharing/backups for that copy while allowing pairing, receiving and signing. This is an app restriction, **not** a guarantee against a determined phone owner extracting the seed. Hands-off seeds are excluded from the recipient's backups. If that phone is lost, the recipient needs a replacement from the giver.

### Share a trading pocket

1. Begin the link in the supported online service.
2. In Vault, open **Share a trading pocket** and scan/paste the service's request.
3. Check the matching code, service, seed and proposed scope. Use **Show exact paths** when reviewing the derivations.
4. Type the seed's exact name and confirm.
5. Let the requesting service collect every answer QR part, then stop/close the display.

Current SEEDS sharing uses **pocket 1106** and the approved **19 key families**, including XLM, TON and SUI. It does not export recovery words, the master key or the savings branch. Seeds with a BIP39 passphrase are supported; the passphrase is used locally, not put into the answer.

**Private keys are inside the answer, encrypted to the request's recipient.** A recording is not plain private keys, but this is still a sensitive flow: do not livestream it or expose the requesting session's secrets. It is not public watch-only pairing.

Unknown, untrusted or expired requests are refused. Unsupported extra requested paths can be identified without exporting them. Cancel, lock, change seed or expiry cancels the pending answer. A cancellation during record saving can leave a conservative “shared” record even though no answer was displayed.

The seed's **Trading pockets shared** section keeps service, pocket and date. A service holding those keys can spend from that pocket until funds are moved out; the record is not a revocation control.

## Export one private key — new in 1.0.6

This is for handing over **one address's spending key**, not the whole seed.

1. Open the seed → **Export one private key**.
2. Choose the network and enter the exact derivation path.
3. Add a name and notes, such as who receives it and why. Never paste a private key into these fields.
4. Read the warning. For a path with any non-hardened step, tick the account-exposure acknowledgement.
5. Type the seed's exact name and confirm your Vault credential or fingerprint.
6. Tap **Show private key QR**. The address, public key and path appear beneath it. Check the destination wallet derives that same address.
7. Hide it when finished; it also hides after 60 seconds.

Supported choices here are **TXC, ISK, BTC, LTC, DOGE, BCH, DASH, EVM, ZCU and TRON**. This feature does not offer Solana or hands-off seeds. It also does not imply new signing support for those networks.

### Why the default paths look different

Every suggested step ends in an apostrophe (`'`): it is **hardened**. Examples:

- Litecoin: `m/44'/2'/0'/0'/0'` → an `L…` address.
- Dogecoin: `m/44'/3'/0'/0'/0'`.
- EVM: `m/44'/60'/0'/0'/0'`.

These are deliberately different from ordinary pairing/Receive addresses. **Vault's normal Sign flow does not spend from these default hardened export addresses.** To spend there, the recipient needs a compatible wallet using the exported key. Test with a disposable seed before funding it, especially the still-pending TXC/ISK reference-wallet checks.

If you instead enter an ordinary non-hardened address path, its private key **plus a matching watch-only account key** can expose other keys in that account. Do not describe that export as safely limited to one address. Vault requires acknowledgement and marks its record **Whole account exposed**.

### What is logged

**Private keys exported** stores the name, notes, network, path, address, public key and date—not the private key. You can rename/annotate records. Records are capped at 50 per seed; they are not an unlimited audit trail or proof of receipt.

Names/notes refuse private-key-shaped text, including WIF-shaped strings and 64 hexadecimal characters. This can also reject a transaction ID: that is intentional. Keep secrets out of the record.

## Signing a payment

1. The **online wallet** prepares an unsigned payment and displays its QRs.
2. Open **Sign** in Vault and choose the right network. ETH/BNB/ERC-20 requests use **EVM**; do not leave it on TXC.
3. Scan every part. Small transfers show collected-part dots; above 120 parts, Vault uses a progress bar/count and missing-part numbers instead.
4. Review the recipients, amounts, fees and all warnings. For a long recipient list, scroll to the end and tick the confirmation before signing.
5. Confirm and sign. Let the online wallet scan every signed-answer part and broadcast it.

Vault finds the matching seed using the request's fingerprint/path/sender and verifies the derived keys. Selecting a network is not randomly selecting a seed. If the request does not match a stored seed, Vault refuses.

Signing is not broadcasting. The online wallet must check chain state, balances, nonce, quote/allowance conditions and whether the payment was accepted. Vault cannot look these up offline.

### Special payment types

- **TXC TSD send-to-many:** one supported Omni payment with **1–7 unique recipients**. Vault reviews every mapped recipient and amount. The online wallet must actually support preparing this request for a Vault-paired wallet; having Vault support alone will not enable its button.
- **TXC "Gather TSD to address #0" groups (1.0.7, not yet released):** when TSD sits on many of your own TXC receiving addresses (NectarPay gives each sale its own address on purpose), the online wallet can show one rotating code for **1–20 gather payments**. With **TXC** selected, Vault lists each address number, its TSD amount and its fee, with totals, under "All of these go to your own address #0." Scroll to the end, tick the box, approve once and let the wallet scan the one rotating reply. Every payment can only pay this seed's own first TXC address; a different destination, a third output, another token, a repeated address or a repeated coin refuses the whole group. So does a fee above 0.02 TXC on any one payment or above 0.4 TXC for the group; a real gather costs about 0.00000373 TXC. Vault cannot see balances offline: if an address holds less TSD than shown, that one transfer does nothing and its fee is spent. 39 addresses take two rounds instead of 39.
- **EVM Disperse:** one native-coin contract payment to **1–50 unique recipients** on Ethereum, BNB Chain or Base. It is not generic ERC-20 bulk send. Recipient labels indicate whether an address belongs to the seed's checked ordinary EVM address range; external recipients remain allowed with warnings. One recipient failure can revert the whole payment.
- **EVM batch sweep:** **1–25 native/ERC-20 transfers to one destination**, with a complete review. Ethereum, BNB Chain, Base and Zero Chill have explicit batch support. This is multiple signed transactions, not one Disperse call.
- **THORChain swaps:** only the reviewed request formats and pinned policy; single-trade `/1/1` memos, not arbitrary/streaming swaps. Compare the deposit address with the online wallet yourself. Offline signing does not establish that a pool is currently open or a quote is still usable.

Receiving/pairing, ordinary transfers, bulk payments, swaps and trading-pocket export have **different support lists**. An advertised coin or EVM network name does not authorize every transaction type. Unsupported or unclear requests must fail, not be worked around by blind signing.

## Secrets and Authenticator

**Secrets** stores named passwords, notes and small files inside the encrypted Vault. Each file is limited to **256 KiB**. The collection has a **2 MiB JSON-character** limit; that is not a promise that every large backup fits every QR/file transport.

For a computer file, **Secrets → Import → Save computer transfer page** saves a local HTML page. Move it to the computer by USB, use it offline to encrypt the file with a transfer password, and scan its encrypted QRs into Vault. Large transfers can be slow by camera; prefer encrypted files/USB where supported. Do not put plaintext signing material into online tools.

**Authenticator** accepts a setup QR or setup code and generates two-factor codes offline. The phone's clock needs to be correct. Keep its setup secrets backed up; the displayed short-lived code is not a recovery backup.

## Backups: exactly what goes where

| Item | Owner's whole-Vault backup | Give a copy of one seed |
| --- | --- | --- |
| Normal seeds and their BIP39 passphrases | Included | Selected seed only |
| Passwords, notes, files and authenticator setup secrets | Included | Not included |
| “Copy given” date and trading-pocket sharing records | Included | Not included |
| Private-key export names/notes/address/path/public-key records **(1.0.6)** | Included | Not included |
| Separately stored exported private key | Never stored as a record; the backed-up seed can derive it | No separate export record/key |
| Hands-off seeds received from someone else | Excluded | Cannot be re-shared through Vault |
| Fingerprint enrollment | Does not transfer | Does not transfer |

### Save a backup

Open **Backup → Save file / USB → Save backup file / USB**. On Android, choose the USB drive in the document picker if the device mounts it. Vault encrypts the backup using your **current complete unlock credential**, including the extra secret word when configured. There is no new backup password for these current backups.

Save **Backup → Save offline unlocker** alongside it. Keep the recovery credential separate from the backup. Verify a disposable-seed restore on another offline device before relying on this for real funds.

### Restore or copy to another Vault

- QR copy: source **Backup → Send QR → Show encrypted QRs**; recipient **Backup → Receive** scans every part.
- File restore: recipient **Backup → Receive** opens the encrypted backup file.
- Set up the receiving Vault with its own credential first. If the source credential differs, choose **Different key or older backup?** and enter the credential used to encrypt that source backup. Older backups can require their originally chosen backup password.

Imports are **additive**: they do not replace the receiving Vault or its unlock credential. Duplicate seeds/secrets are skipped; existing seed words/names are not overwritten. In 1.0.6, missing seed-copy, pocket-sharing and key-export history is also merged onto an already-present seed.

Copies are independent, **not automatic sync**. Make a fresh backup after additions or important history/notes changes. Changing the phone's password does not change old backup files; old files still need their old credential. Fingerprint alone cannot recover them.

The standalone unlocker opens the encrypted file without Vault. Anything it reveals or downloads after unlocking is plaintext. Use it on a trusted offline device and handle recovered files as secrets.

## When something goes wrong

| What you see | What to check |
| --- | --- |
| “Not an unsigned payment” / wrong-network hint | Pick the intended network; ETH, BNB and ERC-20 requests belong under EVM. Do not force a malformed request through |
| Review shows no Sign option yet | Review the full recipient list and required confirmations; use a current APK for the short-list fix |
| Backup takes you to the lock screen | Unlock and return to Backup → Receive; the selected ciphertext may still be waiting |
| “Choose an encrypted HMVAULT1 backup” | Choose the actual encrypted backup, not the offline unlocker HTML or an empty/wrong file |
| Backup will not decrypt | Use its source credential, extra word and, for older files, original backup password—not necessarily today's phone password |
| Trading link is expired or untrusted | Check the offline phone clock and app version; obtain a fresh request. Do not bypass signature checks |
| A BNB/ETH payment is signed but will not broadcast | Have the online wallet check nonce, funds and chain conditions; offline Vault cannot establish them |
| Exported-key address differs from Receive | Compare exact paths. Hardened export defaults deliberately differ from paired addresses |

## How this guide stays useful

Update this guide whenever feature locations, confirmation steps, sharing scope, backup contents or release status change. Mark unreleased features plainly. Source code and safety tests establish behavior; a feature being present in source does not establish that an APK has passed review or phone tests.

For deeper reference:

- [Project overview](../README.md)
- [Open backup format and recovery details](seed-vault-format.md)
- [Secret-file transfers and backups](secrets-and-backups.md)
- [Coin unlock details](coin-vault-unlock.md)
- [Online-wallet signing handoff](offline-signing-handoff.md)
- [Trading-pocket handoff](branch-access-handoff.md)
- [Security review status](../SECURITY-AUDIT.md)
- [Android build instructions](../ANDROID.md)

Some older handoffs and public supported-transaction descriptions predate newer features. Use the version distinctions and scope here rather than interpreting an old blanket limitation as the current policy. Independent review is required before new releases are published.