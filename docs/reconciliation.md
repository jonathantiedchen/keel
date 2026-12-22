# Reconciliation foundations

Implemented locally on 2026-11-17. Correct the underlying records before relying on warnings or AI explanations.

Follow-up on 2026-11-21: manual goals, a simpler overview and portable backup/restore are implemented. See [goals and recovery](backup-and-goals.md). The sections below describe the initial foundation and its remaining reconciliation limits.

## Bank ingestion

- Enable Banking `entry_reference` identifies an observation across syncs. `transaction_id` is a volatile details handle, not a unique transaction identifier.
- Stable references update an existing transaction when its facts change. Manual categories remain intact; selected provider evidence and prior evidence revisions are retained in the encrypted database.
- Exact CSV/API observations on the same Keel account can share records, preserving the number of legitimate identical transactions. Differing descriptions and duplicate account identities still need reconciliation.
- Missing immutable references use content plus occurrence order. This cannot reliably identify later corrections to those facts.
- Sync retains account identifiers, counterparty account references when supplied, and all balance types with separate provider and fetch timestamps. It prefers booked balances; failures retain the last known value and report a warning.
- Repeated pagination cursors or an exhausted page limit abort importing the affected account. Earlier accounts in the same sync may already have completed.
- New evidence is collected on subsequent syncs. This change does not backfill all history or remove existing duplicates. Normal sync still uses a ten-day overlap.

## Review and accounting

Review offers transfer and purchase candidates; none are newly confirmed automatically. Amount and date provide a candidate, not proof of identity. Multiple competing matches are explicitly identified, and broker account names appear alongside trade names.

- Confirmed own-account transfers exclude both legs from income and spending. Broker funding does not itself count as investing.
- Confirmed purchase links exclude the payment from cash-flow spending while the asset purchase remains invested once. Budget allocations continue to match outgoing payments according to the user's budget filters.
- A payment and a target can each have only one confirmed link. Unlinking restores separate treatment and dismisses that pair from future suggestions.
- Changes to source amount, date or currency, or to purchase facts, invalidate affected confirmations. Deleting a purchase removes its link and restores the payment's treatment.
- Existing automatic transfer links remain visible and can be unlinked. Decisions and corrections have an audit history.

Scope: transfers within three days; full-amount purchases within seven days in the same currency. Cross-currency transfers are approximate candidates using stored FX rates and require user review. No implied exchange fee is created from a rate difference.

Still open: split/partial payments, cross-currency purchases, explicit fee reconciliation, sales/dividends/refunds, account merging, historical duplicate cleanup, restoring dismissed candidates in the UI, scalable/paginated review, and exposing all saved source evidence in the interface.

## Lunar goals

Lunar documents goals as allocations inside the primary account; movements to a goal do not appear as bank transactions. Consequently, Keel cannot reconstruct a goal's balance from ordinary bank transactions alone. Recommended next step: manually maintained goals/reserved amounts attached to an existing account, counted as an allocation of its balance rather than extra money. Do not label these allocations as live bank-synced balances.

Sources:

- [Enable Banking API reference](https://enablebanking.com/docs/api/reference/)
- [Lunar goals](https://support.lunar.app/da/articles/6290490-saet-et-mal-for-din-opsparing)
- [Lunar account API](https://docs.openbanking.lunar.app/api-overview/accounts)
- [Lunar third-party registration](https://docs.openbanking.lunar.app/registration/register)

## Verification

Regression coverage checks stable-reference corrections, evidence revisions, volatile handles, import multiplicity, CSV/API adoption in both orders, explicit transfer review, invalidation after corrections, purchase counting, deletion cleanup and competing claims. Browser testing used a separate in-memory database: confirming a EUR 200 transfer and a EUR 1,000 coin purchase produced EUR 0 spending and EUR 1,000 invested; unlinking the coin restored EUR 1,000 spending.
