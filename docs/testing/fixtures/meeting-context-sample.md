# Payments API v2.3 release (sample context for testing)

I own the payments-api service. The v2.3 release goes out this week.

## What changed
- Moved to the new ledger schema with dual write behind the feature flag `ledger_v2`.
- Added a retry budget: at most 2 retries per request, only for idempotent calls.
- Raised the DB connection pool from 30 to 50.

## Testing
- Load tested in staging at 2x normal traffic: p99 latency 180 ms, no errors.
- The backfill job was tested on a 10% copy of production data only. A full-size backfill has not been run yet.

## Rollback
- Flip `ledger_v2` off; reads go back to the old table within one minute. No data loss, because dual write keeps both tables in sync.

## Known issue
- The backfill job shares the main DB connection pool. Under load this can exhaust the pool and cause 503s. A separate pool for the job is planned but not done.
