/** Peeling one private key off a seed, and the non-secret record kept of it. */
import { describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import {
  annotateKeyExport,
  cleanKeyExport,
  DEFAULT_KEY_PATH,
  KEY_COINS,
  MAX_KEY_EXPORTS,
  normalizeKeyPath,
  pathHasSoftStep,
  peelPrivateKey,
  recordKeyExport,
  type KeyExportRecord,
} from "./key-export";
import {
  exportablePayload,
  mergeSeeds,
  parsePayload,
  receivingAddress,
  seedFingerprint,
  singleSeedTransferPayload,
  type SeedEntry,
} from "./seeds";

// Public BIP39 test mnemonic; its keys below are published reference vectors.
const SEED =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

const entry = (id = "s1"): SeedEntry => ({
  id,
  name: "Test",
  words: SEED,
  fingerprint: seedFingerprint(SEED),
  createdAt: 1,
});
const record = (over: Partial<KeyExportRecord> = {}): KeyExportRecord => ({
  id: "k1",
  coin: "EVM",
  path: "m/44'/60'/0'/0/0",
  address: "0x9858EfFD232B4033E47d90003D41EC34EcaEda94",
  publicKey: "0237b0bb7a8288d38ed49a524b5dc98cff3eb5ca824c9f9dc0dfdb3d9cd600f299",
  at: 1000,
  name: "Hot key",
  ...over,
});

describe("derivation path", () => {
  it("accepts h and spaces and returns the canonical form", () => {
    expect(normalizeKeyPath(" M/44h/60H/0'/0/5 ")).toBe("m/44'/60'/0'/0/5");
  });
  it.each(["", "m", "44'/60'", "m/", "m/-1", "m/01", "m/2147483648", "m/1/x", "m/0''", "m//0"])(
    "rejects %j",
    (p) => expect(() => normalizeKeyPath(p)).toThrow(),
  );
  it("rejects paths deeper than ten steps", () => {
    expect(() => normalizeKeyPath(`m${"/0".repeat(11)}`)).toThrow();
    expect(normalizeKeyPath(`m${"/0".repeat(10)}`)).toBe(`m${"/0".repeat(10)}`);
  });
  it("flags paths with a non-hardened step", () => {
    expect(pathHasSoftStep("m/44'/60'/0'/0/0")).toBe(true);
    expect(pathHasSoftStep("m/44'/501'/0'/0'")).toBe(false);
  });
});

describe("peeling one private key", () => {
  it("matches the published Bitcoin legacy vector", async () => {
    const k = await peelPrivateKey(SEED, "", "BTC", "m/44'/0'/0'/0/0");
    expect(k.privateKey).toBe("L4p2b9VAf8k5aUahF1JCJUzZkgNEAqLfq8DDdQiyAprQAKSbu8hf");
    expect(k.publicKey).toBe("03aaeb52dd7494c361049de67cc680e83ebcbbbdbeb13637d92cd845f70308af5e");
    expect(k.address).toBe("1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA");
  });
  it("matches the BIP84 specification vector", async () => {
    const k = await peelPrivateKey(SEED, "", "BTC", "m/84'/0'/0'/0/0");
    expect(k.privateKey).toBe("KyZpNDKnfs94vbrwhJneDi77V6jF64PWPF8x5cdJb8ifgg2DUc9d");
    expect(k.publicKey).toBe("0330d54fd0dd420a6e5f8d3624f5f3482cae350f79d5f0753bf5beef9c2d91af3c");
    expect(k.address).toBe("bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu");
  });
  it("uses a wrapped SegWit address on purpose 49", async () => {
    const k = await peelPrivateKey(SEED, "", "BTC", "m/49'/0'/0'/0/0");
    expect(k.address).toBe("37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf");
  });
  it("matches the published Ethereum vector and an independent library", async () => {
    const k = await peelPrivateKey(SEED, "", "EVM", "m/44'/60'/0'/0/0");
    expect(k.privateKey).toBe("0x1ab42cc412b618bdea3a599e3c9bae199ebf030895b039e9db1e30dafb12b727");
    expect(k.address).toBe("0x9858EfFD232B4033E47d90003D41EC34EcaEda94");
    expect(privateKeyToAccount(k.privateKey as `0x${string}`).address).toBe(k.address);
  });
  it("gives the same address Receive shows, on every network's first path", async () => {
    for (const coin of KEY_COINS) {
      const shown = await receivingAddress(SEED, "", coin);
      const k = await peelPrivateKey(SEED, "", coin, shown.path);
      expect(k.address.toLowerCase(), coin).toBe(shown.address.toLowerCase());
      expect(DEFAULT_KEY_PATH[coin]).toBe(shown.path);
    }
  });
  it("uses the seed's extra passphrase", async () => {
    const a = await peelPrivateKey(SEED, "", "EVM", "m/44'/60'/0'/0/0");
    const b = await peelPrivateKey(SEED, "extra", "EVM", "m/44'/60'/0'/0/0");
    expect(b.privateKey).not.toBe(a.privateKey);
  });
  it("gives a different key for a different path", async () => {
    const a = await peelPrivateKey(SEED, "", "TXC", "m/44'/696969'/0'/0/0");
    const b = await peelPrivateKey(SEED, "", "TXC", "m/44'/696969'/0'/0/1");
    expect(b.privateKey).not.toBe(a.privateKey);
    expect(b.address).not.toBe(a.address);
  });
  it("refuses a bad path or network", async () => {
    await expect(peelPrivateKey(SEED, "", "EVM", "m")).rejects.toThrow();
    await expect(peelPrivateKey(SEED, "", "SOL" as never, "m/44'/501'/0'/0'")).rejects.toThrow();
  });
});

describe("key export record", () => {
  it("never holds a private key", async () => {
    const k = await peelPrivateKey(SEED, "", "EVM", "m/44'/60'/0'/0/0");
    const [s] = recordKeyExport([entry()], "s1", { ...record(), ...k } as KeyExportRecord);
    const text = JSON.stringify(s);
    expect(text).not.toContain(k.privateKey);
    expect(text).not.toContain(k.privateKey.slice(2));
    expect(s!.keyExports![0]).not.toHaveProperty("privateKey");
  });
  it("survives the locked vault round trip and travels in the owner's backups", () => {
    const seeds = recordKeyExport([entry()], "s1", record({ notes: "for Bob\nline 2" }));
    const back = parsePayload(JSON.stringify(exportablePayload({ seeds, secrets: [] })));
    expect(back.seeds[0]!.keyExports).toEqual([record({ notes: "for Bob\nline 2" })]);
  });
  it("is never copied into a shared seed", () => {
    const [s] = recordKeyExport([entry()], "s1", record());
    expect(singleSeedTransferPayload(s!).seeds[0]).not.toHaveProperty("keyExports");
  });
  it(`keeps only the newest ${MAX_KEY_EXPORTS} records`, () => {
    let seeds = [entry()];
    for (let i = 0; i < MAX_KEY_EXPORTS + 3; i++)
      seeds = recordKeyExport(seeds, "s1", record({ id: `k${i}`, at: i }));
    expect(seeds[0]!.keyExports).toHaveLength(MAX_KEY_EXPORTS);
    expect(seeds[0]!.keyExports![0]!.at).toBe(3);
  });
  it("lets the owner change the name and notes but nothing else", () => {
    const seeds = recordKeyExport([entry()], "s1", record({ notes: "old" }));
    const named = annotateKeyExport(seeds, "s1", "k1", "  Cold\u200b card  ", "new note");
    expect(named[0]!.keyExports![0]).toEqual(record({ name: "Cold card", notes: "new note" }));
    const cleared = annotateKeyExport(named, "s1", "k1", "", " ");
    expect(cleared[0]!.keyExports![0]).toEqual(record({ name: "EVM m/44'/60'/0'/0/0" }));
  });
  it.each([
    { coin: "SOL" },
    { path: "m" },
    { publicKey: "04" + "0".repeat(64) },
    { address: "has space" },
    { at: Number.NaN },
    { id: "" },
  ])("rejects a crafted record %j", (over) => {
    expect(() => cleanKeyExport({ ...record(), ...over })).toThrow("Invalid seed in backup.");
    const vault = {
      v: 1,
      kind: "hm-seed-vault",
      seeds: [{ ...entry(), keyExports: [{ ...record(), ...over }] }],
    };
    expect(() => parsePayload(JSON.stringify(vault))).toThrow();
  });
});

describe("restoring a backup onto a phone that already has the seed", () => {
  it("adds the backup's sharing history without duplicating or touching the seed", () => {
    const share = { service: "Seeds Exchange", pocket: 1106, at: 500 };
    const mine: SeedEntry = {
      ...entry("mine"),
      name: "Mine",
      keyExports: [record({ name: "My name" })],
    };
    const theirs: SeedEntry = {
      ...entry("theirs"),
      name: "Other name",
      sharedAt: 900,
      pocketShares: [share],
      keyExports: [record({ name: "Backup name" }), record({ id: "k2", at: 2000 })],
    };
    const once = mergeSeeds([mine], [theirs]);
    expect(once.added).toBe(0);
    expect(once.skipped).toBe(1);
    const s = once.seeds[0]!;
    expect(s.id).toBe("mine");
    expect(s.name).toBe("Mine");
    expect(s.sharedAt).toBe(900);
    expect(s.pocketShares).toEqual([share]);
    expect(s.keyExports!.map((k) => [k.id, k.name])).toEqual([
      ["k1", "My name"],
      ["k2", "Hot key"],
    ]);
    expect(mergeSeeds(once.seeds, [theirs]).seeds).toEqual(once.seeds);
  });
  it("leaves a seed with no history unchanged", () => {
    expect(mergeSeeds([entry()], [entry("b")]).seeds).toEqual([entry()]);
  });
});
