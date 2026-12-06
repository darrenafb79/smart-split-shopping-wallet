import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CreditCard, Sparkles, ShieldCheck, Database, Loader2, AlertTriangle, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { approveSplit, runSplitAgent } from "@/lib/split.functions";
import { quoteSplitPayment, SPLIT_MIN_ALLOCATION_CENTS } from "@/lib/split-payment-quote";
import { MERCHANT } from "@/lib/demo-data";
import { cn } from "@/lib/utils";

type RunResult = Awaited<ReturnType<typeof runSplitAgent>>;
type Line = RunResult["proposal"]["lines"][number];
type Approval = Awaited<ReturnType<typeof approveSplit>>;

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const BAR = ["bg-primary", "bg-accent", "bg-warning"];
const FEATURE_LABELS: Record<string, string> = {
  avg_daily_balance: "Avg daily balance",
  avg_monthly_spend: "Avg monthly spend",
  spend_7d: "Spend",
  min_balance_7d: "Min balance",
  checking_balance: "Checking balance",
  pending_debits_total: "Pending debits",
  spend_24h: "Spend",
  days_until_payday: "Days to payday",
  credit_limit: "Credit limit",
  avg_utilization: "Avg utilization",
  apr: "APR",
  reward_rate_for_mcc: "Category rewards",
  utilization: "Utilization",
  days_to_statement_close: "Days to close",
};

function rebalance(lines: Line[], idx: number, next: number, total: number): Line[] {
  const out = lines.map((l) => ({ ...l }));
  const cur = out[idx];
  if (!cur) return lines;
  const clamped = Math.max(0, Math.min(total, Math.round(next)));
  let delta = clamped - cur.amountCents;
  cur.amountCents = clamped;
  // Take/give the difference from the other cards, largest first.
  const others = out.map((l, i) => ({ l, i })).filter((x) => x.i !== idx).sort((a, b) => b.l.amountCents - a.l.amountCents);
  for (const { l } of delta > 0 ? others : [...others].reverse()) {
    if (delta === 0) break;
    const take = delta > 0 ? Math.min(delta, l.amountCents) : delta;
    l.amountCents -= take;
    delta -= take;
  }
  if (delta !== 0) cur.amountCents -= delta;
  return out;
}

function quoteFor(run: RunResult, lines: Line[]) {
  try {
    const allocations = lines.filter((l) => l.amountCents > 0).map((l) => ({ sourceId: l.sourceId, amountCents: l.amountCents }));
    return { ok: true as const, quote: quoteSplitPayment(MERCHANT.amountCents, allocations, run.engineSources) };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : "Invalid split" };
  }
}

