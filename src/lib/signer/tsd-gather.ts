/**
 * TSD gather groups (`hm-tsd-gather-batch`): many "Gather TSD to address #0" payments from this
 * seed's own TXC receive addresses, approved once. Every item passes the ordinary single-payment
 * review unchanged; the rules here only narrow it further, so no item can pay anything other than
 * the seed's own m/44'/696969'/0'/0/0 address.
 */
import { HDKey } from "@scure/bip32";
import { mnemonicToSeed } from "@scure/bip39";
import { address as baddress, payments, Transaction } from "bitcoinjs-lib";
import { sha256 } from "@noble/hashes/sha2.js";
import type { HDKey as Key } from "@scure/bip32";
import type { Psbt } from "bitcoinjs-lib";
import { NETWORKS } from "./networks";
import {
  decodeOmniSimpleSend,
  formatCoins,
  parsePsbt,
  reviewPsbt,
  signPsbt,
  type SignerSeed,
} from "./psbt";

export const GATHER_FORMAT = "hm-tsd-gather-batch";
export const GATHER_MAX_ITEMS = 20;
export const GATHER_MAX_TEXT = 32_768;
export const GATHER_MAX_INPUTS = 10;
export const GATHER_MAX_INDEX = 999;
/** Omni property 39 is TSD; no other token can be gathered. */
export const GATHER_PROPERTY = 39;
const MAX_OMNI_AMOUNT = (1n << 63n) - 1n;
const BRANCH = "m/44'/696969'/0'/0";
const PATH = /^m\/44'\/696969'\/0'\/0\/(0|[1-9][0-9]{0,2})$/;
const ENVELOPE_KEYS = ["format", "v", "coin", "fp", "items"];

/**
 * Fixed fee ceilings in TXC base units, on top of the per-vbyte ceiling every item already passes.
 * Set by the independent reviewer on 2026-12-19 from eight real gathers on the public explorer
 * (369–371 bytes, 373 base units each): 0.02 TXC per payment, which equals the rate ceiling on a
 * gather-sized payment, and 0.4 TXC per group (twenty payments). HME Wallet carries the same
 * figures. Change them only in a reviewed release; the test beside this file pins the values.
 */
export interface GatherFeeLimits {
  perItem: bigint;
  group: bigint;
}
export const TSD_GATHER_FEE_LIMITS: GatherFeeLimits = {
  perItem: 2_000_000n,
  group: 40_000_000n,
};

export interface GatherRow {
  /** The holder's receive-address number (1–999). */
  index: number;
  from: string;
  tsdLabel: string;
  txcLabel: string;
  feeLabel: string;
  inputs: number;
}
export interface GatherReview {
  /** Exact received text; signing re-validates it and the reply hash covers these bytes. */
  text: string;
  seedName: string;
  /** This seed's own address #0, derived by Vault. */
  destination: string;
  rows: GatherRow[];
  totalTsdLabel: string;
  totalTxcLabel: string;
  totalFeeLabel: string;
  warnings: string[];
}

const fail = (m: string): never => {
  throw new Error(`TSD gather refused: ${m}`);
};
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export function parseGather(text: string): { fp: string; items: string[] } {
  if (text.length > GATHER_MAX_TEXT) fail("the request is too large.");
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text);
  } catch {
    return fail("that isn't a TSD gather QR.");
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) fail("malformed request.");
  const keys = Object.keys(o);
  if (keys.some((k) => !ENVELOPE_KEYS.includes(k))) fail("unknown fields in the request.");
  if (ENVELOPE_KEYS.some((k) => !keys.includes(k))) fail("missing fields in the request.");
  if (o.format !== GATHER_FORMAT || o.v !== 1) fail("not a v1 TSD gather group.");
  if (o.coin !== "TXC") fail("only TXC is supported.");
  if (typeof o.fp !== "string" || !/^[0-9a-fA-F]{8}$/.test(o.fp)) fail("missing seed fingerprint.");
  if (!Array.isArray(o.items) || o.items.length < 1 || o.items.length > GATHER_MAX_ITEMS)
    fail(`a group must have 1–${GATHER_MAX_ITEMS} payments.`);
  const items = o.items as unknown[];
  items.forEach((item, i) => {
    // "cHNidP8" is the PSBT magic in base64; hex or any other encoding is refused.
    if (typeof item !== "string" || !/^cHNidP8[A-Za-z0-9+/]*={0,2}$/.test(item))
      fail(`item ${i + 1} is not a base64 unsigned payment.`);
  });
  if (new Set(items).size !== items.length) fail("the same payment appears twice.");
  return { fp: (o.fp as string).toLowerCase(), items: items as string[] };
}

