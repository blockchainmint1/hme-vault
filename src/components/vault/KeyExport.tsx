import { useEffect, useState } from "react";
import { Fingerprint, KeyRound, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QrCode } from "@/components/wallet/QrCode";
import { CredentialInput } from "@/components/vault/CredentialInput";
import { useVault } from "@/lib/vault/vault-context";
import { confirmWithBiometric, getBiometricStatus } from "@/lib/native/biometric";
import { REVEAL_HIDE_MS, type SeedEntry } from "@/lib/vault/seeds";
import {
  annotateKeyExport,
  DEFAULT_KEY_PATH,
  KEY_COINS,
  MAX_KEY_EXPORT_NAME,
  MAX_KEY_EXPORT_NOTES,
  normalizeKeyPath,
  pathHasSoftStep,
  peelPrivateKey,
  recordKeyExport,
  softPathAccount,
  type KeyCoin,
  type KeyExportRecord,
  type PeeledKey,
} from "@/lib/vault/key-export";

const COIN_LABELS: Record<KeyCoin, string> = {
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
};

const HARDENED_NOTE =
  "Default paths are hardened: this key can't be combined with a pairing code to reach other addresses. Your paired wallet won't show this address; use the address shown here.";

/** The exact sentence the owner must tick for a path with a non-hardened step. */
function softPathAcknowledgement(coin: KeyCoin, path: string): string {
  const account = softPathAccount(path);
  const scope =
    account === null
      ? `every address on the same branch of ${COIN_LABELS[coin]}`
      : `every address in account ${account} of ${COIN_LABELS[coin]}`;
  return `I understand that anyone holding this key plus this seed's pairing code can spend ${scope} on this seed`;
}

const ACCOUNT_WARNING =
  "This path is an ordinary address key. Anyone who holds it together with a watch-only pairing code from this seed (for example a wallet you paired) can work out every other key in the same account. Treat that whole account as shared, not just this address.";

/**
 * Shows one private key as a QR after the owner confirms, and keeps a record
 * (never the key) inside the locked vault. The key lives in this component's
 * memory only and is dropped on hide, after 60 seconds, or when Vault locks.
 */
