// Mirrors chalk/resolvers.py exactly. Used only when Chalk credentials are not configured,
// so the demo still runs; the response always says which source produced the features.
import { ACCOUNTS, AS_OF, CARD_TERMS, MERCHANT, PAYROLL, buildTransactions } from "./demo-data";

export type Window = "lifetime" | "7d" | "24h";
export type FeatureValue = { name: string; value: number; window: Window; unit: "usd" | "pct" | "days" | "count" };
export type SourceFeatures = { id: string; name: string; cardType: "debit" | "credit"; features: FeatureValue[] };

const LIFETIME_DAYS = 120;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
const r2 = (v: number) => Math.round(v * 100) / 100;

export const FEATURE_OUTPUTS: Record<"debit" | "credit", Array<{ name: string; window: Window; unit: FeatureValue["unit"] }>> = {
  debit: [
    { name: "avg_daily_balance", window: "lifetime", unit: "usd" },
    { name: "avg_monthly_spend", window: "lifetime", unit: "usd" },
    { name: "spend_7d", window: "7d", unit: "usd" },
    { name: "min_balance_7d", window: "7d", unit: "usd" },
    { name: "checking_balance", window: "24h", unit: "usd" },
    { name: "pending_debits_total", window: "24h", unit: "usd" },
    { name: "spend_24h", window: "24h", unit: "usd" },
    { name: "days_until_payday", window: "24h", unit: "days" },
  ],
  credit: [
    { name: "credit_limit", window: "lifetime", unit: "usd" },
    { name: "avg_utilization", window: "lifetime", unit: "pct" },
    { name: "apr", window: "lifetime", unit: "pct" },
    { name: "reward_rate_for_mcc", window: "lifetime", unit: "pct" },
    { name: "spend_7d", window: "7d", unit: "usd" },
    { name: "utilization", window: "24h", unit: "pct" },
    { name: "spend_24h", window: "24h", unit: "usd" },
    { name: "days_to_statement_close", window: "24h", unit: "days" },
  ],
};

export function computeLocalFeatures(recentContext: boolean): SourceFeatures[] {
  const txns = buildTransactions();
  return ACCOUNTS.map((acct) => {
    const mine = txns.filter((t) => t.account_id === acct.account_id);
    const posted = mine.filter((t) => !t.pending);
    const spendSince = (days: number) => r2(mine.filter((t) => t.amount > 0 && dayDiff(AS_OF, t.date) < days).reduce((s, t) => s + t.amount, 0));
    const values: Record<string, number> = {};
    if (acct.type === "depository") {
      // Walk balance backwards from today's posted balance to get daily balances.
      let bal = acct.balances.current;
      const daily: number[] = [];
      for (let back = 0; back < LIFETIME_DAYS; back++) {
        const day = new Date(Date.parse(`${AS_OF}T00:00:00Z`) - back * 86400000).toISOString().slice(0, 10);
        daily.push(bal);
        bal += posted.filter((t) => t.date === day).reduce((s, t) => s + t.amount, 0);
      }
      const pending = r2(mine.filter((t) => t.pending && t.amount > 0).reduce((s, t) => s + t.amount, 0));
      const sinceLast = dayDiff(AS_OF, PAYROLL.lastPaid);
      values["avg_daily_balance"] = r2(daily.reduce((s, v) => s + v, 0) / daily.length);
      values["avg_monthly_spend"] = r2((posted.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0) / LIFETIME_DAYS) * 30);
      values["spend_7d"] = spendSince(7);
      values["min_balance_7d"] = r2(Math.min(...daily.slice(0, 7)) - pending);
      values["checking_balance"] = acct.balances.current;
      values["pending_debits_total"] = pending;
      values["spend_24h"] = spendSince(1);
      values["days_until_payday"] = PAYROLL.cadenceDays - (sinceLast % PAYROLL.cadenceDays);
    } else {
      const terms = CARD_TERMS[acct.account_id];
      const limit = acct.balances.limit ?? 0;
      const monthly = (posted.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0) / LIFETIME_DAYS) * 30;
      const closeDay = terms?.statementCloseDay ?? 1;
      const dom = Number(AS_OF.slice(8, 10));
      values["credit_limit"] = limit;
      values["avg_utilization"] = r2((monthly / limit) * 100);
      values["apr"] = terms?.apr ?? 0;
      values["reward_rate_for_mcc"] = r2((terms?.rewards[MERCHANT.category] ?? 0.01) * 100);
      values["spend_7d"] = spendSince(7);
      values["utilization"] = r2((acct.balances.current / limit) * 100);
      values["spend_24h"] = spendSince(1);
      values["days_to_statement_close"] = closeDay >= dom ? closeDay - dom : 31 - dom + closeDay;
    }
    const kind = acct.type === "depository" ? "debit" : "credit";
    const features = FEATURE_OUTPUTS[kind]
      .filter((f) => recentContext || f.window === "lifetime")
      .map((f) => ({ ...f, value: values[f.name] ?? 0 }));
    return { id: acct.account_id, name: `${acct.name} ••${acct.mask}`, cardType: kind, features };
  });
}

export const featureValue = (s: SourceFeatures, name: string) => s.features.find((f) => f.name === name)?.value;

// Spendable today, as the split engine's availableCents.
export function availableCents(s: SourceFeatures): number {
  if (s.cardType === "debit") {
    const bal = featureValue(s, "checking_balance");
    const pending = featureValue(s, "pending_debits_total");
    const base = bal !== undefined ? bal - (pending ?? 0) : (featureValue(s, "avg_daily_balance") ?? 0);
    return Math.max(0, Math.round(base * 100));
  }
  const limit = featureValue(s, "credit_limit") ?? 0;
  const util = featureValue(s, "utilization") ?? featureValue(s, "avg_utilization") ?? 0;
  return Math.max(0, Math.round(limit * (1 - util / 100) * 100));
}
