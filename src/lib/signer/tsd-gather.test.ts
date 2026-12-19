import { describe, expect, it } from "vitest";
import { Psbt, script, Transaction } from "bitcoinjs-lib";
import { sha256 } from "@noble/hashes/sha2.js";
import { NETWORKS } from "./networks";
import {
  GATHER_MAX_ITEMS,
  GATHER_MAX_TEXT,
  TSD_GATHER_FEE_LIMITS,
  gatherFeeProblem,
  gatherRequestHash,
  parseGather,
  reviewGather,
  signGather,
} from "./tsd-gather";
import { parsePsbt, reviewPsbt } from "./psbt";
import { GATHER_PICKED_WRONG, wrongNetworkHint } from "./network-hint";
import {
  FP,
  OTHER_WORDS,
  OTHER_FP,
  TSD_400,
  addressOf,
  coin,
  gatherItem,
  gatherRequest as req,
  keyOf,
  scriptOf,
  seeds,
  simpleSend,
} from "./fixtures/tsd-gather";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const review = (items: unknown[], extra: Record<string, unknown> = {}) =>
  reviewGather(req(items, extra), seeds, "TXC");
const fee0 = () => coin({ index: 0 }, 100_000n);

describe("TSD gather request format", () => {
  it("accepts a valid group", () => {
    expect(parseGather(req([gatherItem()])).items).toHaveLength(1);
  });
  const bad: [string, () => string][] = [
    ["not JSON", () => "cHNidP8BAHECAAAAAQ=="],
    ["an array", () => "[]"],
    ["an unknown field", () => req([gatherItem()], { note: "x" })],
    ["a destination field", () => req([gatherItem()], { destination: addressOf(5) })],
    [
      "a missing field",
      () => JSON.stringify({ format: "hm-tsd-gather-batch", v: 1, fp: FP, items: [gatherItem()] }),
    ],
    ["another format", () => req([gatherItem()], { format: "hm-evm-tx" })],
    ["another version", () => req([gatherItem()], { v: 2 })],
    ["another coin", () => req([gatherItem()], { coin: "ISK" })],
    ["a bad fingerprint", () => req([gatherItem()], { fp: "xyz" })],
    ["no items", () => req([])],
    [
      "21 items",
      () =>
        req(Array.from({ length: GATHER_MAX_ITEMS + 1 }, (_, i) => gatherItem({ holder: i + 1 }))),
    ],
    ["an item that is not text", () => req([{ psbt: gatherItem() }])],
    ["a hex item", () => req([hex(Psbt.fromBase64(gatherItem()).toBuffer())])],
    [
      "the same item twice",
      () => {
        const i = gatherItem();
        return req([i, i]);
      },
    ],
    ["an oversize text", () => req([gatherItem(), "A".repeat(GATHER_MAX_TEXT)])],
  ];
  for (const [name, make] of bad)
    it(`refuses ${name}`, () => expect(() => parseGather(make())).toThrow(/TSD gather refused/));
});

