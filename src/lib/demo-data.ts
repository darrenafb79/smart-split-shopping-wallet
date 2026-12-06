// Demo shopper built in the shape of Plaid sandbox data (/accounts/get + /transactions/sync).
// Fixed "as of" date so the demo is reproducible.
export const AS_OF = "2026-12-06";

export type PlaidAccount = {
  account_id: string;
  name: string;
  mask: string;
  type: "depository" | "credit";
  subtype: "checking" | "credit card";
  balances: { current: number; available: number | null; limit: number | null };
};

export type PlaidTransaction = {
  transaction_id: string;
  account_id: string;
  amount: number; // Plaid convention: positive = money out
  date: string;
  name: string;
  pending: boolean;
  personal_finance_category: { primary: string };
};

export const ACCOUNTS: PlaidAccount[] = [
  { account_id: "chk_plaid_0000", name: "Plaid Checking", mask: "0000", type: "depository", subtype: "checking", balances: { current: 1642.0, available: 192.0, limit: null } },
  { account_id: "cc_plaid_3333", name: "Plaid Credit Card", mask: "3333", type: "credit", subtype: "credit card", balances: { current: 610.0, available: 4390.0, limit: 5000 } },
  { account_id: "cc_rewards_7781", name: "Rewards Visa", mask: "7781", type: "credit", subtype: "credit card", balances: { current: 1890.0, available: 1110.0, limit: 3000 } },
];

// Card terms Plaid's /liabilities/get would return, plus issuer reward tables.
export const CARD_TERMS: Record<string, { apr: number; statementCloseDay: number; rewards: Record<string, number> }> = {
  cc_plaid_3333: { apr: 24.99, statementCloseDay: 18, rewards: { GENERAL_MERCHANDISE: 0.015, FOOD_AND_DRINK: 0.015 } },
  cc_rewards_7781: { apr: 19.99, statementCloseDay: 8, rewards: { GENERAL_MERCHANDISE: 0.03, FOOD_AND_DRINK: 0.02 } },
};

export const PAYROLL = { accountId: "chk_plaid_0000", amount: 880, cadenceDays: 14, lastPaid: "2026-11-25" };

export const MERCHANT = { name: "Northwind Outfitters", item: "Trailhead 28L daypack", category: "GENERAL_MERCHANDISE", amountCents: 12900 };

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Deterministic 120-day history (seeded, no Math.random) so features are stable.
export function buildTransactions(): PlaidTransaction[] {
  let seed = 7;
  const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const out: PlaidTransaction[] = [];
  let n = 0;
  const push = (account_id: string, amount: number, date: string, name: string, cat: string, pending = false) =>
    out.push({ transaction_id: `txn_${++n}`, account_id, amount: Math.round(amount * 100) / 100, date, name, pending, personal_finance_category: { primary: cat } });
  for (let back = 120; back >= 0; back--) {
    const date = addDays(AS_OF, -back);
    const dom = Number(date.slice(8, 10));
    if (rand() < 0.45) push("chk_plaid_0000", 8 + rand() * 40, date, "Corner Market", "FOOD_AND_DRINK");
    if (rand() < 0.3) push("cc_plaid_3333", 12 + rand() * 70, date, "Sparrow Coffee & Co", "FOOD_AND_DRINK");
    if (rand() < 0.25) push("cc_rewards_7781", 20 + rand() * 110, date, "Bay Hardware", "GENERAL_MERCHANDISE");
    if (dom === 5 && date !== "2026-12-05") push("chk_plaid_0000", 1450, date, "Maple Court Apartments RENT", "RENT_AND_UTILITIES");
    if (dom === 12) push("chk_plaid_0000", 96, date, "City Power & Light", "RENT_AND_UTILITIES");
  }
  for (let d = PAYROLL.lastPaid; d >= addDays(AS_OF, -120); d = addDays(d, -PAYROLL.cadenceDays))
    push("chk_plaid_0000", -PAYROLL.amount, d, "GUSTO PAYROLL", "INCOME");
  // This month's rent is still pending, and two recent card swipes.
  push("chk_plaid_0000", 1450, "2026-12-05", "Maple Court Apartments RENT", "RENT_AND_UTILITIES", true);
  push("chk_plaid_0000", 38.4, "2026-12-06", "Corner Market", "FOOD_AND_DRINK", true);
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
