import { streamResponse, GatewayError } from "@lovable.dev/ai-gateway";
import { MERCHANT } from "./demo-data";
import { availableCents, type SourceFeatures } from "./features";
import { quoteSplitPayment, SPLIT_MIN_ALLOCATION_CENTS } from "./split-payment-quote";

export type ProposedLine = { sourceId: string; amountCents: number; reason: string };
export type Proposal = { lines: ProposedLine[]; summary: string; by: "ai" | "rules-fallback"; repaired: boolean };

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "lines"],
  properties: {
    summary: { type: "string" },
    lines: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["sourceId", "amountCents", "reason"],
        properties: { sourceId: { type: "string" }, amountCents: { type: "integer" }, reason: { type: "string" } },
      },
    },
  },
} as const;

const RULES = `Split Pay rules (enforced afterwards by the fee engine):
- Purchase must be fully covered; amounts are whole cents; total must equal the purchase exactly.
- Every card used carries at least 100 cents; a card may be 0 (excluded) but at least two cards must be used.
- Each card's amount plus its fees must fit its available funds.
- Funding fees: credit 3.00%; debit 2.90% + 30¢. A tiered convenience fee is shared pro rata.`;

function buildPrompt(amountCents: number, sources: SourceFeatures[]) {
  const ctx = sources.map((s) => ({
    sourceId: s.id, name: s.name, cardType: s.cardType, availableCentsEstimate: availableCents(s),
    features: Object.fromEntries(s.features.map((f) => [`${f.name} (${f.window}, ${f.unit})`, f.value])),
  }));
  return `You are Adina, a split-pay agent. Propose how to split a ${(amountCents / 100).toFixed(2)} USD purchase at ${MERCHANT.name} (category ${MERCHANT.category}) across the shopper's cards.
Use ONLY the features given. If only lifetime features are present, you have no view of today's balances: keep the split balanced across all cards, nudged lightly by rewards and APR.
If recent features are present, protect the shopper: avoid overdrafts (checking_balance minus pending_debits_total, and days_until_payday), avoid pushing utilization high or onto a card right before statement close, and prefer rewards when safe.
Give one plain-language reason per card (max 18 words, cite the specific numbers that drove it, no jargon). Include every card, even if 0.
${RULES}
Context: ${JSON.stringify(ctx)}`;
}

// Fix rounding, clamp tiny lines, and make the sum exact; the engine then validates.
function normalize(amountCents: number, lines: ProposedLine[], sources: SourceFeatures[]) {
  let repaired = false;
  const out = sources.map((s) => {
    const l = lines.find((x) => x.sourceId === s.id);
    let amt = Math.max(0, Math.round(l?.amountCents ?? 0));
    if (amt > 0 && amt < SPLIT_MIN_ALLOCATION_CENTS) { amt = 0; repaired = true; }
    return { sourceId: s.id, amountCents: amt, reason: l?.reason ?? "Not used for this purchase." };
  });
  const diff = amountCents - out.reduce((s, l) => s + l.amountCents, 0);
  if (diff !== 0) {
    repaired = true;
    const target = [...out].sort((a, b) => b.amountCents - a.amountCents)[0];
    if (target) target.amountCents += diff;
  }
  return { lines: out, repaired };
}

