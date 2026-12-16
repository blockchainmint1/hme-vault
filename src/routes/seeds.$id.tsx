import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Eye, Fingerprint, Share2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CredentialInput } from "@/components/vault/CredentialInput";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QrCode } from "@/components/wallet/QrCode";
import { AnimatedQr } from "@/components/vault/AnimatedQr";
import { PAIRING_PART_SIZE } from "@/lib/signer/qr-parts";
import { Unlocked } from "@/components/vault/Unlocked";
import { KeyExport } from "@/components/vault/KeyExport";
import { useVault } from "@/lib/vault/vault-context";
import { lockTypedText } from "@/lib/vault/format";
import { assessPassword } from "@/lib/security/password-strength";
import { confirmWithBiometric, getBiometricStatus } from "@/lib/native/biometric";
import {
  deriveKeys,
  pairingPayload,
  REVEAL_HIDE_MS,
  generateTransferPassphrase,
  markSeedShared,
  canRevealSeed,
  singleSeedTransferPayload,
  TXC_ACCOUNT_PATH,
  TXC_ADDRESS_PATH,
  RECEIVE_COINS,
  receivingAddress,
  type ReceiveCoin,
  type ReceivingAddress,
  type SeedKeys,
} from "@/lib/vault/seeds";

export const Route = createFileRoute("/seeds/$id")({
  head: () => ({
    meta: [
      { title: "Seed — HME Vault" },
      { name: "description", content: "View a stored seed." },
      { property: "og:title", content: "Seed — HME Vault" },
      { property: "og:description", content: "View a stored seed." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SeedPage,
});

function SeedPage() {
  const { id } = Route.useParams();
  const { seeds, save, checkPassword } = useVault();
  const navigate = useNavigate();
  const seed = seeds.find((s) => s.id === id);
  const [reveal, setReveal] = useState(false);
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [keys, setKeys] = useState<SeedKeys | null>(null);
  const [pairing, setPairing] = useState("");
  const [showKeys, setShowKeys] = useState(false);
  const [del, setDel] = useState(false);
  const [delPw, setDelPw] = useState("");
  const [delName, setDelName] = useState("");
  const [name, setName] = useState(seed?.name ?? "");
  const [share, setShare] = useState<"off" | "confirm" | "password">("off");
  const [shareCred, setShareCred] = useState("");
  const [sharePw, setSharePw] = useState("");
  const [sharePw2, setSharePw2] = useState("");
  const [shareCode, setShareCode] = useState("");
  const [shareErr, setShareErr] = useState("");
  const [shareBusy, setShareBusy] = useState(false);
  const [shareName, setShareName] = useState("");
  const [shareConfirmName, setShareConfirmName] = useState("");
  const [shareGen, setShareGen] = useState("");
  const [bio, setBio] = useState(false);
  const [shareHandsOff, setShareHandsOff] = useState(true);

  useEffect(() => {
    getBiometricStatus().then((s) => setBio(s.enabled));
  }, []);

  function stopShare() {
    setShare("off");
    setShareCred("");
    setSharePw("");
    setSharePw2("");
    setShareCode("");
    setShareErr("");
    setShareName("");
    setShareConfirmName("");
    setShareGen("");
    setShareHandsOff(true);
  }

  useEffect(() => {
    if (!shareCode) return;
    const t = setTimeout(stopShare, REVEAL_HIDE_MS);
    return () => clearTimeout(t);
  }, [shareCode]);

  useEffect(() => {
    if (!reveal) return;
    const t = setTimeout(() => setReveal(false), REVEAL_HIDE_MS);
    return () => clearTimeout(t);
  }, [reveal]);

  if (!seed)
    return (
      <Unlocked title="Seed" back>
        <p className="text-sm text-muted-foreground">That seed isn't in your vault.</p>
      </Unlocked>
    );

  const words = seed.words.split(" ");
  const revealable = canRevealSeed(seed);

  return (
    <Unlocked title={seed.name} back>
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recovery words</CardTitle>
            <CardDescription>
              Fingerprint <span className="font-mono">{seed.fingerprint}</span> · {words.length}{" "}
              words{seed.passphrase ? " · has passphrase" : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!revealable ? (
              <p className="text-sm text-muted-foreground">
                Hands-off copy. Whoever gave you this seed chose that Vault won't show its words,
                put it in backups or give another copy. You can still pair it with a wallet, receive
                and sign. Someone technical can still recover the words; this is not custody
                control. This copy is not included in your backups. If you lose this phone, ask the
                sender for a new copy.
              </p>
            ) : !reveal ? (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (checkPassword(pw)) {
                    setReveal(true);
                    setErr("");
                  } else setErr("Wrong password.");
                  setPw("");
                }}
              >
                <Label htmlFor="rpw">Vault password or hidden coin QR to show the words</Label>
                <CredentialInput
                  id="rpw"
                  type="password"
                  value={pw}
                  onChange={(e) => setPw(e.target.value)}
                />
                {err && <p className="text-sm text-destructive">{err}</p>}
                <Button type="submit" disabled={!pw}>
                  <Eye className="h-4 w-4 mr-1.5" />
                  Show seed
                </Button>
              </form>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {words.map((w, i) => (
                    <div
                      key={i}
                      className="flex gap-2 rounded-md border border-border px-3 py-2 font-mono text-sm"
                    >
                      <span className="w-5 text-right text-xs text-muted-foreground">{i + 1}.</span>
                      {w}
                    </div>
                  ))}
                </div>
                {seed.passphrase && (
                  <p className="text-sm">
                    Passphrase: <span className="font-mono">{seed.passphrase}</span>
                  </p>
                )}
                <div className="flex flex-col items-center gap-1">
                  <QrCode value={seed.words} size={260} />
                  <p className="text-xs text-muted-foreground">
                    Seed QR{seed.passphrase ? " (words only, passphrase not included)" : ""}. Hides
                    in 60 seconds.
                  </p>
                </div>
                <Button variant="secondary" onClick={() => setReveal(false)}>
                  Hide now
                </Button>
              </>
            )}
          </CardContent>
        </Card>

        {seed.pocketShares && seed.pocketShares.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Trading pockets shared</CardTitle>
              <CardDescription>
                These services were shown the keys for a pocket of this seed. They can spend from it
                until you move the coins out.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-1 text-sm">
                {[...seed.pocketShares].reverse().map((p, i) => (
                  <li key={`${p.at}-${i}`}>
                    Pocket <span className="font-mono">{p.pocket}</span> · {p.service} ·{" "}
                    {new Date(p.at).toLocaleDateString()}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        {revealable && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Give a copy of this seed</CardTitle>
              <CardDescription>
                After this, you and they can both spend from it. You cannot undo it. Another Vault
                scans encrypted QR codes and adds just this seed.
              </CardDescription>
              {seed.sharedAt && (
                <p className="text-sm font-medium text-destructive">
                  Copy given on {new Date(seed.sharedAt).toLocaleDateString()}
                </p>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {share === "off" && (
                <Button variant="outline" onClick={() => setShare("confirm")}>
                  <Share2 className="h-4 w-4 mr-1.5" />
                  Give a copy of this seed
                </Button>
              )}
              {share === "confirm" && (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (shareConfirmName !== seed.name) setShareErr("Type the seed name exactly.");
                    else if (checkPassword(shareCred)) {
                      setShare("password");
                      setShareName(seed.name);
                      setShareErr("");
                    } else setShareErr("Wrong password.");
                    setShareCred("");
                  }}
                >
                  <Label htmlFor="sname">Type “{seed.name}” to confirm</Label>
                  <Input
                    id="sname"
                    value={shareConfirmName}
                    onChange={(e) => setShareConfirmName(e.target.value)}
                  />
                  <Label htmlFor="spw">Vault password or hidden coin QR</Label>
                  <CredentialInput
                    id="spw"
                    type="password"
                    value={shareCred}
                    onChange={(e) => setShareCred(e.target.value)}
                  />
                  {shareErr && <p className="text-sm text-destructive">{shareErr}</p>}
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={!shareCred || shareConfirmName !== seed.name}>
                      Continue
                    </Button>
                    {bio && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={shareConfirmName !== seed.name}
                        onClick={async () => {
                          if (
                            await confirmWithBiometric("Give a copy of this seed", checkPassword)
                          ) {
                            setShare("password");
                            setShareName(seed.name);
                            setShareErr("");
                          }
                        }}
                      >
                        <Fingerprint className="h-4 w-4 mr-1.5" />
                        Use fingerprint
                      </Button>
                    )}
                    <Button type="button" variant="ghost" onClick={stopShare}>
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
              {share === "password" && !shareCode && (
                <form
                  className="space-y-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setShareErr("");
                    if (sharePw !== sharePw2) return setShareErr("Passwords don't match.");
                    const v = assessPassword(sharePw);
                    if (!v.ok) return setShareErr(v.message);
                    if (checkPassword(sharePw))
                      return setShareErr(
                        "Use a different transfer password than your Vault password.",
                      );
                    setShareBusy(true);
                    try {
                      setShareCode(
                        await lockTypedText(
                          JSON.stringify(singleSeedTransferPayload(seed, shareName, shareHandsOff)),
                          sharePw,
                        ),
                      );
                      setShareGen("");
                      await save(markSeedShared(seeds, seed.id, Date.now()));
                      setSharePw("");
                      setSharePw2("");
                    } catch (x) {
                      setShareErr((x as Error).message);
                    } finally {
                      setShareBusy(false);
                    }
                  }}
                >
                  <Label htmlFor="cname">Name for their copy</Label>
                  <Input
                    id="cname"
                    value={shareName}
                    maxLength={64}
                    onChange={(e) => setShareName(e.target.value)}
                  />
                  <div className="flex items-start gap-2 rounded-md border p-2">
                    <Checkbox
                      id="handsoff"
                      checked={shareHandsOff}
                      onCheckedChange={(v) => setShareHandsOff(v === true)}
                    />
                    <div className="space-y-1">
                      <Label htmlFor="handsoff">Hands-off copy</Label>
                      <p className="text-xs text-muted-foreground">
                        Vault on their phone won't show or export these words. They can still pair,
                        receive and sign. Someone technical can still recover the words; this is not
                        custody control. Hands-off copies can only be received in the phone app. If
                        their phone is lost, they'll need a new copy from you.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="tpw">New one-time transfer password</Label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const g = generateTransferPassphrase();
                        setSharePw(g);
                        setSharePw2(g);
                        setShareGen(g);
                      }}
                    >
                      Generate
                    </Button>
                  </div>
                  {shareGen && (
                    <p className="rounded-md border p-2 text-center font-mono text-sm">
                      {shareGen}
                      <span className="block text-xs text-muted-foreground font-sans">
                        Read these six words to them by phone. Hidden once the codes appear.
                      </span>
                    </p>
                  )}
                  <Input
                    id="tpw"
                    type="password"
                    value={sharePw}
                    onChange={(e) => setSharePw(e.target.value)}
                  />
                  <Label htmlFor="tpw2">Transfer password again</Label>
                  <Input
                    id="tpw2"
                    type="password"
                    value={sharePw2}
                    onChange={(e) => setSharePw2(e.target.value)}
                  />
                  {shareErr && <p className="text-sm text-destructive">{shareErr}</p>}
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={shareBusy || !sharePw}>
                      {shareBusy ? "Encrypting…" : "Make encrypted QR codes"}
                    </Button>
                    <Button type="button" variant="ghost" onClick={stopShare}>
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
              {shareCode && (
                <div className="flex flex-col items-center gap-2">
                  <AnimatedQr
                    value={shareCode}
                    size={280}
                    frameSize={PAIRING_PART_SIZE}
                    intervalMs={1000}
                  />
                  <p className="text-center text-xs text-muted-foreground">
                    On the other phone: Backup → Receive, scan every code, tap “Different key or
                    older backup?” and type the transfer password. Only this seed is added; nothing
                    there is replaced.
                  </p>
                  <p className="text-center text-xs text-destructive">
                    Tell them the password a different way (a phone call), never on this screen.
                    Hides in 60 seconds.
                  </p>
                  <Button variant="secondary" onClick={stopShare}>
                    Stop sharing
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {revealable && <KeyExport seed={seed} />}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Addresses & watch-only keys</CardTitle>
            <CardDescription>
              Safe to share. Lets an online wallet see balances, but never spend.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!showKeys ? (
              <Button
                variant="outline"
                onClick={async () => {
                  setShowKeys(true);
                  setKeys(await deriveKeys(seed.words, seed.passphrase));
                  setPairing(await pairingPayload(seed.words, seed.passphrase));
                }}
              >
                Show addresses & watch-only QR
              </Button>
            ) : !keys ? (
              <p className="text-sm text-muted-foreground">Working…</p>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <p className="text-sm font-medium">Main TXC address · first receiving address</p>
                  <p className="break-all font-mono text-sm select-text">{keys.txcAddress}</p>
                  <p className="break-all font-mono text-xs text-muted-foreground">
                    {TXC_ADDRESS_PATH} · Legacy (P2PKH)
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Compare the entire address with your other app using this exact path
                    {seed.passphrase ? " and the same seed passphrase" : " and no seed passphrase"}.
                    Matching addresses confirm the same wallet at this path; never share the
                    recovery words to compare.
                  </p>
                </div>
                {pairing && (
                  <div className="flex flex-wrap justify-center gap-6">
                    <div className="flex w-70 max-w-full flex-col items-center gap-1">
                      <p className="text-center text-sm font-medium">
                        Pair with online wallet (TXC, ISK, BTC, LTC, DOGE, BCH, DASH, TRON, Solana +
                        EVM)
                      </p>
                      <AnimatedQr
                        value={pairing}
                        size={280}
                        frameSize={PAIRING_PART_SIZE}
                        intervalMs={1000}
                      />
                      <p className="text-xs text-muted-foreground">
                        Fingerprint {keys.fingerprint}
                      </p>
                    </div>
                  </div>
                )}
                <div className="flex flex-col items-center gap-1">
                  <p className="text-sm font-medium">TEXITcoin watch key</p>
                  <QrCode value={keys.txcXpub} size={220} />
                  <p className="break-all font-mono text-xs">{keys.txcXpub}</p>
                  <p className="text-xs text-muted-foreground">{TXC_ACCOUNT_PATH}</p>
                </div>
                <AddressPicker words={seed.words} passphrase={seed.passphrase ?? ""} />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-3 pt-6">
            <div className="flex gap-2">
              <Input
                aria-label="Seed name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Button
                variant="secondary"
                disabled={!name.trim() || name === seed.name}
                onClick={() =>
                  save(seeds.map((s) => (s.id === id ? { ...s, name: name.trim() } : s)))
                }
              >
                Rename
              </Button>
            </div>
            {!del ? (
              <Button variant="ghost" className="text-destructive" onClick={() => setDel(true)}>
                <Trash2 className="h-4 w-4 mr-1.5" />
                Delete this seed
              </Button>
            ) : (
              <div className="space-y-2 rounded-md border border-destructive/50 p-3">
                <p className="text-sm">
                  This removes the seed from this phone. Make sure you have it on paper or in a
                  backup.
                </p>
                <CredentialInput
                  placeholder="Vault password"
                  type="password"
                  value={delPw}
                  onChange={(e) => setDelPw(e.target.value)}
                />
                <Input
                  placeholder={`Type "${seed.name}" to confirm`}
                  value={delName}
                  onChange={(e) => setDelName(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setDel(false)}>
                    Cancel
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={delName !== seed.name || !checkPassword(delPw)}
                    onClick={async () => {
                      await save(seeds.filter((s) => s.id !== id));
                      navigate({ to: "/seeds" });
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </Unlocked>
  );
}

const COIN_LABELS: Record<ReceiveCoin, string> = {
  TXC: "TEXITcoin (TXC)",
  ISK: "ISK",
  BTC: "Bitcoin (BTC)",
  LTC: "Litecoin (LTC)",
  DOGE: "Dogecoin (DOGE)",
  BCH: "Bitcoin Cash (BCH)",
  DASH: "Dash (DASH)",
  EVM: "Ethereum / EVM",
  ZCU: "ZeroChill (ZCU)",
  TRON: "TRON",
  SOL: "Solana (SOL)",
};

/** Single public address QR for one network; display only, nothing is paired or saved. */
function AddressPicker({ words, passphrase }: { words: string; passphrase: string }) {
  const [coin, setCoin] = useState<ReceiveCoin>("EVM");
  const [addr, setAddr] = useState<{ coin: ReceiveCoin; value: ReceivingAddress } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    setErr("");
    receivingAddress(words, passphrase, coin)
      .then((value) => live && setAddr({ coin, value }))
      .catch(() => live && setErr("Could not derive this address."));
    return () => {
      live = false;
    };
  }, [words, passphrase, coin]);
  const shown = addr?.coin === coin ? addr.value : null;
  return (
    <div className="flex flex-col items-center gap-2">
      <Label htmlFor="address-coin" className="text-sm font-medium">
        Single address QR
      </Label>
      <Select value={coin} onValueChange={(v) => setCoin(v as ReceiveCoin)}>
        <SelectTrigger id="address-coin" className="w-60">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {RECEIVE_COINS.map((c) => (
            <SelectItem key={c} value={c}>
              {COIN_LABELS[c]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {err ? (
        <p className="text-sm text-destructive">{err}</p>
      ) : !shown ? (
        <p className="text-sm text-muted-foreground">Working…</p>
      ) : (
        <>
          <QrCode value={shown.address} size={220} />
          <p className="break-all text-center font-mono text-xs select-text">{shown.address}</p>
          <p className="text-xs text-muted-foreground">
            {shown.path} · {shown.format}
          </p>
          <p className="text-center text-xs text-muted-foreground">
            Just this one address — nothing is linked or imported.
          </p>
        </>
      )}
    </div>
  );
}
