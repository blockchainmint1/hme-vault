/**
 * "Peel off one key": derive a single private key at a chosen path and keep a
 * non-secret record of it. Pure helpers only; no storage and no network.
 * The private key itself is never part of a record, a backup or a shared copy.
 */
import { HDKey } from "@scure/bip32";
import { mnemonicToSeed } from "@scure/bip39";
import { base58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { secp256k1 } from "@noble/curves/secp256k1";
import { payments } from "bitcoinjs-lib";
import { getAddress } from "viem";
import { NETWORKS } from "../signer/networks";
import { encodeCashAddrP2PKH } from "./cashaddr";
import { normalizeSeed } from "./format";
import type { SeedEntry } from "./seeds";

/** What peeling needs from a seed; hands-off seeds are refused here, not only on screen. */
export type PeelableSeed = Pick<SeedEntry, "words" | "passphrase" | "handsOff">;

/** secp256k1 networks only. Solana keys use another curve and are not offered. */
export const KEY_COINS = [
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
] as const;
export type KeyCoin = (typeof KEY_COINS)[number];

/**
 * Suggested path per network; the owner may type any valid path. Every default is hardened at
 * every step, so the exported key cannot be combined with a paired account xpub to reach other
 * keys. These addresses are deliberately outside what pairing and Receive show.
 * LTC uses purpose 44 (L… address) by owner decision, 2026-12-16.
 */
export const DEFAULT_KEY_PATH: Record<KeyCoin, string> = {
  TXC: "m/44'/696969'/0'/0'/0'",
  ISK: "m/44'/969696'/0'/0'/0'",
  BTC: "m/84'/0'/0'/0'/0'",
  LTC: "m/44'/2'/0'/0'/0'",
  DOGE: "m/44'/3'/0'/0'/0'",
  BCH: "m/44'/145'/0'/0'/0'",
  DASH: "m/44'/5'/0'/0'/0'",
  EVM: "m/44'/60'/0'/0'/0'",
  ZCU: "m/44'/60'/0'/0'/0'",
  TRON: "m/44'/195'/0'/0'/0'",
};

/** WIF version bytes (compressed keys). EVM and TRON use raw hex instead. */
const WIF: Partial<Record<KeyCoin, number>> = {
  TXC: NETWORKS.TXC.wif,
  ISK: NETWORKS.ISK.wif,
  BTC: NETWORKS.BTC.wif,
  LTC: NETWORKS.LTC.wif,
  DOGE: NETWORKS.DOGE.wif,
  BCH: 0x80,
  DASH: 0xcc,
};

export const MAX_KEY_PATH_DEPTH = 10;
const HARDENED = 0x80000000;

/**
 * Canonical path: `m/44'/60'/0'/0/0`. Accepts `h` for hardened and stray spaces;
 * rejects everything else, including the master key itself and leading zeros.
 */
export function normalizeKeyPath(input: string): string {
  const text = input.replace(/\s+/g, "").replace(/[hH’]/g, "'").replace(/^M/, "m");
  const parts = text.split("/");
  if (parts[0] !== "m" || parts.length < 2 || parts.length > MAX_KEY_PATH_DEPTH + 1)
    throw new Error("Enter a path like m/44'/60'/0'/0/0.");
  for (const part of parts.slice(1)) {
    if (!/^(0|[1-9]\d{0,9})'?$/.test(part) || Number.parseInt(part, 10) >= HARDENED)
      throw new Error("Enter a path like m/44'/60'/0'/0/0.");
  }
  return parts.join("/");
}

/**
 * True when any step is not hardened. Such a key, combined with a watch-only
 * (xpub) key from the same account, reveals every other key in that account.
 */
export function pathHasSoftStep(path: string): boolean {
  return normalizeKeyPath(path)
    .split("/")
    .slice(1)
    .some((p) => !p.endsWith("'"));
}

/**
 * For a standard path (purpose, coin and account all hardened) with a soft step after them,
 * the account number whose keys are all exposed. Null when the path has another shape.
 */
export function softPathAccount(path: string): number | null {
  const parts = normalizeKeyPath(path).split("/").slice(1);
  if (parts.length < 4 || !parts.slice(0, 3).every((p) => p.endsWith("'"))) return null;
  return Number.parseInt(parts[2] ?? "", 10);
}

const B58 = "1-9A-HJ-NP-Za-km-z";
const WIF_LIKE = new RegExp(`(?<![${B58}])[${B58}]{51,52}(?![${B58}])`, "g");
const HEX_KEY_LIKE = /(?<![0-9a-fA-F])[0-9a-fA-F]{64}(?![0-9a-fA-F])/;

/** True when text holds something shaped like a private key: a WIF or 64 hex characters. */
export function looksLikePrivateKey(text: string): boolean {
  if (HEX_KEY_LIKE.test(text)) return true;
  for (const token of text.match(WIF_LIKE) ?? []) {
    if (/^[5KLQTcx]/.test(token)) return true;
    try {
      // Any coin's WIF: version byte + 32-byte key (+ compression flag), valid checksum.
      const n = base58check(sha256).decode(token).length;
      if (n === 33 || n === 34) return true;
    } catch {
      // not a checksummed key
    }
  }
  return false;
}

export const PRIVATE_KEY_IN_NOTE =
  "That looks like a private key. Never paste a private key into the name or notes.";

function assertNoPrivateKey(...texts: (string | undefined)[]): void {
  if (texts.some((t) => t !== undefined && looksLikePrivateKey(t)))
    throw new Error(PRIVATE_KEY_IN_NOTE);
}

export const HANDS_OFF_KEY_EXPORT = "This seed is hands-off; its keys can't be exported.";
export const SOFT_PATH_NOT_ACKNOWLEDGED =
  "This path has a non-hardened step. Tick the box to confirm you understand the risk.";

export interface PeeledKey {
  coin: KeyCoin;
  path: string;
  /** WIF (compressed) for coin networks, 64 hex characters for EVM/TRON. */
  privateKey: string;
  privateKeyFormat: string;
  /** Compressed secp256k1 public key, hex. */
  publicKey: string;
  address: string;
  addressFormat: string;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

function addressFor(coin: KeyCoin, path: string, publicKey: Uint8Array) {
  if (coin === "EVM" || coin === "ZCU" || coin === "TRON") {
    const hash = keccak_256(secp256k1.Point.fromHex(hex(publicKey)).toBytes(false).slice(1));
    if (coin === "TRON")
      return {
        address: base58check(sha256).encode(Uint8Array.of(0x41, ...hash.slice(-20))),
        addressFormat: "TRON",
      };
    return { address: getAddress(`0x${hex(hash.slice(-20))}`), addressFormat: "EVM" };
  }
  if (coin === "BCH")
    return {
      address: encodeCashAddrP2PKH(ripemd160(sha256(publicKey))),
      addressFormat: "CashAddr · P2PKH",
    };
  const network = coin === "DASH" ? { ...NETWORKS.BTC, pubKeyHash: 0x4c } : NETWORKS[coin];
  // Only the SegWit-capable networks follow the path's purpose; the rest are always legacy.
  const segwit = coin === "BTC" || coin === "LTC" || coin === "TXC" || coin === "ISK";
  const purpose = path.split("/")[1];
  let address: string | undefined;
  let addressFormat = "Legacy · P2PKH";
  if (segwit && purpose === "84'") {
    address = payments.p2wpkh({ pubkey: publicKey, network }).address;
    addressFormat = "Native SegWit · P2WPKH";
  } else if (segwit && purpose === "49'") {
    address = payments.p2sh({
      redeem: payments.p2wpkh({ pubkey: publicKey, network }),
      network,
    }).address;
    addressFormat = "Wrapped SegWit · P2SH-P2WPKH";
  } else address = payments.p2pkh({ pubkey: publicKey, network }).address;
  if (!address) throw new Error("Could not derive this address.");
  return { address, addressFormat };
}

/**
 * Derive exactly one private key. The caller shows it and then drops it.
 * Refuses hands-off seeds, and refuses a path with a non-hardened step unless the owner has
 * acknowledged that the whole account is exposed.
 */
export async function peelPrivateKey(
  entry: PeelableSeed,
  coin: KeyCoin,
  pathInput: string,
  options: { acknowledgeSoftPath: boolean } = { acknowledgeSoftPath: false },
): Promise<PeeledKey> {
  if (entry.handsOff === true) throw new Error(HANDS_OFF_KEY_EXPORT);
  if (!KEY_COINS.includes(coin)) throw new Error("Unsupported network.");
  const path = normalizeKeyPath(pathInput);
  if (pathHasSoftStep(path) && options.acknowledgeSoftPath !== true)
    throw new Error(SOFT_PATH_NOT_ACKNOWLEDGED);
  const seed = await mnemonicToSeed(normalizeSeed(entry.words), entry.passphrase ?? "");
  const root = HDKey.fromMasterSeed(seed);
  seed.fill(0);
  const node = root.derive(path);
  root.wipePrivateData();
  try {
    if (!node.privateKey || !node.publicKey) throw new Error("Could not derive this key.");
    const wif = WIF[coin];
    const raw = hex(node.privateKey);
    const privateKey =
      wif === undefined
        ? coin === "TRON"
          ? raw
          : `0x${raw}`
        : base58check(sha256).encode(Uint8Array.of(wif, ...node.privateKey, 0x01));
    return {
      coin,
      path,
      privateKey,
      privateKeyFormat: wif === undefined ? "Raw hex private key" : "WIF · compressed",
      publicKey: hex(node.publicKey),
      ...addressFor(coin, path, node.publicKey),
    };
  } finally {
    node.wipePrivateData();
  }
}

/** Non-secret record that one key left this Vault. Never holds the private key. */
export interface KeyExportRecord {
  id: string;
  coin: KeyCoin;
  path: string;
  address: string;
  publicKey: string;
  /** Unix milliseconds. */
  at: number;
  name: string;
  notes?: string;
  /** Present when the path has a non-hardened step: the whole account is exposed. */
  soft?: true;
}

export const MAX_KEY_EXPORTS = 50;
export const MAX_KEY_EXPORT_NAME = 80;
export const MAX_KEY_EXPORT_NOTES = 500;

/* eslint-disable no-control-regex -- deliberately strips control characters */
const UNSAFE =
  /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

/* eslint-enable no-control-regex */

function cleanText(value: string, max: number, keepNewlines: boolean): string {
  const stripped = value.normalize("NFC").replace(UNSAFE, "");
  return (keepNewlines ? stripped.replace(/[^\S\n]+/g, " ") : stripped.replace(/\s+/g, " "))
    .trim()
    .slice(0, max);
}

const bad = () => new Error("Invalid seed in backup.");

/** Validate and tidy a record from memory or from a backup. */
export function cleanKeyExport(x: unknown): KeyExportRecord {
  if (!x || typeof x !== "object") throw bad();
  const r = x as Record<string, unknown>;
  if (
    typeof r["id"] !== "string" ||
    !r["id"] ||
    typeof r["coin"] !== "string" ||
    !(KEY_COINS as readonly string[]).includes(r["coin"]) ||
    typeof r["path"] !== "string" ||
    typeof r["address"] !== "string" ||
    !/^[\x21-\x7e]{1,120}$/.test(r["address"]) ||
    typeof r["publicKey"] !== "string" ||
    !/^0[23][0-9a-f]{64}$/.test(r["publicKey"]) ||
    !Number.isFinite(r["at"]) ||
    typeof r["name"] !== "string" ||
    (r["notes"] !== undefined && typeof r["notes"] !== "string")
  )
    throw bad();
  let path: string;
  try {
    path = normalizeKeyPath(r["path"]);
  } catch {
    throw bad();
  }
  const coin = r["coin"] as KeyCoin;
  const notes = cleanText((r["notes"] as string | undefined) ?? "", MAX_KEY_EXPORT_NOTES, true);
  return {
    id: r["id"].slice(0, 64),
    coin,
    path,
    address: r["address"],
    publicKey: r["publicKey"],
    at: r["at"] as number,
    name: cleanText(r["name"], MAX_KEY_EXPORT_NAME, false) || `${coin} ${path}`,
    ...(notes ? { notes } : {}),
    // Always recomputed from the path, so a crafted backup can't hide or fake it.
    ...(pathHasSoftStep(path) ? { soft: true as const } : {}),
  };
}

/** Add a record to one seed; keeps the newest records only. */
export function recordKeyExport(
  seeds: SeedEntry[],
  seedId: string,
  record: KeyExportRecord,
): SeedEntry[] {
  assertNoPrivateKey(record.name, record.notes);
  const entry = cleanKeyExport(record);
  return seeds.map((s) =>
    s.id === seedId
      ? { ...s, keyExports: [...(s.keyExports ?? []), entry].slice(-MAX_KEY_EXPORTS) }
      : s,
  );
}

/** Change only a record's name and notes; what was exported can't be rewritten. */
export function annotateKeyExport(
  seeds: SeedEntry[],
  seedId: string,
  recordId: string,
  name: string,
  notes: string,
): SeedEntry[] {
  assertNoPrivateKey(name, notes);
  return seeds.map((s) =>
    s.id === seedId && s.keyExports
      ? {
          ...s,
          keyExports: s.keyExports.map((k) => {
            if (k.id !== recordId) return k;
            const { notes: _old, ...rest } = k;
            return cleanKeyExport({ ...rest, name, ...(notes.trim() ? { notes } : {}) });
          }),
        }
      : s,
  );
}