/** Null when the fees pass; otherwise the reason. */
export function gatherFeeProblem(fees: bigint[], limits: GatherFeeLimits): string | null {
  const over = fees.findIndex((f) => f > limits.perItem);
  if (over >= 0)
    return `item ${over + 1} pays a ${formatCoins(fees[over])} TXC fee, above Vault's limit of ${formatCoins(limits.perItem)} TXC per payment.`;
  const total = fees.reduce((a, b) => a + b, 0n);
  if (total > limits.group)
    return `the total fee of ${formatCoins(total)} TXC is above Vault's limit of ${formatCoins(limits.group)} TXC for one group.`;
  return null;
}

interface Evaluated {
  review: GatherReview;
  signers: { psbt: Psbt; keys: Key[] }[];
}

async function evaluate(text: string, seeds: SignerSeed[], selected: string): Promise<Evaluated> {
  if (selected !== "TXC") fail("choose TXC in the network list, then scan again.");
  const p = parseGather(text);
  let seed: SignerSeed | undefined;
  let root: HDKey | undefined;
  for (const s of seeds) {
    if (s.fingerprint.toLowerCase() !== p.fp) continue;
    const r = HDKey.fromMasterSeed(await mnemonicToSeed(s.words, s.passphrase ?? ""));
    if (r.fingerprint.toString(16).padStart(8, "0") !== p.fp) continue;
    seed = s;
    root = r;
    break;
  }
  if (!seed || !root) return fail("no stored seed matches this fingerprint.");
  // One derivation for the whole group; the map dies with this call.
  const roots = new Map<string, HDKey>([[seed.id, root]]);
  // Vault's own public-only receive branch: ownership is proven here, not taken from the request.
  const branch = HDKey.fromExtendedKey(root.derive(BRANCH).publicExtendedKey);
  const own = new Map<number, { pubkey: string; script: Uint8Array }>();
  const ownAt = (i: number) => {
    let hit = own.get(i);
    if (!hit) {
      const pubkey = branch.deriveChild(i).publicKey;
      const script = pubkey ? payments.p2pkh({ pubkey, network: NETWORKS.TXC }).output : undefined;
      if (!pubkey || !script) return fail("key derivation failed.");
      hit = { pubkey: hex(pubkey), script };
      own.set(i, hit);
    }
    return hit;
  };
  const destScript = ownAt(0).script;
  const destination = baddress.fromOutputScript(destScript, NETWORKS.TXC);
  const address = (i: number) => baddress.fromOutputScript(ownAt(i).script, NETWORKS.TXC);

  const coins = new Set<string>();
  const holders = new Set<number>();
  const signers: Evaluated["signers"] = [];
  const rows: GatherRow[] = [];
  const fees: bigint[] = [];
  let totalTsd = 0n;
  let totalTxc = 0n;
  let nearCap: string | null = null;

  for (let n = 0; n < p.items.length; n++) {
    const label = `item ${n + 1}`;
    let psbt: Psbt;
    let reviewed: Awaited<ReturnType<typeof reviewPsbt>>;
    try {
      // The ordinary single-payment review, unchanged, against this one seed only.
      psbt = parsePsbt(p.items[n], "TXC");
      reviewed = await reviewPsbt(psbt, [seed], "TXC", roots);
    } catch (e) {
      return fail(`${label}: ${(e as Error).message}`);
    }
    if (psbt.inputCount > GATHER_MAX_INPUTS)
      fail(`${label} has more than ${GATHER_MAX_INPUTS} inputs.`);
    let holder = -1;
    let feeCoins = false;
    for (let i = 0; i < psbt.inputCount; i++) {
      const input = psbt.data.inputs[i];
      const txin = psbt.txInputs[i];
      const derivs = input.bip32Derivation ?? [];
      const d = derivs[0];
      if (derivs.length !== 1 || !d || hex(d.masterFingerprint) !== p.fp)
        fail(`${label} input ${i + 1} must name exactly one key of this seed.`);
      const m = PATH.exec(d.path);
      if (!m) fail(`${label} input ${i + 1} is not on ${BRANCH}/0–${GATHER_MAX_INDEX}.`);
      const index = Number((m as RegExpExecArray)[1]);
      const prev = input.nonWitnessUtxo
        ? Transaction.fromBuffer(input.nonWitnessUtxo).outs[txin.index]
        : undefined;
      const mine = ownAt(index);
      if (!prev || hex(prev.script) !== hex(mine.script) || hex(d.pubkey) !== mine.pubkey)
        fail(`${label} input ${i + 1} isn't this seed's address #${index}.`);
      if (i === 0) {
        if (index < 1) fail(`${label} must start with a coin from address #1 or higher.`);
        holder = index;
      } else if (index === 0) {
        feeCoins = true;
      } else if (feeCoins || index !== holder) {
        fail(`${label} mixes addresses: one holder's coins first, then only address #0 coins.`);
      }
      const coin = `${hex(txin.hash)}:${txin.index}`;
      if (coins.has(coin)) fail("the same coin is spent twice.");
      coins.add(coin);
    }
    if (holders.has(holder)) fail(`address #${holder} appears in two payments.`);
    holders.add(holder);

    const outs = psbt.txOutputs;
    if (outs.length !== 2) fail(`${label} must have exactly two outputs.`);
    const send = decodeOmniSimpleSend(outs[0].script);
    if (!send || outs[0].value !== 0n) fail(`${label} must start with one TSD transfer.`);
    const sent = send as { propertyId: number; amount: bigint };
    if (sent.propertyId !== GATHER_PROPERTY) fail(`${label} moves a token other than TSD.`);
    if (sent.amount <= 0n || sent.amount > MAX_OMNI_AMOUNT)
      fail(`${label} has an invalid TSD amount.`);
    if (hex(outs[1].script) !== hex(destScript) || outs[1].value <= 0n)
      fail(`${label} does not pay this seed's own address #0.`);
    const r = reviewed.review;
    if (r.swap || r.token?.symbol !== "TSD") fail(`${label} is not a plain TSD transfer.`);

    nearCap ??= r.warnings.find((w) => w.includes("safety limit")) ?? null;
    fees.push(r.feeSats);
    totalTsd += sent.amount;
    totalTxc += outs[1].value;
    rows.push({
      index: holder,
      from: address(holder),
      tsdLabel: `${formatCoins(sent.amount)} TSD`,
      txcLabel: `${formatCoins(outs[1].value)} TXC`,
      feeLabel: `${formatCoins(r.feeSats)} TXC`,
      inputs: psbt.inputCount,
    });
    signers.push({ psbt, keys: reviewed.keys });
  }
  const feeProblem = gatherFeeProblem(fees, TSD_GATHER_FEE_LIMITS);
  if (feeProblem) fail(feeProblem);

  const warnings = [
    "This offline phone can't see balances. If an address holds less TSD than shown, that one transfer does nothing and only its fee is spent.",
  ];
  if (nearCap) warnings.push(nearCap);
  return {
    review: {
      text,
      seedName: seed.name,
      destination,
      rows,
      totalTsdLabel: `${formatCoins(totalTsd)} TSD`,
      totalTxcLabel: `${formatCoins(totalTxc)} TXC`,
      totalFeeLabel: `${formatCoins(fees.reduce((a, b) => a + b, 0n))} TXC`,
      warnings,
    },
    signers,
  };
}

