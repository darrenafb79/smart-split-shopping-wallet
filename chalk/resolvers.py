"""Resolvers pulling Plaid sandbox data. The app's src/lib/features.ts mirrors this logic
for running without Chalk credentials. Set PLAID_CLIENT_ID / PLAID_SECRET / PLAID_ACCESS_TOKEN
as Chalk secrets (chalk secrets set ...)."""
import os
from datetime import date, timedelta
from chalk import online
from plaid.api import plaid_api
from plaid import ApiClient, Configuration, Environment
from plaid.model.accounts_get_request import AccountsGetRequest
from plaid.model.transactions_get_request import TransactionsGetRequest
from plaid.model.liabilities_get_request import LiabilitiesGetRequest

from features import PaymentSource

LIFETIME_DAYS = 120
MERCHANT_CATEGORY = "GENERAL_MERCHANDISE"
REWARDS = {"cc_rewards": {"GENERAL_MERCHANDISE": 0.03}, "default": {"GENERAL_MERCHANDISE": 0.015}}
PAYROLL_CADENCE_DAYS = 14


def _plaid():
    cfg = Configuration(host=Environment.Sandbox, api_key={
        "clientId": os.environ["PLAID_CLIENT_ID"], "secret": os.environ["PLAID_SECRET"]})
    return plaid_api.PlaidApi(ApiClient(cfg)), os.environ["PLAID_ACCESS_TOKEN"]


def _account(account_id: str):
    client, token = _plaid()
    accts = client.accounts_get(AccountsGetRequest(access_token=token)).accounts
    return next(a for a in accts if a.account_id == account_id)


def _txns(account_id: str, days: int):
    client, token = _plaid()
    end = date.today(); start = end - timedelta(days=days)
    res = client.transactions_get(TransactionsGetRequest(access_token=token, start_date=start, end_date=end))
    return [t for t in res.transactions if t.account_id == account_id]


@online
def card_type(id: PaymentSource.id) -> PaymentSource.card_type:
    return "debit" if str(_account(id).type) == "depository" else "credit"


@online
def lifetime_debit(id: PaymentSource.id) -> PaymentSource.avg_daily_balance:
    acct = _account(id)
    if str(acct.type) != "depository":
        return None
    posted = [t for t in _txns(id, LIFETIME_DAYS) if not t.pending]
    bal, total = acct.balances.current, 0.0
    for back in range(LIFETIME_DAYS):
        day = date.today() - timedelta(days=back)
        total += bal
        bal += sum(t.amount for t in posted if t.date == day)
    return round(total / LIFETIME_DAYS, 2)


@online
def avg_monthly_spend(id: PaymentSource.id) -> PaymentSource.avg_monthly_spend:
    spend = sum(t.amount for t in _txns(id, LIFETIME_DAYS) if t.amount > 0 and not t.pending)
    return round(spend / LIFETIME_DAYS * 30, 2)


@online
def credit_terms(id: PaymentSource.id) -> PaymentSource(
        PaymentSource.credit_limit, PaymentSource.apr, PaymentSource.reward_rate_for_mcc,
        PaymentSource.avg_utilization, PaymentSource.days_to_statement_close):
    acct = _account(id)
    if str(acct.type) != "credit":
        return PaymentSource(credit_limit=None, apr=None, reward_rate_for_mcc=None,
                             avg_utilization=None, days_to_statement_close=None)
    client, token = _plaid()
    liab = client.liabilities_get(LiabilitiesGetRequest(access_token=token)).liabilities.credit
    card = next((c for c in liab if c.account_id == id), None)
    apr = card.aprs[0].apr_percentage if card and card.aprs else None
    close = card.last_statement_issue_date + timedelta(days=30) if card else date.today()
    spend = sum(t.amount for t in _txns(id, LIFETIME_DAYS) if t.amount > 0) / LIFETIME_DAYS * 30
    table = REWARDS["cc_rewards"] if "rewards" in acct.name.lower() else REWARDS["default"]
    return PaymentSource(
        credit_limit=acct.balances.limit, apr=apr,
        reward_rate_for_mcc=table.get(MERCHANT_CATEGORY, 0.01) * 100,
        avg_utilization=round(spend / acct.balances.limit * 100, 2),
        days_to_statement_close=max(0, (close - date.today()).days))


@online
def recent_spend(id: PaymentSource.id) -> PaymentSource(PaymentSource.spend_7d, PaymentSource.spend_24h):
    t7 = _txns(id, 7)
    today = date.today()
    return PaymentSource(
        spend_7d=round(sum(t.amount for t in t7 if t.amount > 0), 2),
        spend_24h=round(sum(t.amount for t in t7 if t.amount > 0 and t.date >= today), 2))


@online
def live_balances(id: PaymentSource.id) -> PaymentSource(
        PaymentSource.checking_balance, PaymentSource.pending_debits_total,
        PaymentSource.min_balance_7d, PaymentSource.utilization, PaymentSource.days_until_payday):
    acct = _account(id)
    txns = _txns(id, 30)
    if str(acct.type) == "depository":
        pending = round(sum(t.amount for t in txns if t.pending and t.amount > 0), 2)
        payroll = sorted([t.date for t in txns if t.amount < 0 and "PAYROLL" in t.name.upper()])
        since = (date.today() - payroll[-1]).days if payroll else 0
        return PaymentSource(
            checking_balance=acct.balances.current, pending_debits_total=pending,
            min_balance_7d=acct.balances.current - pending, utilization=None,
            days_until_payday=PAYROLL_CADENCE_DAYS - since % PAYROLL_CADENCE_DAYS)
    return PaymentSource(checking_balance=None, pending_debits_total=None, min_balance_7d=None,
                         utilization=round(acct.balances.current / acct.balances.limit * 100, 2),
                         days_until_payday=None)
