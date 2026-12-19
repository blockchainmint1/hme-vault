import { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { GatherReview } from "@/lib/signer/tsd-gather";

export function GatherPaymentReview({
  review: r,
  onListEnd,
}: {
  review: GatherReview;
  onListEnd?: () => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const check = () => {
    const el = list.current;
    if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 4) onListEnd?.();
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(check, [r]);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          Gather TSD to your address #0 from “{r.seedName}”
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div>
          <p className="text-sm font-medium text-primary">
            All of these go to your own address #0.
          </p>
          <p className="break-all font-mono text-sm">{r.destination}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <span className="text-muted-foreground">TSD moved</span>
          <span className="text-right font-semibold">{r.totalTsdLabel}</span>
          <span className="text-muted-foreground">TXC moved</span>
          <span className="text-right">{r.totalTxcLabel}</span>
          <span className="text-muted-foreground">Total network fee</span>
          <span className="text-right font-semibold">{r.totalFeeLabel}</span>
        </div>
        <ol
          ref={list}
          onScroll={check}
          aria-label="Every payment in this group"
          className="max-h-72 space-y-2 overflow-y-auto rounded-md border p-2"
        >
          {r.rows.map((p, i) => (
            <li key={p.index} className="text-sm">
              <span className="text-muted-foreground">
                {i + 1}. Address #{p.index}
              </span>
              <span className="block font-medium">{p.tsdLabel}</span>
              <span className="block break-all font-mono text-xs">{p.from}</span>
              <span className="block text-xs text-muted-foreground">
                fee {p.feeLabel} · {p.txcLabel} to #0
              </span>
            </li>
          ))}
        </ol>
        {r.warnings.map((w) => (
          <p key={w} className="flex gap-2 rounded-md border border-destructive/50 p-2 text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
            {w}
          </p>
        ))}
      </CardContent>
    </Card>
  );
}
