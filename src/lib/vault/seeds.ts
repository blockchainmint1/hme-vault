/** Pure seed-vault helpers: payload shape, merge, lockout, key info. No storage, no network. */
import { HDKey } from "@scure/bip32";
import { HDKey as Ed25519HDKey } from "micro-key-producer/slip10.js";
import { base58, base58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { encodeCashAddrP2PKH } from "./cashaddr";
import {
  mnemonicToSeed,
  mnemonicToSeedSync,
  generateMnemonic,
  validateMnemonic,
} from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { secp256k1 } from "@noble/curves/secp256k1";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { payments } from "bitcoinjs-lib";
import { getAddress } from "viem";
import { NETWORKS } from "../signer/networks";
import { lockText, normalizeSeed } from "./format";
import { mergeSecrets, validateSecret, MAX_VAULT_CHARS, type SecretEntry } from "./secrets";
import { cleanKeyExport, MAX_KEY_EXPORTS, type KeyExportRecord } from "./key-export";

export interface SeedEntry {
  id: string;
  name: string;
  words: string;
  passphrase?: string;
  fingerprint: string;
  createdAt: number;
  /** When a copy of this seed was last given away (ms). Lives in the locked vault only. */
  sharedAt?: number;
  /**
   * Received as a hands-off copy: this app never shows the words, exports them in a backup,
   * or gives another copy. An app-level restriction only; the receiver's own credential
   * still decrypts the open HMVAULT1 format.
   */
  handsOff?: true;
  /**
   * Trading pockets whose keys this Vault showed to a service. Not secret, but it
   * lives in the locked vault only and is never put in a shared copy.
   */
  pocketShares?: PocketShare[];
  /**
   * Single private keys this Vault showed as a QR (network, path, address, public
   * key, owner's name and notes). Never the private key. Lives in the locked vault
   * and the owner's backups only; never put in a shared copy.
   */
  keyExports?: KeyExportRecord[];
}

/** One record of a pocket shown to a service. `at` is Unix milliseconds. */
export interface PocketShare {
  service: string;
  pocket: number;
  at: number;
}

export const MAX_POCKET_SHARES = 50;
const MAX_SHARE_SERVICE = 60;

function cleanShare(x: unknown): PocketShare {
  if (!x || typeof x !== "object") throw new Error("Invalid seed in backup.");
  const r = x as Record<string, unknown>;
  if (
    typeof r["service"] !== "string" ||
    !Number.isInteger(r["pocket"]) ||
    (r["pocket"] as number) < 0 ||
    (r["pocket"] as number) >= 0x80000000 ||
    !Number.isFinite(r["at"])
  )
    throw new Error("Invalid seed in backup.");
  return {
    service: cleanSeedName(r["service"]).slice(0, MAX_SHARE_SERVICE),
    pocket: r["pocket"] as number,
    at: r["at"] as number,
  };
}

/** Remember that a pocket was shown to a service; keeps the newest records only. */
export function recordPocketShare(seeds: SeedEntry[], id: string, share: PocketShare): SeedEntry[] {
  const entry = cleanShare(share);
  return seeds.map((s) =>
    s.id === id
      ? { ...s, pocketShares: [...(s.pocketShares ?? []), entry].slice(-MAX_POCKET_SHARES) }
      : s,
  );
}

export interface VaultPayload {
  v: 1;
  kind: "hm-seed-vault";
  seeds: SeedEntry[];
  secrets: SecretEntry[];
}

export const emptyVault = (): VaultPayload => ({
  v: 1,
  kind: "hm-seed-vault",
  seeds: [],
  secrets: [],
});

/**
 * Single-seed transfer: an ordinary HMVAULT1 vault payload holding exactly one seed
 * (allowlisted fields only) and no secrets, so any existing import path reads it additively.
 */
export function singleSeedTransferPayload(
  seed: SeedEntry,
  copyName?: string,
  handsOff = false,
): VaultPayload {
  if (seed.handsOff) throw new Error("This seed was received hands-off and can't be shared.");
  const entry: SeedEntry = {
    id: seed.id,
    name: copyName?.trim() ? cleanSeedName(copyName) : seed.name,
    words: seed.words,
    fingerprint: seed.fingerprint,
    createdAt: seed.createdAt,
  };
  if (seed.passphrase) entry.passphrase = seed.passphrase;
  if (handsOff) entry.handsOff = true;
  return { ...emptyVault(), seeds: [entry], secrets: [] };
}

/** Hands-off seeds may be viewed, exported or re-shared by this app? */
export const canRevealSeed = (seed: Pick<SeedEntry, "handsOff">) => seed.handsOff !== true;

/** App-level import guard only; the open format remains independently recoverable. */
export function assertImportAllowed(payload: Pick<VaultPayload, "seeds">, native: boolean): void {
  if (!native && payload.seeds.some((seed) => seed.handsOff === true))
    throw new Error("Hands-off copies can only be received in the phone app.");
}

/** Backups and device transfers leave out hands-off seeds. */
export function exportablePayload(payload: Pick<VaultPayload, "seeds" | "secrets">): VaultPayload {
  return { ...emptyVault(), seeds: payload.seeds.filter(canRevealSeed), secrets: payload.secrets };
}

/** Six random BIP39 words for a transfer password that is easy to read aloud. */
export function generateTransferPassphrase(): string {
  const out: string[] = [];
  const buf = new Uint32Array(1);
  while (out.length < 6) {
    crypto.getRandomValues(buf);
    // Rejection sampling avoids modulo bias over the 2048-word list.
    if (buf[0] >= Math.floor(2 ** 32 / 2048) * 2048) continue;
    out.push(wordlist[buf[0] % 2048]);
  }
  return out.join(" ");
}

/** Record that a copy was given away, without changing anything else. */
export function markSeedShared(seeds: SeedEntry[], id: string, now: number): SeedEntry[] {
  return seeds.map((s) => (s.id === id ? { ...s, sharedAt: now } : s));
}

/** Remind for additions, not reads, renames or deletions. */
export function hasNewVaultEntries(
  previous: Pick<VaultPayload, "seeds" | "secrets">,
  next: Pick<VaultPayload, "seeds" | "secrets">,
): boolean {
  const seedIds = new Set(previous.seeds.map((s) => s.id));
  const secretIds = new Set(previous.secrets.map((s) => s.id));
  return (
    next.seeds.some((s) => !seedIds.has(s.id)) || next.secrets.some((s) => !secretIds.has(s.id))
  );
}

/** Backups use the current Vault credential, never a separate backup password. */
export async function encryptVaultBackup(
  payload: VaultPayload,
  vaultCredential: string,
): Promise<string> {
  const text = JSON.stringify(payload);
  if (text.length > MAX_VAULT_CHARS)
    throw new Error("Vault is too large. Use a smaller collection.");
  return lockText(text, vaultCredential);
}

/** Offline copying is additive: never overwrite or delete the receiver's entries. */
export function mergeVaultBackup(existing: VaultPayload, incoming: VaultPayload) {
  const seeds = mergeSeeds(existing.seeds, incoming.seeds);
  const secrets = mergeSecrets(existing.secrets, incoming.secrets);
  return {
    payload: { ...emptyVault(), seeds: seeds.seeds, secrets: secrets.secrets },
    addedSeeds: seeds.added,
    addedSecrets: secrets.added,
    skipped: seeds.skipped + secrets.skipped,
  };
}

export function parsePayload(text: string): VaultPayload {
  if (text.length > MAX_VAULT_CHARS)
    throw new Error("Vault is too large. Use a smaller collection.");
  const j = JSON.parse(text) as Partial<VaultPayload>;
  if (
    j?.v !== 1 ||
    j.kind !== "hm-seed-vault" ||
    !Array.isArray(j.seeds) ||
    (j.secrets !== undefined && !Array.isArray(j.secrets))
  )
    throw new Error("That isn't a supported Vault backup.");
  const seeds: SeedEntry[] = [];
  for (const s of j.seeds) {
    if (
      !s ||
      typeof s.id !== "string" ||
      typeof s.name !== "string" ||
      typeof s.words !== "string" ||
      !isValidSeed(s.words) ||
      !Number.isFinite(s.createdAt) ||
      (s.passphrase !== undefined && typeof s.passphrase !== "string") ||
      (s.sharedAt !== undefined && !Number.isFinite(s.sharedAt)) ||
      (s.handsOff !== undefined && s.handsOff !== true) ||
      (s.pocketShares !== undefined && !Array.isArray(s.pocketShares)) ||
      (s.keyExports !== undefined && !Array.isArray(s.keyExports))
    )
      throw new Error("Invalid seed in backup.");
    const words = normalizeSeed(s.words);
    const passphrase = s.passphrase || undefined;
    const pocketShares = (s.pocketShares ?? []).map(cleanShare).slice(-MAX_POCKET_SHARES);
    const keyExports = (s.keyExports ?? []).map(cleanKeyExport).slice(-MAX_KEY_EXPORTS);
    // Never trust a stored fingerprint: a crafted backup could disguise a look-alike seed.
    const entry: SeedEntry = {
      id: s.id.slice(0, 64),
      name: cleanSeedName(s.name),
      words,
      ...(passphrase ? { passphrase } : {}),
      fingerprint: seedFingerprint(words, passphrase ?? ""),
      createdAt: s.createdAt,
      ...(s.sharedAt !== undefined ? { sharedAt: s.sharedAt } : {}),
      ...(s.handsOff === true ? { handsOff: true as const } : {}),
      ...(pocketShares.length ? { pocketShares } : {}),
      ...(keyExports.length ? { keyExports } : {}),
    };
    if (seeds.some((e) => sameSeed(e, entry))) continue;
    seeds.push(entry);
  }
  return { v: 1, kind: "hm-seed-vault", seeds, secrets: (j.secrets ?? []).map(validateSecret) };
}

export const MAX_SEED_NAME = 80;
/** Strip control/invisible characters and cap length so names can't impersonate others. */
export function cleanSeedName(name: string): string {
  const clean = name
    .normalize("NFC")
    // eslint-disable-next-line no-control-regex -- deliberately strips control characters from names
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_SEED_NAME);
  return clean || "Imported seed";
}

