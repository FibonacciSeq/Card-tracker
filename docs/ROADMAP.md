# Roadmap

Forward-looking work for the Card Tracker platform. Implemented changes and
dated validation history live in [`../CHANGELOG.md`](../CHANGELOG.md); the
current status is in [`../STATUS.md`](../STATUS.md).

## Next steps

### Step 5 — customer mobile app (mostly implemented)

The password-signup, sign-in, and reset flows are working behind a mandatory
gate, including QR/deep-link entry, card detail, restock alerts, special orders,
`/v1/me`, guest-row claiming, and account profile update/deletion. The app also
includes push
notification support, persisted query caching, locale selection, a
Playwright smoke check for the web build, signed-in session persistence with
refresh-token rotation, the customer notification preferences flow (display
name, phone, push/email toggles, quiet hours, and opt-out state), a signed-in
notification delivery log with active/revoked push-device diagnostics, and
public-storefront app links with a custom-scheme fallback.

Universal links and install flow are now configured around a canonical public
HTTPS app URL (`https://app.cardtracker.local` by default, overridable per
deployment), while the legacy `cardtracker://shop/...` scheme remains available
as a direct app fallback. The printed shop code opens the HTTPS address, which
works for customers who land in the browser and customers who already have the
app installed.

The current app work is in final QA/pilot-readiness polish rather than core
missing functionality. The notification-quality slice is implemented:
queued email/push deliveries honor a customer's opt-out, quiet hours, and
per-channel toggles, and the account now exposes per-channel delivery status,
sanitized failures, and push-token diagnostics. A disabled profile cannot
receive delivery while still keeping the rest of the flow intact.

Account lifecycle and special-order pricing decisions are closed as of
2026-11-07 in [`product-decisions.md`](product-decisions.md): logout
is per-device with an account-wide fallback for older clients, revoke-all ends
every session, delete is a documented soft close, and conversion uses the
current shelf price rather than the indicative quote. The next app task is
offline/cache safety.

### Recommended next steps — small, ordered tasks

Complete these in order. Each step has a concrete deliverable or pass condition;
do not begin a vendor pilot until the pre-pilot gates below pass.

1. Account lifecycle and session safety — **implemented 2026-11-07**
   - Refresh tokens rotate on use; logout revokes only this device when its
     refresh token is sent, while revoke-all ends every session.
   - Email changes require an OTP sent to the new address, reject addresses
     owned by another account, rotate sessions, and re-claim matching guest rows.
   - Account deletion is a documented soft close that revokes every session,
     stops delivery, and keeps shop history.
   - Customer audit rows cover logins, refreshes, profile updates, email changes,
     deletion, logout, and session revocation.
   - Acceptance met: behavior and customer-facing copy agree, and a revoked
     session cannot keep refreshing.

2. Account profile and notifications settings — **implemented**
   - Dedicated profile settings cover display name, phone, push/email toggles,
     quiet hours, and opt-out state.
   - Acceptance met: profile and preference changes stay consistent with account
     and guest-row claiming rules.

3. Universal links and install flow — **configured; production validation remains**
   - Canonical HTTPS app links and the custom-scheme fallback are wired through
     the admin QR panel and mobile parser.
   - Remaining production checks are split into steps 3.1–3.4 below.

4. Push/email notification quality — **implemented 2026-11-06**
   - `/v1/me/notifications` exposes per-channel delivery status, rendered
     titles, attempts, timestamps, and sanitized errors with cursor pagination.
   - `/v1/me/push-tokens` exposes active/revoked devices, failure counts, last
     failure time, and sanitized errors without returning the raw token.
   - The mobile notification screen shows the delivery log and device health,
     links back to preferences, and supports opt-out/re-enable flows.
   - Per-channel preferences, quiet hours, and opt-out were already implemented.
   - Acceptance met: a user can see notification status and safely opt out or
     re-enable delivery.

5. Offline and sync reliability — **implemented 2026-11-08**
   - The app hydrates a persisted React Query snapshot on cold launch, so
     previously loaded shop, card, hold, alert, and account data can render
     without a live request.
   - Guest rows remain device-local. When a signed-in account exposes a row with
     the same id, the account copy wins for display while the guest copy stays
     intact in local storage and is never silently overwritten.
   - Sign-out, account switch, email change, deletion, and successful guest-row
     claiming cancel account-scoped queries and rewrite or remove the persisted
     snapshot. Guest data and the cart are deliberately kept.
   - Writes are not queued as offline edits; create/accept/cancel actions still
     require a live API request.
   - Focused Vitest coverage exists for snapshot persistence, malformed-payload
     handling, serialized writes, account-cache clearing, and guest/account
     merge rules.

