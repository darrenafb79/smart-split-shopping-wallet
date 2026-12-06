# Chalk feature layer

`features.py` + `resolvers.py` define `PaymentSource` features (lifetime / 7d / 24h) from Plaid sandbox data.

    pip install -r requirements.txt
    chalk login && chalk apply

The app calls `POST /v1/query/online` with `payment_source.id` per card at checkout
(see `src/lib/chalk.server.ts`). Without CHALK_* secrets it uses `src/lib/features.ts`, a TypeScript mirror of these resolvers.
