import { describe, expect, it } from "vitest";
import { quoteSplitPayment } from "@/lib/split-payment-quote";
import { availableCents, computeLocalFeatures } from "@/lib/features";
import { engineSources, rulesFallback, tryQuote } from "@/lib/agent.server";

describe("split pay rules", () => {
  it("rejects a card under $1", () => {
    expect(() => quoteSplitPayment(12900, [{ sourceId: "a", amountCents: 50 }, { sourceId: "b", amountCents: 12850 }], [{ id: "a", name: "A" }, { id: "b", name: "B" }])).toThrow(/\$1.00/);
  });
  it("debit costs 2.9% + 30c, credit 3%", () => {
    const q = quoteSplitPayment(10000, [{ sourceId: "d", amountCents: 5000 }, { sourceId: "c", amountCents: 5000 }], [{ id: "d", name: "D", cardType: "debit" }, { id: "c", name: "C", cardType: "credit" }]);
    expect(q.lines[0]?.fundingFeeCents).toBe(175);
    expect(q.lines[1]?.fundingFeeCents).toBe(150);
  });
  it("recent context exposes pending rent: debit spendable drops to under $200", () => {
    const debitOn = computeLocalFeatures(true).find((s) => s.cardType === "debit")!;
    const debitOff = computeLocalFeatures(false).find((s) => s.cardType === "debit")!;
    expect(availableCents(debitOn)).toBeLessThan(20000);
    expect(availableCents(debitOff)).toBeGreaterThan(availableCents(debitOn));
  });
  it("rules fallback always passes the engine", () => {
    for (const recent of [true, false]) {
      const s = computeLocalFeatures(recent);
      expect(() => tryQuote(12900, rulesFallback(12900, s), s)).not.toThrow();
      expect(engineSources(s)).toHaveLength(3);
    }
  });
  it("recent demo context has exactly $1,488.40 pending and payday 3 days away", () => {
    const debit = computeLocalFeatures(true).find((s) => s.cardType === "debit")!;
    expect(debit.features.find((f) => f.name === "pending_debits_total")?.value).toBe(1488.4);
    expect(debit.features.find((f) => f.name === "days_until_payday")?.value).toBe(3);
  });
  it("recent context keeps debit at $0 and puts $128 / $1 on credit", () => {
    const lines = rulesFallback(12900, computeLocalFeatures(true));
    expect(lines.map((l) => l.amountCents)).toEqual([0, 12800, 100]);
  });
  it("lifetime context splits $129 into $42 / $43 / $44", () => {
    const lines = rulesFallback(12900, computeLocalFeatures(false));
    expect(lines.map((l) => l.amountCents)).toEqual([4200, 4300, 4400]);
  });
});
