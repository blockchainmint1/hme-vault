/** Peeling one private key off a seed, and the non-secret record kept of it. */
import { describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import {
  annotateKeyExport,
  cleanKeyExport,
  DEFAULT_KEY_PATH,
  HANDS_OFF_KEY_EXPORT,
  KEY_COINS,
  looksLikePrivateKey,
  MAX_KEY_EXPORTS,
  normalizeKeyPath,
  pathHasSoftStep,
  peelPrivateKey,
  PRIVATE_KEY_IN_NOTE,
  recordKeyExport,
  SOFT_PATH_NOT_ACKNOWLEDGED,
  softPathAccount,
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

const SEEDED = { words: SEED };
const ACK = { acknowledgeSoftPath: true };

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
  soft: true,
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
    const k = await peelPrivateKey(SEEDED, "BTC", "m/44'/0'/0'/0/0", ACK);
    expect(k.privateKey).toBe("L4p2b9VAf8k5aUahF1JCJUzZkgNEAqLfq8DDdQiyAprQAKSbu8hf");
    expect(k.publicKey).toBe("03aaeb52dd7494c361049de67cc680e83ebcbbbdbeb13637d92cd845f70308af5e");
    expect(k.address).toBe("1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA");
  });
  it("matches the BIP84 specification vector", async () => {
    const k = await peelPrivateKey(SEEDED, "BTC", "m/84'/0'/0'/0/0", ACK);
    expect(k.privateKey).toBe("KyZpNDKnfs94vbrwhJneDi77V6jF64PWPF8x5cdJb8ifgg2DUc9d");
    expect(k.publicKey).toBe("0330d54fd0dd420a6e5f8d3624f5f3482cae350f79d5f0753bf5beef9c2d91af3c");
    expect(k.address).toBe("bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu");
  });
  it("uses a wrapped SegWit address on purpose 49", async () => {
    const k = await peelPrivateKey(SEEDED, "BTC", "m/49'/0'/0'/0/0", ACK);
    expect(k.address).toBe("37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf");
  });
  it("matches the published Ethereum vector and an independent library", async () => {
    const k = await peelPrivateKey(SEEDED, "EVM", "m/44'/60'/0'/0/0", ACK);
    expect(k.privateKey).toBe("0x1ab42cc412b618bdea3a599e3c9bae199ebf030895b039e9db1e30dafb12b727");
    expect(k.address).toBe("0x9858EfFD232B4033E47d90003D41EC34EcaEda94");
    expect(privateKeyToAccount(k.privateKey as `0x${string}`).address).toBe(k.address);
  });
  it("gives the same address Receive shows, on every network's first path", async () => {
    for (const coin of KEY_COINS) {
      const shown = await receivingAddress(SEED, "", coin);
      const k = await peelPrivateKey(SEEDED, coin, shown.path, ACK);
      expect(k.address.toLowerCase(), coin).toBe(shown.address.toLowerCase());
    }
  });
  it("uses the seed's extra passphrase", async () => {
    const a = await peelPrivateKey(SEEDED, "EVM", "m/44'/60'/0'/0/0", ACK);
    const b = await peelPrivateKey(
      { ...SEEDED, passphrase: "extra" },
      "EVM",
      "m/44'/60'/0'/0/0",
      ACK,
    );
    expect(b.privateKey).not.toBe(a.privateKey);
  });
  it("gives a different key for a different path", async () => {
    const a = await peelPrivateKey(SEEDED, "TXC", "m/44'/696969'/0'/0/0", ACK);
    const b = await peelPrivateKey(SEEDED, "TXC", "m/44'/696969'/0'/0/1", ACK);
    expect(b.privateKey).not.toBe(a.privateKey);
    expect(b.address).not.toBe(a.address);
  });
  it("refuses a bad path or network", async () => {
    await expect(peelPrivateKey(SEEDED, "EVM", "m", ACK)).rejects.toThrow();
    await expect(peelPrivateKey(SEEDED, "SOL" as never, "m/44'/501'/0'/0'", ACK)).rejects.toThrow();
  });
});

