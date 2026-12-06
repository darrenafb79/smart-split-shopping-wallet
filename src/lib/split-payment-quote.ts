// Copied verbatim from adinafinance supabase/functions/_shared/split-payment-quote.ts — keep in sync.
export type SplitCardType = "credit" | "debit" | "bank" | "prepaid";
export type SplitSource = { id: string; name: string; cardType?: SplitCardType; availableCents?: number };
export type SplitAllocation = { sourceId: string; amountCents: number };

// Published US domestic online card pricing: https://stripe.com/pricing.
// Simulation assumptions, not account-specific verified pricing or payment authority.
export const SPLIT_MIN_ALLOCATION_CENTS = 100;
export function splitConvenienceFeeCents(amountCents: number): number {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > 100_000_000) throw new Error("Enter a positive whole-cent purchase amount within the supported limit.");
  // Cent-contiguous tiers: $25.01 starts the next band, with no fractional-dollar gaps.
  const [bps, minimum] = amountCents <= 2500 ? [500, 50] : amountCents <= 5000 ? [350, 125] : amountCents <= 10000 ? [250, 175] : amountCents <= 20000 ? [200, 250] : [150, 400];
  return Math.max(minimum, Math.round(amountCents * bps / 10000));
}

// One merchant-facing virtual card for principal only; fees are collected separately.
export function quoteSplitPayment(amountCents: number, allocations: SplitAllocation[], sources: SplitSource[]) {
  const convenienceFeeCents = splitConvenienceFeeCents(amountCents);
  if (allocations.length < 2) throw new Error("Select at least two payment methods.");
  if (new Set(allocations.map(a => a.sourceId)).size !== allocations.length) throw new Error("Each payment method can appear only once.");
  if (allocations.some(a => !Number.isSafeInteger(a.amountCents) || a.amountCents < SPLIT_MIN_ALLOCATION_CENTS)) throw new Error("Every selected card requires at least $1.00 in whole cents.");
  if (allocations.reduce((sum, a) => sum + a.amountCents, 0) !== amountCents) throw new Error("Allocations must equal the payment amount.");
  const shares = allocations.map(a => Math.floor(convenienceFeeCents * a.amountCents / amountCents));
  const order = allocations.map((a, i) => ({ i, remainder: (convenienceFeeCents * a.amountCents) % amountCents })).sort((a, b) => b.remainder - a.remainder || a.i - b.i);
  const remainder = convenienceFeeCents - shares.reduce((sum, v) => sum + v, 0);
  for (let i = 0; i < remainder; i++) {
    const row = order[i];
    if (row) shares[row.i] = (shares[row.i] ?? 0) + 1;
  }
  const lines = allocations.map((a, i) => {
    const source = sources.find(s => s.id === a.sourceId);
    if (!source) throw new Error("A selected payment method is unavailable.");
    const cardType = source.cardType ?? "credit";
    if (!["credit", "debit", "bank", "prepaid"].includes(cardType)) throw new Error("A selected payment method has an unsupported card type.");
    const fundingFeeCents = cardType === "credit" ? Math.round(a.amountCents * 300 / 10000) : Math.round(a.amountCents * 290 / 10000) + 30;
    const feeCents = fundingFeeCents + (shares[i] ?? 0);
    const totalCents = a.amountCents + feeCents;
    if (source.availableCents !== undefined && (!Number.isSafeInteger(source.availableCents) || source.availableCents < 0 || totalCents > source.availableCents)) throw new Error(`${source.name} has insufficient available funds including fees.`);
    return { ...a, name: source.name, cardType, fundingFeeCents, convenienceFeeCents: shares[i] ?? 0, feeCents, totalCents };
  });
  const fundingFeeCents = lines.reduce((sum, line) => sum + line.fundingFeeCents, 0);
  const feeCents = fundingFeeCents + convenienceFeeCents;
  return { amountCents, virtualCardAmountCents: amountCents, convenienceFeeCents, adinaCents: convenienceFeeCents, fundingFeeCents, feeCents, totalCents: amountCents + feeCents, lines, liveCollectionEnabled: false as const };
}