export function KeyExport({ seed }: { seed: SeedEntry }) {
  const { seeds, save, checkPassword } = useVault();
  const [open, setOpen] = useState(false);
  const [coin, setCoin] = useState<KeyCoin>("TXC");
  const [path, setPath] = useState(DEFAULT_KEY_PATH.TXC);
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmName, setConfirmName] = useState("");
  const [cred, setCred] = useState("");
  const [softOk, setSoftOk] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [bio, setBio] = useState(false);
  const [shown, setShown] = useState<PeeledKey | null>(null);
  const [editing, setEditing] = useState<KeyExportRecord | null>(null);

  useEffect(() => {
    getBiometricStatus().then((s) => setBio(s.enabled));
  }, []);

  function close() {
    setShown(null);
    setOpen(false);
    setName("");
    setNotes("");
    setConfirmName("");
    setCred("");
    setSoftOk(false);
    setErr("");
  }

  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(close, REVEAL_HIDE_MS);
    return () => clearTimeout(t);
  }, [shown]);

  let cleanPath = "";
  let soft = false;
  try {
    cleanPath = normalizeKeyPath(path);
    soft = pathHasSoftStep(cleanPath);
  } catch {
    cleanPath = "";
  }
  const ready = cleanPath !== "" && confirmName === seed.name && !busy && (!soft || softOk);

  async function reveal() {
    setErr("");
    setBusy(true);
    try {
      const key = await peelPrivateKey(seed, coin, cleanPath, {
        acknowledgeSoftPath: soft && softOk,
      });
      // Record first: if the record can't be saved, the key is not shown.
      await save(
        recordKeyExport(seeds, seed.id, {
          id: crypto.randomUUID(),
          coin: key.coin,
          path: key.path,
          address: key.address,
          publicKey: key.publicKey,
          at: Date.now(),
          name,
          ...(notes.trim() ? { notes } : {}),
        }),
      );
      setConfirmName("");
      setShown(key);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const records = [...(seed.keyExports ?? [])].reverse();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Export one private key</CardTitle>
        <CardDescription>
          Shows the private key for a single address as a QR. Whoever scans it can spend from that
          address, and Vault can't take it back. The recovery words stay here.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!open && !shown && (
          <Button variant="outline" onClick={() => setOpen(true)}>
            <KeyRound className="h-4 w-4 mr-1.5" />
            Export one private key
          </Button>
        )}

        {open && !shown && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              const ok = checkPassword(cred);
              setCred("");
              if (!ok) return setErr("Wrong password.");
              void reveal();
            }}
          >
            <Label htmlFor="kx-coin">Network</Label>
            <Select
              value={coin}
              onValueChange={(v) => {
                const next = v as KeyCoin;
                if (path === DEFAULT_KEY_PATH[coin]) setPath(DEFAULT_KEY_PATH[next]);
                setCoin(next);
                setSoftOk(false);
              }}
            >
              <SelectTrigger id="kx-coin">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KEY_COINS.map((c) => (
                  <SelectItem key={c} value={c}>
                    {COIN_LABELS[c]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Label htmlFor="kx-path">Derivation path</Label>
            <Input
              id="kx-path"
              className="font-mono"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={path}
              onChange={(e) => {
                setPath(e.target.value);
                setSoftOk(false);
              }}
            />
            <p className="text-xs text-muted-foreground">{HARDENED_NOTE}</p>
            {!cleanPath && (
              <p className="text-sm text-destructive">Enter a path like m/44'/60'/0'/0/0.</p>
            )}
            {soft && (
              <>
                <p className="text-xs text-destructive">{ACCOUNT_WARNING}</p>
                <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2">
                  <Checkbox
                    id="kx-soft"
                    className="mt-0.5"
                    checked={softOk}
                    onCheckedChange={(v) => setSoftOk(v === true)}
                  />
                  <Label htmlFor="kx-soft" className="text-xs leading-snug text-destructive">
                    {softPathAcknowledgement(coin, cleanPath)}
                  </Label>
                </div>
              </>
            )}
            <Label htmlFor="kx-name">Name for your record (optional)</Label>
            <Input
              id="kx-name"
              value={name}
              maxLength={MAX_KEY_EXPORT_NAME}
              onChange={(e) => setName(e.target.value)}
            />
            <Label htmlFor="kx-notes">Notes (optional): who has it, and why</Label>
            <Textarea
              id="kx-notes"
              value={notes}
              maxLength={MAX_KEY_EXPORT_NOTES}
              onChange={(e) => setNotes(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Never paste the private key here.</p>
            <Label htmlFor="kx-confirm">Type “{seed.name}” to confirm</Label>
            <Input
              id="kx-confirm"
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
            />
            <Label htmlFor="kx-pw">Vault password or hidden coin QR</Label>
            <CredentialInput
              id="kx-pw"
              type="password"
              value={cred}
              onChange={(e) => setCred(e.target.value)}
            />
            {err && <p className="text-sm text-destructive">{err}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={!ready || !cred}>
                {busy ? "Working…" : "Show private key QR"}
              </Button>
              {bio && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={!ready}
                  onClick={async () => {
                    if (await confirmWithBiometric("Export one private key", checkPassword))
                      void reveal();
                  }}
                >
                  <Fingerprint className="h-4 w-4 mr-1.5" />
                  Use fingerprint
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={close}>
                Cancel
              </Button>
            </div>
          </form>
        )}

        {shown && (
          <div className="flex flex-col items-center gap-2">
            <p className="text-sm font-medium">
              Private key · {COIN_LABELS[shown.coin]} · {shown.privateKeyFormat}
            </p>
            <QrCode value={shown.privateKey} size={260} />
            <p className="text-center text-xs text-destructive">
              Anyone who sees this code can spend from this address. Hides in 60 seconds.
            </p>
            <dl className="w-full space-y-2 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Address · {shown.addressFormat}</dt>
                <dd className="break-all font-mono select-text">{shown.address}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Public key</dt>
                <dd className="break-all font-mono select-text">{shown.publicKey}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Path</dt>
                <dd className="font-mono">{shown.path}</dd>
              </div>
            </dl>
            {pathHasSoftStep(shown.path) && (
              <p className="text-xs text-destructive">{ACCOUNT_WARNING}</p>
            )}
            <Button variant="secondary" onClick={close}>
              Hide now
            </Button>
          </div>
        )}

        {records.length > 0 && (
          <div className="space-y-2 border-t pt-3">
            <p className="text-sm font-medium">Private keys exported</p>
            <p className="text-xs text-muted-foreground">
              A record only; the private keys are not stored here. It is kept in your encrypted
              vault and your backups.
            </p>
            <ul className="space-y-3">
              {records.map((k) =>
                editing?.id === k.id ? (
                  <li key={k.id} className="space-y-2 rounded-md border p-2">
                    <Label htmlFor="kx-edit-name">Name</Label>
                    <Input
                      id="kx-edit-name"
                      value={editing.name}
                      maxLength={MAX_KEY_EXPORT_NAME}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    />
                    <Label htmlFor="kx-edit-notes">Notes</Label>
                    <Textarea
                      id="kx-edit-notes"
                      value={editing.notes ?? ""}
                      maxLength={MAX_KEY_EXPORT_NOTES}
                      onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                    />
                    <p className="text-xs text-muted-foreground">
                      Never paste the private key here.
                    </p>
                    {err && <p className="text-sm text-destructive">{err}</p>}
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={async () => {
                          setErr("");
                          try {
                            await save(
                              annotateKeyExport(
                                seeds,
                                seed.id,
                                k.id,
                                editing.name,
                                editing.notes ?? "",
                              ),
                            );
                            setEditing(null);
                          } catch (x) {
                            setErr((x as Error).message);
                          }
                        }}
                      >
                        Save
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                    </div>
                  </li>
                ) : (
                  <li key={k.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 text-sm">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium break-words">{k.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {COIN_LABELS[k.coin]} · <span className="font-mono">{k.path}</span> ·{" "}
                        {new Date(k.at).toLocaleDateString()}
                      </p>
                      {k.soft && (
                        <p className="text-xs font-medium text-destructive">
                          Whole account exposed
                        </p>
                      )}
                      <p className="break-all font-mono text-xs select-text">{k.address}</p>
                      <p className="break-all font-mono text-xs text-muted-foreground select-text">
                        Public key {k.publicKey}
                      </p>
                      {k.notes && (
                        <p className="whitespace-pre-wrap break-words text-xs">{k.notes}</p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Edit ${k.name}`}
                      onClick={() => setEditing(k)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  </li>
                ),
              )}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