describe("hardened defaults and the soft-path acknowledgement", () => {
  it.each(KEY_COINS)("%s default path has no soft step", (coin) => {
    expect(pathHasSoftStep(DEFAULT_KEY_PATH[coin])).toBe(false);
    expect(DEFAULT_KEY_PATH[coin]).toMatch(/^m\/\d+'\/\d+'\/0'\/0'\/0'$/);
  });
  it("pins the owner's mining defaults: DOGE and LTC legacy addresses", async () => {
    expect(DEFAULT_KEY_PATH.DOGE).toBe("m/44'/3'/0'/0'/0'");
    expect(DEFAULT_KEY_PATH.LTC).toBe("m/44'/2'/0'/0'/0'");
    const doge = await peelPrivateKey(SEEDED, "DOGE", DEFAULT_KEY_PATH.DOGE);
    const ltc = await peelPrivateKey(SEEDED, "LTC", DEFAULT_KEY_PATH.LTC);
    expect(doge.address).toMatch(/^D/);
    expect(ltc.address).toMatch(/^L/);
    expect(ltc.addressFormat).toBe("Legacy · P2PKH");
  });
  it("exports a hardened path without any acknowledgement", async () => {
    const k = await peelPrivateKey(SEEDED, "EVM", DEFAULT_KEY_PATH.EVM);
    expect(k.path).toBe("m/44'/60'/0'/0'/0'");
    expect(privateKeyToAccount(k.privateKey as `0x${string}`).address).toBe(k.address);
  });
  it("refuses a soft path without the acknowledgement", async () => {
    await expect(peelPrivateKey(SEEDED, "EVM", "m/44'/60'/0'/0/0")).rejects.toThrow(
      SOFT_PATH_NOT_ACKNOWLEDGED,
    );
    await expect(
      peelPrivateKey(SEEDED, "EVM", "m/44'/60'/0'/0/0", { acknowledgeSoftPath: false }),
    ).rejects.toThrow(SOFT_PATH_NOT_ACKNOWLEDGED);
    await expect(
      peelPrivateKey(SEEDED, "BTC", "m/84'/0'/0'/0'/0", {
        acknowledgeSoftPath: "yes" as unknown as boolean,
      }),
    ).rejects.toThrow(SOFT_PATH_NOT_ACKNOWLEDGED);
  });
  it("refuses a hands-off seed, even on a hardened path with the acknowledgement", async () => {
    const handsOff = { ...SEEDED, handsOff: true as const };
    await expect(peelPrivateKey(handsOff, "EVM", DEFAULT_KEY_PATH.EVM, ACK)).rejects.toThrow(
      HANDS_OFF_KEY_EXPORT,
    );
    await expect(peelPrivateKey(handsOff, "TXC", "m/44'/696969'/0'/0/0", ACK)).rejects.toThrow(
      HANDS_OFF_KEY_EXPORT,
    );
  });
  it("names the exposed account for a standard soft path", () => {
    expect(softPathAccount("m/44'/3'/7'/0/0")).toBe(7);
    expect(softPathAccount("m/44'/3'/0'/0'/0")).toBe(0);
    expect(softPathAccount("m/44'/3/0'/0/0")).toBeNull();
    expect(softPathAccount("m/0/1")).toBeNull();
  });
  it("marks soft-path records from the path and never trusts a stored flag", () => {
    expect(cleanKeyExport(record()).soft).toBe(true);
    const hard = cleanKeyExport({ ...record(), path: "m/44'/60'/0'/0'/0'", soft: true });
    expect(hard).not.toHaveProperty("soft");
  });
});

describe("private keys in the name or notes", () => {
  it("spots WIFs for every coin network and 64 hex characters", async () => {
    for (const coin of KEY_COINS) {
      const k = await peelPrivateKey(SEEDED, coin, DEFAULT_KEY_PATH[coin]);
      expect(looksLikePrivateKey(`saved: ${k.privateKey} ok`), coin).toBe(true);
    }
    expect(looksLikePrivateKey("5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ")).toBe(true);
  });
  it("leaves addresses, public keys and ordinary notes alone", async () => {
    const k = await peelPrivateKey(SEEDED, "BTC", DEFAULT_KEY_PATH.BTC);
    expect(looksLikePrivateKey(`${k.address} ${k.publicKey}`)).toBe(false);
    expect(looksLikePrivateKey("Pool payout key, given to Bob on Tuesday")).toBe(false);
  });
  it("refuses to save or edit a record whose name or notes hold a key", async () => {
    const k = await peelPrivateKey(SEEDED, "DOGE", DEFAULT_KEY_PATH.DOGE);
    expect(() => recordKeyExport([entry()], "s1", record({ notes: k.privateKey }))).toThrow(
      PRIVATE_KEY_IN_NOTE,
    );
    expect(() => recordKeyExport([entry()], "s1", record({ name: "a".repeat(64) }))).toThrow(
      PRIVATE_KEY_IN_NOTE,
    );
    const seeds = recordKeyExport([entry()], "s1", record());
    expect(() => annotateKeyExport(seeds, "s1", "k1", "ok", `0x${"1b".repeat(32)}`)).toThrow(
      PRIVATE_KEY_IN_NOTE,
    );
  });
});

describe("key export record", () => {
  it("never holds a private key", async () => {
    const k = await peelPrivateKey(SEEDED, "EVM", "m/44'/60'/0'/0/0", ACK);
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
