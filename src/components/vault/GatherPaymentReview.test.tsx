import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { GatherPaymentReview } from "./GatherPaymentReview";
import { reviewGather } from "@/lib/signer/tsd-gather";
import { addressOf, gatherItem, gatherRequest, seeds } from "@/lib/signer/fixtures/tsd-gather";

describe("TSD gather review", () => {
  it("shows the destination, the totals and every payment's address, amount and fee", async () => {
    const holders = [1, 2, 3, 40, 999];
    const r = await reviewGather(
      gatherRequest(holders.map((holder) => gatherItem({ holder }))),
      seeds,
      "TXC",
    );
    const html = renderToStaticMarkup(<GatherPaymentReview review={r} />);
    expect(html).toContain("All of these go to your own address #0.");
    expect(html).toContain(addressOf(0));
    expect((html.match(/<li/g) ?? []).length).toBe(5);
    for (const h of holders) {
      expect(html).toContain(`Address #${h}<`);
      expect(html).toContain(addressOf(h));
    }
    expect((html.match(/400 TSD/g) ?? []).length).toBe(5);
    expect(html).toContain("2000 TSD");
    expect(html).toContain("0.0001 TXC");
    expect(html).toContain("fee 0.00002 TXC");
  });
});