const fv = (s: SourceFeatures, n: string) => s.features.find((f) => f.name === n)?.value;
const money = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Deterministic, context-aware policy used when the AI step is unavailable.
export function rulesFallback(amountCents: number, sources: SourceFeatures[]): ProposedLine[] {
  const recent = sources.some((s) => fv(s, "checking_balance") !== undefined || fv(s, "utilization") !== undefined);
  const amounts = new Map<string, number>();
  const reasons = new Map<string, string>();
  if (!recent) {
    const weights = sources.map((s) => 1 + (fv(s, "reward_rate_for_mcc") ?? 0) / 100);
    const sum = weights.reduce((a, b) => a + b, 0);
    sources.forEach((s, i) => {
      amounts.set(s.id, Math.round((amountCents * (weights[i] ?? 1)) / sum / 100) * 100);
      reasons.set(s.id, s.cardType === "debit"
        ? `Average balance ${money(fv(s, "avg_daily_balance") ?? 0)} looks healthy, so it takes an even share.`
        : `${fv(s, "reward_rate_for_mcc") ?? 0}% back here and ${fv(s, "avg_utilization") ?? 0}% typical usage — an even share.`);
    });
  } else {
    let left = amountCents;
    for (const s of sources.filter((x) => x.cardType === "debit")) {
      const spendable = (fv(s, "checking_balance") ?? 0) - (fv(s, "pending_debits_total") ?? 0);
      const days = fv(s, "days_until_payday") ?? 0;
      const daily = (fv(s, "avg_monthly_spend") ?? 0) / 30 || 40;
      const safe = Math.max(0, spendable - days * daily);
      let amt = Math.min(left, Math.floor(safe) * 100);
      if (amt < 100) amt = 0;
      amounts.set(s.id, amt);
      left -= amt;
      reasons.set(s.id, amt === 0
        ? `Only ${money(spendable)} left after ${money(fv(s, "pending_debits_total") ?? 0)} pending rent; payday is ${days} days away — kept off to avoid an overdraft.`
        : `${money(spendable)} spendable after pending debits; keeps ${days} days of cushion until payday.`);
    }
    const credits = sources.filter((x) => x.cardType === "credit");
    const score = credits.map((s) => {
      const limit = fv(s, "credit_limit") ?? 0;
      const head = Math.max(0, limit * 0.3 - (limit * (fv(s, "utilization") ?? 0)) / 100);
      const closing = (fv(s, "days_to_statement_close") ?? 30) <= 3 ? 0.25 : 1;
      return Math.max(0.05, (head / 100) * closing * (1 + (fv(s, "reward_rate_for_mcc") ?? 0) / 10));
    });
    const total = score.reduce((a, b) => a + b, 0);
    credits.forEach((s, i) => amounts.set(s.id, Math.max(100, Math.round((left * (score[i] ?? 0)) / total / 100) * 100)));
    credits.forEach((s) => {
      const u = fv(s, "utilization") ?? 0;
      const close = fv(s, "days_to_statement_close") ?? 0;
      reasons.set(s.id, u >= 50 || close <= 3
        ? `${u}% used and statement closes in ${close} days — only a small share despite ${fv(s, "reward_rate_for_mcc") ?? 0}% back.`
        : `Only ${u}% used, ${close} days until statement close, ${fv(s, "reward_rate_for_mcc") ?? 0}% back — takes the bulk.`);
    });
  }
  const lines = sources.map((s) => ({ sourceId: s.id, amountCents: amounts.get(s.id) ?? 0, reason: reasons.get(s.id) ?? "" }));
  const diff = amountCents - lines.reduce((a, l) => a + l.amountCents, 0);
  const big = [...lines].sort((a, b) => b.amountCents - a.amountCents)[0];
  if (big) big.amountCents += diff;
  return lines;
}

export function engineSources(sources: SourceFeatures[]) {
  return sources.map((s) => ({ id: s.id, name: s.name, cardType: s.cardType, availableCents: availableCents(s) }));
}

export function tryQuote(amountCents: number, lines: ProposedLine[], sources: SourceFeatures[]) {
  const allocations = lines.filter((l) => l.amountCents > 0).map(({ sourceId, amountCents: a }) => ({ sourceId, amountCents: a }));
  return quoteSplitPayment(amountCents, allocations, engineSources(sources));
}

export async function proposeSplit(amountCents: number, sources: SourceFeatures[]): Promise<Proposal & { aiError?: string }> {
  let aiError: string | undefined;
  try {
    const stream = await streamResponse({
      model: "openai/gpt-6-astra",
      input: [{ role: "user", content: buildPrompt(amountCents, sources) }],
      text: { format: { type: "json_schema", name: "split_proposal", schema: SCHEMA, strict: true } },
    });
    let text = "";
    for await (const ev of stream) if (ev.type === "response.output_text.delta") text += ev.delta;
    const parsed = JSON.parse(text) as { summary: string; lines: ProposedLine[] };
    const { lines, repaired } = normalize(amountCents, parsed.lines, sources);
    tryQuote(amountCents, lines, sources); // throws if the rules engine rejects it
    return { lines, summary: parsed.summary, by: "ai", repaired };
  } catch (e) {
    aiError = e instanceof GatewayError ? `AI unavailable (${e.code})` : e instanceof Error ? e.message : "AI proposal rejected";
    console.error("proposeSplit", e);
  }
  const lines = rulesFallback(amountCents, sources);
  const recent = sources.some((s) => fv(s, "checking_balance") !== undefined);
  const summary = recent
    ? "Recent context shows pending debits ahead of payday, so the purchase moves onto credit with headroom."
    : "With lifetime history only, every card looks comfortable, so the purchase is split about evenly.";
  return { lines, summary, by: "rules-fallback", repaired: false, ...(aiError ? { aiError } : {}) };
}