export function seedFingerprint(words: string, passphrase = ""): string {
  return HDKey.fromMasterSeed(mnemonicToSeedSync(normalizeSeed(words), passphrase))
    .fingerprint.toString(16)
    .padStart(8, "0");
}

export function isValidSeed(words: string): boolean {
  return validateMnemonic(normalizeSeed(words), wordlist);
}

export function newSeedWords(count: 12 | 24): string {
  return generateMnemonic(wordlist, count === 24 ? 256 : 128);
}

const sameSeed = (a: SeedEntry, b: SeedEntry) =>
  normalizeSeed(a.words) === normalizeSeed(b.words) &&
  (a.passphrase ?? "") === (b.passphrase ?? "");

/**
 * A backup of a seed this vault already holds adds only its sharing history:
 * copy-given date, pocket shares and key-export records. Existing records win,
 * and the seed's words, name and hands-off setting are never touched.
 */
export function mergeSharingRecords(mine: SeedEntry, theirs: SeedEntry): SeedEntry {
  const out: SeedEntry = { ...mine };
  if (theirs.sharedAt !== undefined && theirs.sharedAt > (mine.sharedAt ?? -Infinity))
    out.sharedAt = theirs.sharedAt;
  const shareKey = (p: PocketShare) => `${p.pocket}|${p.at}|${p.service}`;
  const shares = new Map((mine.pocketShares ?? []).map((p) => [shareKey(p), p]));
  for (const p of theirs.pocketShares ?? [])
    if (!shares.has(shareKey(p))) shares.set(shareKey(p), p);
  if (shares.size)
    out.pocketShares = [...shares.values()].sort((a, b) => a.at - b.at).slice(-MAX_POCKET_SHARES);
  const keys = new Map((mine.keyExports ?? []).map((k) => [k.id, k]));
  for (const k of theirs.keyExports ?? []) if (!keys.has(k.id)) keys.set(k.id, k);
  if (keys.size)
    out.keyExports = [...keys.values()].sort((a, b) => a.at - b.at).slice(-MAX_KEY_EXPORTS);
  return out;
}

