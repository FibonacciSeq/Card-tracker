# Product decisions — account lifecycle, hold cleanup, wishlist, and special-order pricing

Status: **accepted 2026-11-07**, before the vendor pilot. Customer-side hold
cleanup and the card-level wishlist were accepted **2026-11-30**.

This note closes the account-UX and special-order pricing questions from the
Step 5 release checklist. It is the source of truth for the customer-facing copy
in the mobile app and for the staff-facing conversion copy in the admin.

## 1. Account lifecycle

### 1.1 Sign out on this device

The mobile app sends its access token and the current device's refresh token to
`POST /v1/auth/logout`.

- The backend revokes only the matching refresh-token row. Other devices keep
  their refresh sessions and stay signed in.
- The app removes both stored tokens and the account query cache on this
  device. Device-local guest holds, alerts, special-order tokens, and cart data
  are not deleted.
- The access JWT is not server-revocable per session, so a copied access token
  could still be accepted until its 12-hour expiry. The app deletes its copy,
  and the session can no longer be refreshed.
- If the network call fails, the local session is still cleared. The server-side
  refresh token then expires on its normal 7-day schedule. Use **Sign out all
  devices** while online when a server-side revocation is required.

The logout request body is optional for older clients: when no refresh token is
sent, the backend keeps the previous account-wide revocation behavior.

### 1.2 Sign out everywhere

`POST /v1/me/sessions/revoke-all` revokes every refresh token for the account.

- Every device is signed out after its current access token expires and can no
  longer refresh immediately.
- Already-issued access tokens remain valid until their 12-hour expiry, because
  access tokens are stateless JWTs. This is the same limit as a normal sign-out,
  applied to every device.
- The current device also clears its stored tokens and account query cache.
  Device-local guest data remains.

The mobile confirmation copy says "Every device using this account is signed
out and can no longer refresh its session" rather than claiming instant JWT
invalidation.

### 1.3 Delete account

`DELETE /v1/me` is a **soft close**, not a hard delete. This is deliberate so
shops keep the reservation and special-order history they need for operations
and accounting.

What happens:

| Area | Result |
| --- | --- |
| Account status | The customer row is deactivated (`is_active = false`); it is not physically deleted |
| Sign-in | Password login and OTP verification for the same email return `403 This account is unavailable.` The email is not reusable through the app |
| Sessions | Every refresh token is revoked. Every protected request using an old access token is rejected immediately because `is_active` is checked while resolving the customer |
| Notifications | Email and push delivery stop because the worker only delivers to active customers; queued rows are recorded as skipped |
| Shop records | Reservations, special orders, and restock alerts stay with their tenants and keep the `customer_id` link. They are not reassigned to another account |
| Account profile | Display name, phone, email, and the customer audit history remain in the database. A support-assisted erasure process is still required for a full data-deletion request |
| Device-local data | Guest tokens and guest rows saved on this device remain. The signed-in account cache and stored access/refresh tokens are removed |
| Recovery | There is no self-service reactivation. Re-enabling the account is a support/database action |

Customer-facing copy uses "Delete account" as the action label but explains that
it closes the account, signs out every device, keeps shop history, and leaves
device-local guest data in place. The success message is "Your account is closed
and every device is signed out. Guest items saved on this device remain
available."

### 1.4 Email change

Email change is an identity change, not a security event on shop data:

- the new address must prove ownership with a code sent to that address;
- an address already owned by another account is rejected;
- every existing refresh session is revoked, and the current device receives a
  fresh token pair;
- unowned guest rows matching the new address are claimed;
- device-local guest data is not deleted.

### 1.5 Delete a finished hold

`DELETE /v1/reservations/{id}` (guest token) and
`DELETE /v1/me/reservations/{id}` (customer account) remove a hold from the
customer's view. This is a **soft delete**: `customer_deleted_at` is stamped on
the reservation row; the row is not physically removed.

| Area | Result |
| --- | --- |
| Eligible states | `COMPLETED`, `CANCELLED`, and `EXPIRED` holds; active holds return `409 invalid_state` |
| Customer views | Deleted holds are hidden from account list/detail and guest detail/reference lookup |
| Shop records | The reservation, its lines, stock movements, and staff/tenant history stay intact |
| Local device | The app removes the hold and its stored guest token, so the customer cannot reopen it |
| Repeated delete | Idempotent; deleting an already-hidden hold still succeeds |
| Guest access | Requires `X-Shop-Slug` and `X-Reservation-Token`, the same headers as guest detail/cancel |
| Account audit | Signed-in deletes record `reservation.deleted_for_customer` in the customer audit log |

