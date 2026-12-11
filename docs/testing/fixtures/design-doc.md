# Payments API v2.3 rollout (test fixture)

## Section one: Goal
Move payments-api to the new ledger schema without downtime.

## Section two: Rollout strategy
1. Deploy v2.3 behind a feature flag, writing to both the old and the new ledger table (dual write).
2. Run the backfill job for 4.8 million rows in batches of 50,000.
3. Shift 5% of reads to the new table, then 25%, 50%, 100%, watching error rate and p99 latency.
4. Turn off dual write one week after 100%.
Open question: the backfill shares the main DB connection pool (max 50).

## Section three: Rollback
Flip the feature flag back; reads return to the old table within one minute. Dual write keeps both tables in sync.
