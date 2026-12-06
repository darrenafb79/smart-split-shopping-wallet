"""Chalk feature set for the Adina Split Pay Agent.

One PaymentSource per card (Plaid account). Features cover three windows:
lifetime (120 days of history), last 7 days, and last 24 hours (live balances / pending).
Deploy with:  chalk apply   (from this folder)
"""
from chalk.features import features, feature
from datetime import timedelta


@features
class PaymentSource:
    id: str                       # Plaid account_id
    card_type: str                # "debit" | "credit"

    # ---- lifetime ----
    avg_daily_balance: float | None = feature(max_staleness=timedelta(days=1))
    avg_monthly_spend: float | None = feature(max_staleness=timedelta(days=1))
    credit_limit: float | None = feature(max_staleness=timedelta(days=1))
    avg_utilization: float | None = feature(max_staleness=timedelta(days=1))
    apr: float | None = feature(max_staleness=timedelta(days=1))
    reward_rate_for_mcc: float | None = feature(max_staleness=timedelta(days=1))

    # ---- last 7 days ----
    spend_7d: float = feature(max_staleness=timedelta(hours=1))
    min_balance_7d: float | None = feature(max_staleness=timedelta(hours=1))

    # ---- last 24 hours (computed at query time) ----
    checking_balance: float | None
    pending_debits_total: float | None
    spend_24h: float
    days_until_payday: int | None
    utilization: float | None
    days_to_statement_close: int | None