/**
 * Merge restored seeds in; a seed with the same words + passphrase is skipped,
 * keeping only any sharing history the backup has that this vault lacks.
 */
export function mergeSeeds(
  existing: SeedEntry[],
  incoming: SeedEntry[],
): { seeds: SeedEntry[]; added: number; skipped: number } {
  const out = [...existing];
  let added = 0;
  let skipped = 0;
  for (const s of incoming) {
    const at = out.findIndex((e) => sameSeed(e, s));
    if (at >= 0) {
      out[at] = mergeSharingRecords(out[at]!, s);
      skipped++;
    } else {
      out.push(out.some((e) => e.id === s.id) ? { ...s, id: crypto.randomUUID() } : s);
      added++;
    }
  }
  return { seeds: out, added, skipped };
}

/** Free attempts before waits start, then 30s doubling up to 1 hour. */
export const FREE_ATTEMPTS = 10;
export function lockoutMs(failures: number): number {
  if (failures < FREE_ATTEMPTS) return 0;
  return Math.min(30_000 * 2 ** (failures - FREE_ATTEMPTS), 3_600_000);
}

export const IDLE_LOCK_MS = 2 * 60_000;
export const REVEAL_HIDE_MS = 60_000;
export function shouldAutoLock(lastActivity: number, now: number): boolean {
  return now - lastActivity >= IDLE_LOCK_MS;
}

