# 0004 — Protect confirmed holds with a reason-based cancellation policy

- Status: Accepted
- Recorded: 2026-12-01
- Source: [`docs/product-decisions.md`](../product-decisions.md#17-cancellation-policy)

## Context

Customers can reserve stock before visiting the shop. Once staff confirm a
hold, the shop may have physically set the cards aside and spent staff time on
it. Unrestricted cancellation after confirmation lets a customer release stock
without warning and makes the shop absorb that work.

The platform also needs useful cancellation data without turning it into a
customer-visible rating or a punitive score.

## Decision

- Customer and guest cancellation requires a reason; `OTHER` requires a short
  note.
- Customers may cancel only while the hold is `REQUESTED`. After staff confirm
  it, the customer is told to contact the shop.
- The owner can opt in to post-confirmation cancellation with
  `allow_customer_cancel_after_confirm` (default off), which restores
  cancellation for `CONFIRMED` and `READY` holds.
- Staff cancellation also records a reason from the reservation detail.
- `reservation_out.can_cancel` is the only source of truth for showing the
  customer cancellation button.
- The shop-scoped 30-day reliability summary is internal. It uses labels such
  as `NEW`, `RELIABLE`, `SOME_CANCELLATIONS`, and `FREQUENT_CANCELLATIONS`
  alongside raw counts, and is available only through the staff-only,
  tenant-scoped endpoint.
- Expiries before confirmation and staff cancellations never count against the
  customer.

## Consequences

- Confirmed holds are protected by default while shops can opt into a more
  flexible policy.
- Customers get a clear reason-based flow instead of an unexplained disabled
  button.
- The reliability summary must stay internal and must be read with its raw
  counts; it is not a customer score, public rating, or automated ban rule.
- Mobile and admin copy must agree with the status gate and the owner setting.

See [`backend/README.md`](../../backend/README.md) and the cancellation-policy
tests.