describe("TSD gather rules", () => {
  it("reviews a group: each address, TSD amount, fee and the totals", async () => {
    const r = await review([
      gatherItem({ holder: 1 }),
      gatherItem({ holder: 7, units: 150_000_000n, fee: 3_000n }),
    ]);
    expect(r.seedName).toBe("Dummy");
    expect(r.destination).toBe(addressOf(0));
    expect(r.rows).toEqual([
      {
        index: 1,
        from: addressOf(1),
        tsdLabel: "400 TSD",
        txcLabel: "0.00108 TXC",
        feeLabel: "0.00002 TXC",
        inputs: 2,
      },
      {
        index: 7,
        from: addressOf(7),
        tsdLabel: "1.5 TSD",
        txcLabel: "0.00107 TXC",
        feeLabel: "0.00003 TXC",
        inputs: 2,
      },
    ]);
    expect(r.totalTsdLabel).toBe("401.5 TSD");
    expect(r.totalTxcLabel).toBe("0.00215 TXC");
    expect(r.totalFeeLabel).toBe("0.00005 TXC");
  });

  it("accepts a holder that pays its own fee and a holder with several coins", async () => {
    const r = await review([
      gatherItem({ coins: [coin({ index: 3 }, 50_000n)] }),
      gatherItem({ coins: [coin({ index: 4 }), coin({ index: 4 }), fee0(), fee0()] }),
    ]);
    expect(r.rows.map((x) => [x.index, x.inputs])).toEqual([
      [3, 1],
      [4, 4],
    ]);
  });

  it("refuses any network other than TXC", async () => {
    const text = req([gatherItem()]);
    for (const n of ["ISK", "BTC", "LTC", "DOGE", "EVM"])
      await expect(reviewGather(text, seeds, n)).rejects.toThrow(/choose TXC/);
    expect(wrongNetworkHint(text, "ISK")).toBe(GATHER_PICKED_WRONG);
    expect(wrongNetworkHint(text, "EVM")).toBe(GATHER_PICKED_WRONG);
    expect(wrongNetworkHint(text, "TXC")).toBeNull();
  });

  it("refuses a fingerprint no stored seed has", async () => {
    await expect(review([gatherItem()], { fp: "00000000" })).rejects.toThrow(/no stored seed/);
  });

  const refused: [string, () => string[], RegExp][] = [
    [
      "a third output",
      () => [
        gatherItem({
          outputs: (t) => [
            { script: simpleSend(39, TSD_400), value: 0n },
            { script: scriptOf({ index: 0 }), value: t - 10_000n },
            { script: scriptOf({ index: 0 }), value: 10_000n },
          ],
        }),
      ],
      /exactly two outputs/,
    ],
    ["a token other than TSD", () => [gatherItem({ property: 31 })], /other than TSD/],
    ["a zero TSD amount", () => [gatherItem({ units: 0n })], /invalid TSD amount/],
    [
      "no TSD transfer at all",
      () => [
        gatherItem({
          outputs: (t) => [
            { script: scriptOf({ index: 0 }), value: t - 10_000n },
            { script: scriptOf({ index: 0 }), value: 10_000n },
          ],
        }),
      ],
      /start with one TSD transfer/,
    ],
    [
      "outputs in the wrong order",
      () => [
        gatherItem({
          outputs: (t) => [
            { script: scriptOf({ index: 0 }), value: t },
            { script: simpleSend(39, TSD_400), value: 0n },
          ],
        }),
      ],
      /start with one TSD transfer/,
    ],
    [
      "a destination that is another own address",
      () => [
        gatherItem({
          outputs: (t) => [
            { script: simpleSend(39, TSD_400), value: 0n },
            { script: scriptOf({ index: 5 }), value: t },
          ],
        }),
      ],
      /own address #0/,
    ],
    [
      "a destination on the change branch",
      () => [
        gatherItem({
          outputs: (t) => [
            { script: simpleSend(39, TSD_400), value: 0n },
            { script: scriptOf({ index: 0, change: 1 }), value: t },
          ],
        }),
      ],
      /own address #0/,
    ],
    [
      "a stranger's destination",
      () => [
        gatherItem({
          outputs: (t) => [
            { script: simpleSend(39, TSD_400), value: 0n },
            { script: scriptOf({ index: 0, other: true }), value: t },
          ],
        }),
      ],
      /own address #0/,
    ],
    [
      "a first input from address #0",
      () => [gatherItem({ coins: [fee0(), coin({ index: 2 })] })],
      /address #1 or higher/,
    ],
    [
      "a holder above #999",
      () => [gatherItem({ coins: [coin({ index: 1000 }), fee0()] })],
      /is not on m\/44'/,
    ],
    [
      "a holder on the change branch",
      () => [gatherItem({ coins: [coin({ index: 2, change: 1 }), fee0()] })],
      /is not on m\/44'/,
    ],
    [
      "a segwit holder",
      () => [gatherItem({ coins: [coin({ index: 2, purpose: 84 }), fee0()] })],
      /is not on m\/44'/,
    ],
    [
      "a fee coin from another address",
      () => [gatherItem({ coins: [coin({ index: 2 }), coin({ index: 3 })] })],
      /mixes addresses/,
    ],
    [
      "a holder coin after a fee coin",
      () => [gatherItem({ coins: [coin({ index: 2 }), fee0(), coin({ index: 2 })] })],
      /mixes addresses/,
    ],
    [
      "more than ten inputs",
      () => [gatherItem({ coins: [coin({ index: 2 }), ...Array.from({ length: 10 }, fee0)] })],
      /more than 10 inputs/,
    ],
    [
      "a coin spent twice in the group",
      () => {
        const shared = fee0();
        return [
          gatherItem({ coins: [coin({ index: 1 }), shared] }),
          gatherItem({ coins: [coin({ index: 2 }), shared] }),
        ];
      },
      /same coin is spent twice/,
    ],
    [
      "a holder that appears twice",
      () => [gatherItem({ holder: 6 }), gatherItem({ holder: 6 })],
      /address #6 appears in two payments/,
    ],
    [
      "an input naming two keys",
      () => [
        gatherItem({
          tweak: (p) => {
            p.data.inputs[0].bip32Derivation!.push({
              masterFingerprint: Uint8Array.from(Buffer.from(FP, "hex")),
              path: "m/44'/696969'/0'/0/9",
              pubkey: keyOf({ index: 9 }).publicKey!,
            });
          },
        }),
      ],
      /exactly one key/,
    ],
    [
      "a fee above the per-vbyte ceiling",
      () => [
        gatherItem({
          coins: [coin({ index: 1 }), coin({ index: 0 }, 5_000_000n)],
          fee: 2_500_000n,
        }),
      ],
      /item 1: Signing blocked: the 0\.025 TXC fee/,
    ],
    [
      "an already signed item",
      () => [
        gatherItem({
          tweak: (p) => {
            const k = keyOf({ index: 1 });
            p.signInput(0, { publicKey: k.publicKey!, sign: (h: Uint8Array) => k.sign(h) });
          },
        }),
      ],
      /already partly signed/,
    ],
    [
      "a bad item after good ones",
      () => [
        gatherItem({ holder: 1 }),
        gatherItem({ holder: 2 }),
        gatherItem({ holder: 3, property: 31 }),
      ],
      /item 3 moves a token other than TSD/,
    ],
  ];
  for (const [name, items, message] of refused)
    it(`refuses ${name}`, async () => {
      await expect(review(items())).rejects.toThrow(message);
    });

  it("refuses coins of a second seed even when the Vault holds that seed", async () => {
    const both = [...seeds, { id: "o", name: "Other", words: OTHER_WORDS, fingerprint: OTHER_FP }];
    const item = gatherItem({
      coins: [coin({ index: 1 }), coin({ index: 0, other: true }, 100_000n)],
    });
    // The ordinary review would accept this mix; the group never does.
    await expect(reviewPsbt(parsePsbt(item, "TXC"), both, "TXC")).resolves.toBeTruthy();
    await expect(reviewGather(req([item]), both, "TXC")).rejects.toThrow(
      /item 1: Input 2 doesn't belong/,
    );
  });
});

