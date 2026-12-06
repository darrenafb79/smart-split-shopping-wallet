# Adina Split Pay Agent

A standalone MomenTUM hackathon demo that splits one checkout across a shopper's debit and credit cards. It uses contextual card features to protect cash flow, applies the Adina Split Pay fee engine, and issues a simulated single-use virtual card for the merchant.

## Try the demo

Open `/` and choose **Let Adina split it** on the $129.00 checkout. The app runs the same proposal twice:

- **Lifetime only:** long-run balance, spend, utilization, APR, and rewards produce an approximately even split.
- **Recent context on:** 7-day and 24-hour features expose $1,488.40 in pending debits and payday in 3 days. The policy keeps the debit card at $0 and moves the purchase to credit cards with headroom.

Use the comparison cards or toggle to switch contexts, adjust allocations with the sliders, inspect fees, and approve the split. No account or real payment is required.

## Data and integrations

The included shopper is deterministic synthetic data shaped like Plaid `/accounts/get`, `/transactions/get`, and `/liabilities/get` responses. It is not a live Plaid connection.

`chalk/features.py` and `chalk/resolvers.py` define the `PaymentSource` feature set and Plaid-backed online resolvers. At checkout, the app queries Chalk separately for every card and requests only the features available in the selected context window. If Chalk is not configured or cannot serve the query, the UI labels the result **LOCAL MIRROR** and uses the matching TypeScript implementation in `src/lib/features.ts`.

The proposal uses Lovable AI Gateway when available. If the AI call cannot run, the UI labels the deterministic alternative **Rules policy · AI unavailable**. Every AI or rules proposal must pass the same quote engine before approval.

## Chalk setup

Install the official Chalk CLI, deploy from `chalk/`, and save these backend secrets in Lovable:

- `CHALK_CLIENT_ID`
- `CHALK_CLIENT_SECRET`
- `CHALK_ENVIRONMENT_ID`
- `CHALK_API_SERVER` (optional; defaults to `https://api.chalk.ai`)

The CLI reads `CHALK_CLIENT_ID`, `CHALK_CLIENT_SECRET`, and optionally `CHALK_ENVIRONMENT` / `CHALK_API_SERVER` from its own environment:

```sh
python3 -m pip install -r chalk/requirements.txt
cd chalk
chalk apply
```

The app server reads secrets only inside its server-side execution path. Publish after changing secrets if the published app should use the new values.

## Checks

```sh
bunx vitest run src/test/split-rules.test.ts src/test/app-routing.test.tsx
```

The tests cover minimum allocations, debit and credit funding fees, pending-debit context, proposal validity, and the index route.

## Stack

TanStack Start, React, TypeScript, Tailwind CSS, Chalk feature definitions and online queries, Lovable AI Gateway, and the Adina Split Pay quote engine. Virtual-card issuance and all money movement are sandbox simulations.