/** Reviews this Vault produced, with the exact text each was built from. */
const approvals = new WeakMap<GatherReview, string>();

/** `selected` is the network the owner picked on the Sign screen; anything but TXC is refused. */
export async function reviewGather(
  text: string,
  seeds: SignerSeed[],
  selected: string,
): Promise<GatherReview> {
  const { review } = await evaluate(text, seeds, selected);
  approvals.set(review, text);
  return review;
}

/** SHA-256 over the exact UTF-8 request bytes received, as lowercase hex. */
export const gatherRequestHash = (text: string) => hex(sha256(new TextEncoder().encode(text)));

const toBase64 = (h: string) => {
  let s = "";
  for (let i = 0; i < h.length; i += 2) s += String.fromCharCode(parseInt(h.slice(i, i + 2), 16));
  return btoa(s);
};

/**
 * Re-runs every rule over the reviewed bytes, signs each item with the ordinary signer and
 * returns the `hm-tsd-signed-batch` reply. Nothing is returned unless every item signs.
 */
export async function signGather(
  review: GatherReview,
  seeds: SignerSeed[],
  selected: string,
): Promise<string> {
  if (approvals.get(review) !== review.text)
    fail("this group changed or was not reviewed. Scan it again.");
  const fresh = await evaluate(review.text, seeds, selected);
  if (
    fresh.review.destination !== review.destination ||
    JSON.stringify(fresh.review.rows) !== JSON.stringify(review.rows)
  )
    fail("this group no longer matches what was reviewed. Scan it again.");
  const items = fresh.signers.map(({ psbt, keys }) => {
    const signed = signPsbt(psbt, keys);
    return { txid: signed.txid, tx: toBase64(signed.hex) };
  });
  if (new Set(items.map((i) => i.txid)).size !== items.length)
    fail("duplicate signed transaction.");
  return JSON.stringify({
    format: "hm-tsd-signed-batch",
    v: 1,
    requestHash: gatherRequestHash(review.text),
    items,
  });
}