describe("TSD gather fee limits", () => {
  const limits = { perItem: 10_000n, group: 25_000n };
  it("pins 0.02 TXC per payment and 0.4 TXC per group (change with a reviewed release)", () => {
    expect(TSD_GATHER_FEE_LIMITS).toEqual({ perItem: 2_000_000n, group: 40_000_000n });
    const full = Array.from({ length: GATHER_MAX_ITEMS }, () => 2_000_000n);
    expect(gatherFeeProblem(full, TSD_GATHER_FEE_LIMITS)).toBeNull();
    expect(gatherFeeProblem([2_000_001n], TSD_GATHER_FEE_LIMITS)).toMatch(
      /item 1 pays a 0\.02000001 TXC fee, above Vault's limit of 0\.02 TXC per payment/,
    );
  });
  it("enforces the per-payment limit on a real request, at and just above 0.02 TXC", async () => {
    const wide = (fee: bigint) =>
      gatherItem({
        coins: [coin({ index: 1 }), coin({ index: 0 }, 3_000_000n), fee0(), fee0(), fee0()],
        fee,
      });
    await expect(review([wide(2_000_000n)])).resolves.toBeTruthy();
    await expect(review([wide(2_000_001n)])).rejects.toThrow(
      /item 1 pays a 0\.02000001 TXC fee, above Vault's limit/,
    );
  });
  it("allows fees at the limits", () => {
    expect(gatherFeeProblem([10_000n, 10_000n, 5_000n], limits)).toBeNull();
  });
  it("refuses one payment above the per-payment limit", () => {
    expect(gatherFeeProblem([2_000n, 10_001n], limits)).toMatch(
      /item 2 pays a 0\.00010001 TXC fee/,
    );
  });
  it("refuses a group above the group limit", () => {
    expect(gatherFeeProblem([10_000n, 10_000n, 5_001n], limits)).toMatch(
      /total fee of 0\.00025001 TXC/,
    );
  });
});

