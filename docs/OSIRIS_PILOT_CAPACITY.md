# Osiris five-place atomic checkout cap

**Status:** draft implementation in platform PR #65. The migration is proposed only. No production database, Stripe endpoint, environment variable, or live site was changed.

## Capacity contract

The database ledger is the source of truth for the five places. Checkout first calls a Postgres RPC that takes a row lock on the single capacity record, counts all reserved and paid rows, and inserts a hold in the same transaction. Concurrent calls serialize on that locked row, so only the first five active holds or paid places can proceed.

A hold is created before a Stripe Checkout Session URL is returned. The Checkout Session is configured to expire after 32 minutes. The signed checkout.session.completed webhook marks a reservation paid only when Stripe reports payment_status: paid. The signed checkout.session.expired webhook releases an unpaid hold. If Stripe creation fails, the route attempts cleanup; failed cleanup leaves the hold counted, which can reduce availability but prevents overbooking.

The capacity function returns full when five places are held or paid. A full checkout attempt receives HTTP 409 and cannot create a Stripe session. The checkout page then offers the waitlist only when a valid support address is configured.

## Waitlist and contact

This flow does not collect or store visitor email addresses. The waitlist action opens a mailto draft. Keep OSIRIS_PILOT_WAITLIST_EMAIL unset until the support mailbox is verified. With no configured address, the visitor sees that the waitlist contact route is not available and is asked to check back.

## Required gates before merge or launch

- Obtain an exact-head code review and passing CI on the final PR head.
- Review the SQL and run a PostgreSQL concurrency test against a disposable database. The dedicated ci/database-test job applies the migration to a disposable PostgreSQL 16 service, races ten reservation calls, and checks that exactly five holds are created. It also replays expiry release to verify idempotency. The service is reachable only inside the CI job container; no host port is published. This is a PostgreSQL test, not a hosted Supabase environment test.
- Review and explicitly approve the migration before applying it. This draft does not execute migrations.
- Before production activation, configure the Stripe endpoint to deliver checkout.session.expired as well as the existing completion event. No Stripe endpoint settings were changed.
- Reconcile and expire any legacy Osiris Checkout Sessions created before the capped flow is deployed. Those sessions have no reservation metadata and are outside this ledger.
- Confirm the required production Supabase and Stripe configuration without exposing or changing values.
- Verify the support mailbox before setting OSIRIS_PILOT_WAITLIST_EMAIL.
- Decide whether a refunded paid place remains consumed or can be reopened. The proposed ledger keeps paid places counted.
- Decide whether to add a separately reviewed rate limit or bot-control measure. Anonymous visitors can otherwise occupy all five places for up to 32 minutes without paying.

## Evidence limits

The added application tests cover reservation-before-checkout, full-cap behavior, unavailable-ledger fail-closed behavior, checkout cleanup, paid settlement, and signed expiry handling. The new ci/database-test job exercises the migration on disposable PostgreSQL 16 with ten parallel reservations and duplicate expiry delivery; its result is pending. No production database was used.

## Authority boundary

No merge, production deployment, database migration, Stripe configuration, live purchase, or environment change is authorized by this draft.