export function SplitPayDemo() {
  const run = useServerFn(runSplitAgent);
  const approve = useServerFn(approveSplit);
  const [runs, setRuns] = useState<{ off?: RunResult; on?: RunResult }>({});
  const [edits, setEdits] = useState<{ off?: Line[]; on?: Line[] }>({});
  const [recent, setRecent] = useState(true);
  const [approval, setApproval] = useState<Approval | null>(null);

  const agent = useMutation({
    mutationFn: async () => {
      const [off, on] = await Promise.all([run({ data: { recentContext: false } }), run({ data: { recentContext: true } })]);
      return { off, on };
    },
    onSuccess: (r) => {
      setRuns(r);
      setEdits({ off: r.off.proposal.lines, on: r.on.proposal.lines });
      setApproval(null);
    },
  });

  const key = recent ? "on" : "off";
  const active = runs[key];
  const lines = edits[key] ?? [];
  const live = useMemo(() => (active ? quoteFor(active, lines) : null), [active, lines]);

  const approveM = useMutation({
    mutationFn: () => approve({ data: { recentContext: recent, lines } }),
    onSuccess: setApproval,
  });

  return (
    <div className="min-h-screen">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2">
            <div className="grid size-8 place-items-center rounded-md bg-ink text-accent font-display text-lg">a</div>
            <span className="font-display text-xl">Adina <span className="text-muted-foreground">Split Pay Agent</span></span>
          </div>
          <span className="rounded-full border border-border px-3 py-1 font-mono text-xs text-muted-foreground">SANDBOX · no real charges</span>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-8 px-6 py-10 lg:grid-cols-[380px_minmax(0,1fr)]">
        {/* Checkout */}
        <section aria-label="Checkout" className="h-fit rounded-xl border border-border bg-card p-6 shadow-sm">
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Checkout · {MERCHANT.name}</p>
          <div className="mt-5 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="font-medium">{MERCHANT.item}</p>
              <p className="text-sm text-muted-foreground">Qty 1 · ships free</p>
            </div>
            <p className="font-mono">{usd(MERCHANT.amountCents)}</p>
          </div>
          <div className="my-5 border-t border-dashed border-border" />
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-muted-foreground">Total</span>
            <span className="font-display text-4xl">{usd(MERCHANT.amountCents)}</span>
          </div>
          <div className="mt-6 space-y-2 text-sm">
            <p className="text-muted-foreground">Demo shopper · synthetic Plaid-shaped data</p>
            {["Plaid Checking ••0000 · debit", "Plaid Credit Card ••3333", "Rewards Visa ••7781"].map((c) => (
              <div key={c} className="flex items-center gap-2 rounded-md bg-muted px-3 py-2"><CreditCard className="size-4 shrink-0" />{c}</div>
            ))}
          </div>
          <Button size="lg" className="mt-6 h-12 w-full text-base" onClick={() => agent.mutate()} disabled={agent.isPending}>
            {agent.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {agent.isPending ? "Adina is reading your context…" : "Let Adina split it"}
          </Button>
          {agent.isError && <p className="mt-3 text-sm text-destructive">The agent couldn't run. Try again.</p>}
        </section>

        <div className="min-w-0 space-y-8">
          {!active && !agent.isPending && (
            <div className="rounded-xl border border-dashed border-border p-10">
              <h1 className="font-display text-4xl leading-tight">Split one purchase across your cards — <em>with today’s context.</em></h1>
              <p className="mt-4 max-w-xl text-muted-foreground">Adina turns card features across three time windows into a checkout plan, then checks it against the Adina Split Pay fee and rules engine before a single-use virtual card pays the merchant. Chalk online queries and AI activate when configured; the included demo uses synthetic Plaid-shaped transactions.</p>
            </div>
          )}

          {runs.off && runs.on && (
            <section aria-label="Context comparison" className="rounded-xl border border-border bg-card p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <h2 className="font-display text-2xl">Same $129, two contexts</h2>
                <label className="flex items-center gap-3 text-sm">
                  <span className={cn(!recent && "font-semibold")}>Lifetime only</span>
                  <Switch checked={recent} onCheckedChange={(v) => { setRecent(v); setApproval(null); }} aria-label="Recent context" />
                  <span className={cn(recent && "font-semibold")}>Recent context on</span>
                </label>
              </div>
              <div className="mt-5 grid gap-4 md:grid-cols-2">
                {(["off", "on"] as const).map((k) => {
                  const r = runs[k]!;
                  const ls = edits[k] ?? r.proposal.lines;
                  const chk = r.features.sources.find((s) => s.cardType === "debit");
                  const debitLine = ls.find((l) => l.sourceId === chk?.id);
                  return (
                    <button key={k} type="button" onClick={() => { setRecent(k === "on"); setApproval(null); }}
                      className={cn("rounded-lg border p-4 text-left transition", recent === (k === "on") ? "border-primary ring-2 ring-primary/30" : "border-border opacity-80 hover:opacity-100")}>
                      <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">{k === "on" ? "Recent context on" : "Lifetime features only"}</p>
                      <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-muted">
                        {ls.map((l, i) => <div key={l.sourceId} className={BAR[i % 3]} style={{ width: `${(l.amountCents / MERCHANT.amountCents) * 100}%` }} />)}
                      </div>
                      <ul className="mt-3 space-y-1 text-sm">
                        {ls.map((l, i) => (
                          <li key={l.sourceId} className="flex justify-between gap-2"><span className="flex min-w-0 items-center gap-2"><span className={cn("size-2 shrink-0 rounded-full", BAR[i % 3])} /><span className="truncate">{r.features.sources.find((s) => s.id === l.sourceId)?.name}</span></span><span className="font-mono">{usd(l.amountCents)}</span></li>
                        ))}
                      </ul>
                      <p className="mt-3 text-sm text-muted-foreground">
                        {k === "on" ? <>Sees {usd((chk?.features.find((f) => f.name === "pending_debits_total")?.value ?? 0) * 100)} pending, payday in {chk?.features.find((f) => f.name === "days_until_payday")?.value} days → debit gets {usd(debitLine?.amountCents ?? 0)}.</> : <>No view of today’s balance → debit gets {usd(debitLine?.amountCents ?? 0)}.</>}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {active && live && (
            <section aria-label="Proposed split" className="rounded-xl border border-border bg-card p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-2xl">Adina’s proposed split</h2>
                <span className="rounded-full bg-muted px-3 py-1 font-mono text-xs">{active.proposal.by === "ai" ? "AI · Lovable AI" : "Rules policy · AI unavailable"}{active.proposal.repaired ? " · rounded to rules" : ""}</span>
              </div>
              <p className="mt-2 text-muted-foreground">{active.proposal.summary}</p>
              <div className="mt-6 space-y-6">
                {lines.map((l, i) => {
                  const src = active.features.sources.find((s) => s.id === l.sourceId);
                  const ql = live.ok ? live.quote.lines.find((x) => x.sourceId === l.sourceId) : undefined;
                  return (
                    <div key={l.sourceId}>
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="flex min-w-0 items-center gap-2 font-medium"><span className={cn("size-2.5 shrink-0 rounded-full", BAR[i % 3])} /><span className="truncate">{src?.name}</span><span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase">{src?.cardType}</span></p>
                        <p className="shrink-0 font-mono text-lg">{usd(l.amountCents)}</p>
                      </div>
                      <Slider className="mt-3" aria-label={`Amount on ${src?.name}`} min={0} max={MERCHANT.amountCents} step={100}
                        value={[l.amountCents]} onValueChange={([v]) => { setApproval(null); setEdits((e) => ({ ...e, [key]: rebalance(lines, i, v ?? 0, MERCHANT.amountCents) })); }} />
                      <p className="mt-2 text-sm"><span className="text-muted-foreground">Why: </span>{l.reason}</p>
                      {ql && <p className="mt-1 font-mono text-xs text-muted-foreground">fees {usd(ql.feeCents)} (funding {usd(ql.fundingFeeCents)} + convenience {usd(ql.convenienceFeeCents)}) · charged {usd(ql.totalCents)}</p>}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {active && live && (
            <section aria-label="Fee breakdown" className="grid gap-6 md:grid-cols-2">
              <div className="rounded-xl border border-border bg-card p-6">
                <h2 className="font-display text-2xl">Fee breakdown</h2>
                {live.ok ? (
                  <dl className="mt-4 space-y-2 font-mono text-sm">
                    <Row k="Purchase (virtual card)" v={usd(live.quote.virtualCardAmountCents)} />
                    <Row k="Funding fees" v={usd(live.quote.fundingFeeCents)} />
                    <Row k="Convenience fee (tiered)" v={usd(live.quote.convenienceFeeCents)} />
                    <div className="border-t border-border pt-2"><Row k="Total across cards" v={usd(live.quote.totalCents)} strong /></div>
                    <p className="pt-2 font-sans text-xs text-muted-foreground">Rules: ≥{usd(SPLIT_MIN_ALLOCATION_CENTS)} per card, funds incl. fees, credit 3.00%, debit 2.90% + 30¢.</p>
                  </dl>
                ) : (
                  <p className="mt-4 flex items-start gap-2 text-sm text-destructive"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{live.error}</p>
                )}
                <Button className="mt-6 w-full" size="lg" disabled={!live.ok || approveM.isPending} onClick={() => approveM.mutate()}>
                  {approveM.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Approve & pay {usd(MERCHANT.amountCents)}
                </Button>
                {approval && !approval.ok && <p className="mt-2 text-sm text-destructive">{approval.error}</p>}
              </div>
              <div className="rounded-xl border border-border bg-card p-6">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-2xl">Context used</h2>
                  <span className="flex items-center gap-1 rounded-full bg-muted px-2 py-1 font-mono text-[10px]"><Database className="size-3" />{active.features.source === "chalk" ? "CHALK ONLINE QUERY" : "LOCAL MIRROR"}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{active.features.note}</p>
                <div className="mt-3 space-y-3 text-xs">
                  {active.features.sources.map((s) => (
                    <div key={s.id}>
                      <p className="font-medium">{s.name}</p>
                      <div className="mt-1 space-y-1 font-mono">
                        {s.features.map((f) => (
                          <div key={f.name} className="flex items-baseline justify-between gap-2" title={`${f.name} · ${f.window}`}><span className="text-muted-foreground">{FEATURE_LABELS[f.name] ?? f.name}<sup className="ml-0.5">{f.window}</sup></span><span className="whitespace-nowrap">{f.unit === "usd" ? `$${f.value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : f.unit === "pct" ? `${f.value}%` : f.value}</span></div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {approval?.ok && (
            <section aria-label="Virtual card" className="grid items-center gap-6 rounded-xl border border-border bg-card p-6 md:grid-cols-[340px_minmax(0,1fr)]">
              <div className="aspect-[1.586] rounded-2xl bg-ink p-5 text-ink-foreground shadow-lg">
                <div className="flex justify-between"><span className="font-display text-lg">adina</span><span className="font-mono text-[10px] text-accent">SINGLE-USE · SANDBOX</span></div>
                <p className="mt-8 font-mono text-xl tracking-widest">{approval.card.number}</p>
                <div className="mt-4 flex justify-between font-mono text-xs"><span>CVC {approval.card.cvc}</span><span>Locked to {approval.card.merchant}</span></div>
                <p className="mt-2 font-mono text-xs text-accent">{usd(approval.card.amountCents)} · expires in 15 min</p>
              </div>
              <div>
                <p className="flex items-center gap-2 font-display text-2xl"><Check className="text-primary" />Approved</p>
                <p className="mt-2 text-muted-foreground">One virtual card pays {MERCHANT.name} {usd(approval.card.amountCents)}. Your cards are charged:</p>
                <ul className="mt-3 space-y-1 font-mono text-sm">
                  {approval.quote.lines.map((l) => <li key={l.sourceId} className="flex justify-between gap-3"><span className="truncate">{l.name}</span><span>{usd(l.totalCents)}</span></li>)}
                </ul>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return <div className={cn("flex justify-between gap-3", strong && "font-semibold")}><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>;
}
