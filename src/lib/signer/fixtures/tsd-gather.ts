/** Test-only builder for "Gather TSD to #0" payments, in the shape HME Wallet produces. Dummy seed. */
import { HDKey } from "@scure/bip32";
import { mnemonicToSeedSync } from "@scure/bip39";
import { payments, Psbt, Transaction } from "bitcoinjs-lib";
import { NETWORKS } from "../networks";

export const WORDS =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
export const OTHER_WORDS = "zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong";
export const root = HDKey.fromMasterSeed(mnemonicToSeedSync(WORDS));
export const otherRoot = HDKey.fromMasterSeed(mnemonicToSeedSync(OTHER_WORDS));
export const FP = root.fingerprint.toString(16).padStart(8, "0");
export const OTHER_FP = otherRoot.fingerprint.toString(16).padStart(8, "0");
export const seeds = [{ id: "d", name: "Dummy", words: WORDS, fingerprint: FP }];
const net = NETWORKS.TXC;
const fpBytes = (fp: string) => Uint8Array.from(fp.match(/../g)!.map((h) => parseInt(h, 16)));

/** Where a coin sits: `m/<purpose>'/696969'/0'/<change>/<index>` on the dummy (or the other) seed. */
export interface Spot {
  index: number;
  purpose?: 44 | 84;
  change?: 0 | 1;
  other?: boolean;
}
export const pathOf = (s: Spot) => `m/${s.purpose ?? 44}'/696969'/0'/${s.change ?? 0}/${s.index}`;
export const keyOf = (s: Spot) => (s.other ? otherRoot : root).derive(pathOf(s));
export function scriptOf(s: Spot): Uint8Array {
  const pubkey = keyOf(s).publicKey!;
  return (
    s.purpose === 84
      ? payments.p2wpkh({ pubkey, network: net })
      : payments.p2pkh({ pubkey, network: net })
  ).output!;
}
export const addressOf = (index: number) =>
  payments.p2pkh({ pubkey: keyOf({ index }).publicKey!, network: net }).address!;

export interface Coin {
  spot: Spot;
  prev: Transaction;
  value: bigint;
}
let counter = 0;
/** A confirmed coin with its full previous transaction; every call makes a different one. */
export function coin(spot: Spot, value = 10_000n): Coin {
  const prev = new Transaction();
  prev.version = 2;
  const hash = new Uint8Array(32);
  new DataView(hash.buffer).setUint32(0, ++counter);
  prev.addInput(hash, 0);
  prev.addOutput(scriptOf(spot), value);
  return { spot, prev, value };
}

export const simpleSend = (property: number, units: bigint) =>
  payments.embed({
    data: [
      Uint8Array.from(
        Buffer.from(
          "6f6d6e6900000000" +
            property.toString(16).padStart(8, "0") +
            units.toString(16).padStart(16, "0"),
          "hex",
        ),
      ),
    ],
  }).output!;

export interface ItemOptions {
  /** Holder address number; ignored when `coins` is given. */
  holder?: number;
  coins?: Coin[];
  property?: number;
  units?: bigint;
  fee?: bigint;
  /** Replace the outputs entirely. `total` is inputs minus fee. */
  outputs?: (total: bigint) => { script: Uint8Array; value: bigint }[];
  /** Last-minute edits to the unsigned payment. */
  tweak?: (psbt: Psbt) => void;
}
export const TSD_400 = 400n * 100_000_000n;

/** One gather payment: holder coin(s) first, then #0 fee coin(s); outputs [TSD send, own #0]. */
export function gatherItem(o: ItemOptions = {}): string {
  const coins = o.coins ?? [coin({ index: o.holder ?? 1 }), coin({ index: 0 }, 100_000n)];
  const psbt = new Psbt({ network: net });
  for (const c of coins)
    psbt.addInput({
      hash: c.prev.getId(),
      index: 0,
      nonWitnessUtxo: c.prev.toBuffer(),
      sighashType: Transaction.SIGHASH_ALL,
      bip32Derivation: [
        {
          masterFingerprint: fpBytes(c.spot.other ? OTHER_FP : FP),
          path: pathOf(c.spot),
          pubkey: keyOf(c.spot).publicKey!,
        },
      ],
    });
  const total = coins.reduce((sum, c) => sum + c.value, 0n) - (o.fee ?? 2_000n);
  const outputs = o.outputs?.(total) ?? [
    { script: simpleSend(o.property ?? 39, o.units ?? TSD_400), value: 0n },
    { script: scriptOf({ index: 0 }), value: total },
  ];
  for (const out of outputs) psbt.addOutput(out);
  o.tweak?.(psbt);
  return psbt.toBase64();
}

export const gatherRequest = (items: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ format: "hm-tsd-gather-batch", v: 1, coin: "TXC", fp: FP, items, ...extra });
