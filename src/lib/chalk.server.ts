import { FEATURE_OUTPUTS, computeLocalFeatures, type SourceFeatures } from "./features";
import { ACCOUNTS } from "./demo-data";

export type FeatureResult = { source: "chalk" | "local-mirror"; note: string; sources: SourceFeatures[] };

async function chalkToken(server: string, clientId: string, clientSecret: string) {
  const res = await fetch(`${server}/v1/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }),
  });
  if (!res.ok) throw new Error(`Chalk token ${res.status}`);
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("Chalk token missing");
  return json.access_token;
}

// Online query per payment source at checkout time.
export async function getPaymentSourceFeatures(recentContext: boolean): Promise<FeatureResult> {
  const clientId = process.env["CHALK_CLIENT_ID"];
  const clientSecret = process.env["CHALK_CLIENT_SECRET"];
  const envId = process.env["CHALK_ENVIRONMENT_ID"];
  const server = process.env["CHALK_API_SERVER"] ?? "https://api.chalk.ai";
  const local = computeLocalFeatures(recentContext);
  if (!clientId || !clientSecret || !envId) {
    return { source: "local-mirror", note: "Chalk credentials not set — using the local mirror of chalk/resolvers.py.", sources: local };
  }
  try {
    const token = await chalkToken(server, clientId, clientSecret);
    const sources = await Promise.all(
      local.map(async (s) => {
        const wanted = FEATURE_OUTPUTS[s.cardType].filter((f) => recentContext || f.window === "lifetime");
        const res = await fetch(`${server}/v1/query/online`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}`, "x-chalk-env-id": envId },
          body: JSON.stringify({
            inputs: { "payment_source.id": s.id },
            outputs: wanted.map((f) => `payment_source.${f.name}`),
            query_name: recentContext ? "split_pay_checkout_recent" : "split_pay_checkout_lifetime",
          }),
        });
        if (!res.ok) throw new Error(`Chalk query ${res.status}`);
        const json = (await res.json()) as { data?: Array<{ field: string; value: unknown }>; errors?: unknown[] };
        if (json.errors && json.errors.length) throw new Error(`Chalk errors: ${JSON.stringify(json.errors).slice(0, 300)}`);
        const byField = new Map((json.data ?? []).map((d) => [d.field.replace(/^payment_source\./, ""), d.value]));
        return { ...s, features: wanted.map((f) => ({ ...f, value: Number(byField.get(f.name) ?? 0) })) };
      }),
    );
    return { source: "chalk", note: `Chalk online query · ${sources.length} payment sources · env ${envId.slice(0, 6)}…`, sources };
  } catch (e) {
    console.error("Chalk online query failed", e);
    return { source: "local-mirror", note: "Chalk query failed — fell back to the local mirror of chalk/resolvers.py.", sources: local };
  }
}

export const ACCOUNT_IDS = ACCOUNTS.map((a) => a.account_id);