/**
 * Backgrounding locks immediately, except while a file picker Vault itself
 * opened (open/save backup) is showing, and only within the idle limit.
 * `pickerOpenedAt` is null when no Vault-launched picker is open.
 */
export function shouldLockOnHide(pickerOpenedAt: number | null, now: number): boolean {
  return pickerOpenedAt === null || now - pickerOpenedAt >= IDLE_LOCK_MS;
}

export interface SeedKeys {
  fingerprint: string;
  txcXpub: string;
  txcAddress: string;
  evmAddress: string;
}

export const TXC_ACCOUNT_PATH = "m/44'/696969'/0'";
export const TXC_ADDRESS_PATH = `${TXC_ACCOUNT_PATH}/0/0`;
export const EVM_PATH = "m/44'/60'/0'/0/0";
export const SOLANA_PATH = "m/44'/501'/0'/0'";

export async function deriveKeys(words: string, passphrase = ""): Promise<SeedKeys> {
  const root = HDKey.fromMasterSeed(await mnemonicToSeed(normalizeSeed(words), passphrase));
  const fingerprint = root.fingerprint.toString(16).padStart(8, "0");
  const txc = root.derive(TXC_ACCOUNT_PATH);
  const txcKey = root.derive(TXC_ADDRESS_PATH);
  if (!txcKey.publicKey) throw new Error("Could not derive TXC public key.");
  const txcAddress = payments.p2pkh({ pubkey: txcKey.publicKey, network: NETWORKS.TXC }).address;
  if (!txcAddress) throw new Error("Could not derive TXC address.");
  const evm = root.derive(EVM_PATH);
  if (!evm.privateKey) throw new Error("Could not derive seed key.");
  const pub = secp256k1.getPublicKey(evm.privateKey, false).slice(1);
  const addr = Array.from(keccak_256(pub).slice(-20), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return { fingerprint, txcXpub: txc.publicExtendedKey, txcAddress, evmAddress: `0x${addr}` };
}

/**
 * Watch-only pairing for the online wallet (JSON, safe to share): master
 * fingerprint plus account xpubs for supported coins, and the EVM address/path.
 * Format: docs/offline-signing-handoff.md.
 */
export async function pairingPayload(words: string, passphrase = ""): Promise<string> {
  const seed = await mnemonicToSeed(normalizeSeed(words), passphrase);
  const root = HDKey.fromMasterSeed(seed);
  // SLIP-0010 ed25519 cannot derive hardened children from a public key.
  // Export only one raw public address, never its private key or chain code.
  const sol = {
    address: base58.encode(Ed25519HDKey.fromMasterSeed(seed).derive(SOLANA_PATH).publicKeyRaw),
    path: SOLANA_PATH,
  };
  seed.fill(0);
  const fp = root.fingerprint.toString(16).padStart(8, "0");
  const acct = (ct: number) => ({
    "84": root.derive(`m/84'/${ct}'/0'`).publicExtendedKey,
    "49": root.derive(`m/49'/${ct}'/0'`).publicExtendedKey,
    "44": root.derive(`m/44'/${ct}'/0'`).publicExtendedKey,
  });
  const evm = await deriveKeys(words, passphrase);
  return JSON.stringify({
    hmvault: 1,
    fp,
    caps: ["native-disperse", "sweep-batch", "tsd-gather"],
    txc: acct(696969),
    isk: acct(969696),
    btc: acct(0),
    ltc: acct(2),
    doge: { "44": root.derive("m/44'/3'/0'").publicExtendedKey },
    bch: { "44": root.derive("m/44'/145'/0'").publicExtendedKey },
    dash: { "44": root.derive("m/44'/5'/0'").publicExtendedKey },
    tron: { "44": root.derive("m/44'/195'/0'").publicExtendedKey },
    sol,
    evm: {
      address: evm.evmAddress,
      path: EVM_PATH,
      xpub: root.derive("m/44'/60'/0'").publicExtendedKey,
    },
  });
}

export const RECEIVE_COINS = [
  "TXC",
  "ISK",
  "BTC",
  "LTC",
  "DOGE",
  "BCH",
  "DASH",
  "EVM",
  "ZCU",
  "TRON",
  "SOL",
] as const;
export type ReceiveCoin = (typeof RECEIVE_COINS)[number];
export interface ReceivingAddress {
  address: string;
  path: string;
  fingerprint: string;
  format: string;
}

/** First receiving address only; public children of the SAME accounts exported for pairing. */
export async function receivingAddress(
  words: string,
  passphrase: string,
  coin: ReceiveCoin,
): Promise<ReceivingAddress> {
  if (!RECEIVE_COINS.includes(coin)) throw new Error("Unsupported receiving network.");
  const pairing = JSON.parse(await pairingPayload(words, passphrase));
  const common = { fingerprint: pairing.fp };
  if (coin === "SOL") return { ...common, ...pairing.sol, format: "Solana · fixed address" };
  if (coin === "EVM" || coin === "ZCU")
    // EIP-55 casing for display only; the pairing payload itself is unchanged.
    return {
      ...common,
      address: getAddress(pairing.evm.address),
      path: pairing.evm.path,
      format: "EVM",
    };
  const purpose = coin === "BTC" || coin === "LTC" ? "84" : "44";
  const coinType = {
    TXC: 696969,
    ISK: 969696,
    BTC: 0,
    LTC: 2,
    DOGE: 3,
    BCH: 145,
    DASH: 5,
    TRON: 195,
  }[coin];
  const account = HDKey.fromExtendedKey(pairing[coin.toLowerCase()][purpose]);
  const publicKey = account.derive("m/0/0").publicKey;
  if (!publicKey) throw new Error("Could not derive receiving public key.");
  const path = `m/${purpose}'/${coinType}'/0'/0/0`;
  if (coin === "TRON") {
    const hash = keccak_256(secp256k1.Point.fromHex(publicKey).toBytes(false).slice(1));
    return {
      ...common,
      path,
      address: base58check(sha256).encode(Uint8Array.of(0x41, ...hash.slice(-20))),
      format: "TRON",
    };
  }
  if (coin === "BCH")
    return {
      ...common,
      path,
      address: encodeCashAddrP2PKH(ripemd160(sha256(publicKey))),
      format: "CashAddr · P2PKH",
    };
  const network = coin === "DASH" ? { ...NETWORKS.BTC, pubKeyHash: 0x4c } : NETWORKS[coin];
  const address =
    purpose === "84"
      ? payments.p2wpkh({ pubkey: publicKey, network }).address
      : payments.p2pkh({ pubkey: publicKey, network }).address;
  if (!address) throw new Error("Could not derive receiving address.");
  return {
    ...common,
    address,
    path,
    format: purpose === "84" ? "Native SegWit · P2WPKH" : "Legacy · P2PKH",
  };
}