The confirmation copy says the hold will be removed from "your holds and this
device" and that "the shop keeps its reservation history." Customers can still
pick up or use an active hold; they must cancel or wait for expiry before
deleting it.

### 1.6 Card wishlist

A wishlist entry is a **card**, not an exact shop/variant subscription. The
customer saves a card once and hears about it when any shop stocks any matching
online, non-archived stock row.

| Area | Result |
| --- | --- |
| Scope | One `(user_id, card_id)` row; finish, condition, language, and shop do not split the entry |
| Guest use | The visible list is local-first on the device and works without an account |
| Account sync | Signed-in saves/removals call `/v1/me/wishlist`; local guest entries are pushed on sign-in and restored on other devices |
| Guest notices | Guest entries stay device-local and receive no remote notice until the customer signs in |
| Trigger | Any online, non-archived stock row for the card gains available quantity |
| Delivery | `WISHLIST_STOCK` in-app + push row with shop, card, variant, price, and a card deep link |
| Dedupe | At most one notice per customer per stock row; a new stock row for the card can notify again |
| Removal | `DELETE /v1/me/wishlist/{card_id}` is idempotent; removing a card also removes it from the device list |
| RLS | Customer rows are owner-scoped; the stock-arrival service uses a separate trusted wishlist worker context |

This is intentionally separate from restock alerts (one shop/variant, one-shot)
and favorite-shop subscriptions (one shop, every arriving card). A customer can
use all three without merging their delivery semantics.

### 1.7 Cancellation policy

Cancellation protects the shop's staff time and stock after an order has been
seen. The customer may cancel only while the hold is still `REQUESTED`. Once
staff confirm it, the customer is told to contact the shop; the shop remains in
control of any later cancellation.

| Area | Result |
| --- | --- |
| Reason | Required for customer/guest cancellation; `OTHER` requires a short note |
| Staff cancellation | Also chooses a reason from the reservation detail |
| Owner opt-in | `allow_customer_cancel_after_confirm` (default off) restores cancellation for `CONFIRMED`/`READY` holds |
| Client flag | `reservation_out.can_cancel` is the only source of truth for showing the customer button |
| Reliability | Internal 30-day summary derived from reservation history, never a rating or customer-visible score |
| Labels | `NEW`, `RELIABLE`, `SOME_CANCELLATIONS`, `FREQUENT_CANCELLATIONS`, always alongside raw counts. The shop sees them as "Risk of cancelling": not known yet, low, medium, high |
| Exclusions | Expiries before confirmation and staff cancellations never count against the customer |
| Visibility | `GET /v1/staff/reservations/{id}/customer-reliability` is staff-only and tenant-scoped |

## 2. Special-order conversion pricing

### Decision

An accepted quote is **indicative**. When staff convert an accepted special
order into a reservation, the new hold uses the **current shelf price** of the
matching stock row.

### Rationale

- Special orders are sourcing requests. The shop quotes before it owns the card,
  and the card may be acquired later at a different market cost.
- Conversion creates an ordinary reservation tied to a stock row. Using the
  shelf price keeps stock, reservations, and in-store pricing consistent.
- The platform does not take payment or hold funds, so the quote is not a
  financial contract. A store that wants to change the price can decline and
  re-quote before conversion.

### Customer-facing copy

- A quote card is labelled as an indicative quote and says: "When the shop
  converts it, the hold uses the card's current shelf price."
- The accepted state says the shop will reserve the card at its current shelf
  price.
- The converted state points the customer at the new reservation reference so
  they can open the hold and see its total.

### Staff-facing copy

- The quote form says the price is indicative and conversion uses the shelf
  price.
- The convert form says the card must already be in stock for the same variant
  and that the hold uses the current shelf price. When the customer typed the
  card's name instead of choosing a card, staff choose it from their stock here.
- The special-orders page repeats that quotes are not price locks.

### Follow-up before a larger rollout

If pilot shops ask for price locks, implement them explicitly: store a quote
currency and per-copy price snapshot, show the price difference at conversion,
and require an explicit confirmation before creating the hold. Do not make the
quote authoritative implicitly.
