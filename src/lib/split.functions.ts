import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { MERCHANT } from "./demo-data";
import { getPaymentSourceFeatures } from "./chalk.server";
import { engineSources, proposeSplit, tryQuote } from "./agent.server";

export const runSplitAgent = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ recentContext: z.boolean() }).parse(d))
  .handler(async ({ data }) => {
    const features = await getPaymentSourceFeatures(data.recentContext);
    const proposal = await proposeSplit(MERCHANT.amountCents, features.sources);
    return { recentContext: data.recentContext, features, proposal, engineSources: engineSources(features.sources) };
  });

export const approveSplit = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ recentContext: z.boolean(), lines: z.array(z.object({ sourceId: z.string(), amountCents: z.number().int(), reason: z.string() })) }).parse(d),
  )
  .handler(async ({ data }) => {
    const features = await getPaymentSourceFeatures(data.recentContext);
    try {
      const quote = tryQuote(MERCHANT.amountCents, data.lines, features.sources);
      const digits = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b % 10).join("");
      const exp = new Date(Date.now() + 15 * 60 * 1000);
      return {
        ok: true as const,
        card: {
          number: `4000 0566 ${digits.slice(0, 4)} ${digits.slice(4)}`,
          cvc: String(100 + (crypto.getRandomValues(new Uint16Array(1))[0] ?? 0) % 900),
          expiresAt: exp.toISOString(),
          amountCents: quote.virtualCardAmountCents,
          merchant: MERCHANT.name,
        },
        quote,
      };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : "Split rejected" };
    }
  });