describe("TSD gather signing", () => {
  it("signs a full group of 20 and every signed payment matches its unsigned copy", async () => {
    const items = Array.from({ length: 20 }, (_, i) =>
      gatherItem({ holder: i + 1, units: BigInt(i + 1) }),
    );
    const text = req(items);
    expect(text.length).toBeLessThanOrEqual(GATHER_MAX_TEXT);
    const r = await reviewGather(text, seeds, "TXC");
    expect(r.rows).toHaveLength(20);
    const reply = JSON.parse(await signGather(r, seeds, "TXC"));
    expect(Object.keys(reply)).toEqual(["format", "v", "requestHash", "items"]);
    expect(reply.format).toBe("hm-tsd-signed-batch");
    expect(reply.v).toBe(1);
    expect(reply.requestHash).toBe(hex(sha256(new TextEncoder().encode(text))));
    expect(reply.requestHash).toBe(gatherRequestHash(text));
    expect(reply.items).toHaveLength(20);
    reply.items.forEach((signed: { txid: string; tx: string }, n: number) => {
      const tx = Transaction.fromBuffer(Buffer.from(signed.tx, "base64"));
      const unsigned = Psbt.fromBase64(items[n], { network: NETWORKS.TXC });
      expect(tx.getId()).toBe(signed.txid);
      expect(tx.ins.map((i) => `${hex(i.hash)}:${i.index}:${i.sequence}`)).toEqual(
        unsigned.txInputs.map((i) => `${hex(i.hash)}:${i.index}:${i.sequence}`),
      );
      expect(tx.outs.map((o) => `${hex(o.script)}:${o.value}`)).toEqual(
        unsigned.txOutputs.map((o) => `${hex(o.script)}:${o.value}`),
      );
      expect([tx.version, tx.locktime]).toEqual([unsigned.version, unsigned.locktime]);
      // Genuine SIGHASH_ALL signatures: holder #n+1 first, then address #0.
      tx.ins.forEach((input, i) => {
        const [sig, pubkey] = script.decompile(input.script) as Uint8Array[];
        const key = keyOf({ index: i === 0 ? n + 1 : 0 });
        expect(hex(pubkey)).toBe(hex(key.publicKey!));
        const decoded = script.signature.decode(sig);
        expect(decoded.hashType).toBe(Transaction.SIGHASH_ALL);
        const prev = scriptOf({ index: i === 0 ? n + 1 : 0 });
        expect(
          key.verify(tx.hashForSignature(i, prev, Transaction.SIGHASH_ALL), decoded.signature),
        ).toBe(true);
      });
    });
  });

  it("refuses to sign anything that is not the reviewed object", async () => {
    const r = await review([gatherItem()]);
    const other = req([gatherItem({ holder: 2 })]);
    await expect(signGather({ ...r }, seeds, "TXC")).rejects.toThrow(/not reviewed/);
    const before = r.text;
    r.text = other;
    await expect(signGather(r, seeds, "TXC")).rejects.toThrow(/not reviewed/);
    r.text = before;
    r.rows[0].tsdLabel = "1 TSD";
    await expect(signGather(r, seeds, "TXC")).rejects.toThrow(/no longer matches/);
  });

  it("refuses to sign on another network or without the seed", async () => {
    const r = await review([gatherItem()]);
    await expect(signGather(r, seeds, "ISK")).rejects.toThrow(/choose TXC/);
    await expect(signGather(r, [], "TXC")).rejects.toThrow(/no stored seed/);
    await expect(signGather(r, seeds, "TXC")).resolves.toContain("hm-tsd-signed-batch");
  });
});