Implementation and QA task list (in order):

1. **Close product and account-UX decisions — implemented 2026-11-07**
   - 1.1 `product-decisions.md` records sign-out, sign-out-everywhere,
     delete-account, email-change, and session-restoration behavior.
   - 1.2 Mobile uses confirmation modals with copy that matches the actual
     behavior; failure paths keep the session and show the error.
   - 1.3 Special-order conversion explicitly uses the current shelf price; the
     quote is documented and labelled as indicative in mobile and admin.
   - **Acceptance met:** behavior and customer-facing copy agree, and the
     pricing rule is explicit.

2. **Finish offline/cache safety — implemented 2026-11-08**
   - 2.1 Mobile documents cached-read behavior and that writes are not queued
     offline.
   - 2.2 Guest data stays device-local; account rows win id conflicts without
     deleting or overwriting the guest copy.
   - 2.3 Account-scoped caches are cleared and the persisted snapshot rewritten
     on sign-out, account switch, email change, deletion, and guest-row claiming.
   - 2.4 Vitest covers snapshot persistence, malformed payloads, serialized
     writes, account-cache clearing, and guest/account merge rules.
   - **Done when:** stale account data cannot appear after identity changes,
     and offline edits have a predictable outcome. **Met:** cached reads are
     available, and writes are never presented as saved without a live API
     response.

3. **Prepare production app links and delivery**
   - 3.1 Choose and configure the public HTTPS app domain and hosting for the
     mobile web page and platform association files.
   - 3.2 Deploy the admin with `admin/public/_headers` (or equivalent CSP and
     security headers) enabled.
   - 3.3 Verify QR links and app links on a real Android and iOS device both
     with the app installed and from a fresh browser; record the tested URLs
     and results.
   - 3.4 Configure production SMTP and push-provider credentials; send and
     verify OTP email and push notifications, including opt-out behavior.
   - **Done when:** real-device links route correctly and the production
     notification path is exercised end to end.

4. **Run the signed-in multi-device smoke**
   - 4.1 Build/install the development app on two devices and sign into the
     same test customer account.
   - 4.2 Check session restore, refresh, sign-out, revoke-all, and email-change
     behavior across both devices.
   - 4.3 Check profile/preferences, notification history, push-device
     diagnostics, and one customer action visible across devices.
   - 4.4 Record failures, fix blockers, and repeat the failed cases.
   - **Done when:** both devices show consistent account state, revoked refresh
     sessions cannot refresh, and a deleted account is rejected on the next
     protected request.

5. **Complete pre-pilot operational checks**
   - 5.1 Run the PostgreSQL-only suite and migration round trip using the
     production-like non-owner application role.
   - 5.2 Confirm managed-database backups and a restore procedure; document
     deployment, rollback, and support contacts.
   - 5.3 Verify notification failures and retries can be inspected, and define
     who responds to a delivery or account-access incident.
   - **Done when:** the deployment has a tested recovery path and an owner for
     operational follow-up.

6. **Pilot with one shop, then expand**
   - 6.1 Onboard one vendor first; verify its owner login, stock setup, contact
     details, and notification settings.
   - 6.2 Complete an owner + customer test path: browse, reserve, process the
     reservation, cancel/complete as appropriate, and verify customer updates.
   - 6.3 Review issues and operational effort before onboarding a second shop;
     use manual billing during this limited pilot.
   - **Done when:** the first shop completes the end-to-end path without a
     tenant-isolation, data-loss, or severe customer-notification issue.

7. **Scale only after pilot evidence**
   - Add monitoring for notification failures, token expiration, and
     rate-limit events; review operational edge cases with pilot feedback.
   - Rate limits are shared through PostgreSQL; move them to Redis only if load asks for it.
   - Monitor staff notification volume and add per-event preferences if the
     pilot inbox becomes noisy; customer in-app and push notifications remain
     the primary delivery channels.
   - **Done when:** observed pilot needs are addressed and multi-worker behavior
     is deliberately supported before scaling.

### Later roadmap

- Shop directory and theming polish across brands.
- Subscription automation, entitlements, and a platform-admin API.
- Raspberry Pi in-store node (optional, never the public server).
- Premium modules: online payments, shipping, white-label apps, more games.
