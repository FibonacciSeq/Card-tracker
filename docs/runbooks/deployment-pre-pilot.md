# Deployment and pre-pilot runbook

This runbook covers a production-like platform deployment and the gates before
the first vendor pilot. It does not cover the frozen legacy desktop app; see
[`legacy-sqlserver.md`](legacy-sqlserver.md) for that.

## 1. Prepare artifacts and configuration

- Build the admin app with `cd admin && npm run build`. Confirm no `.map`
  files are in `dist/` and that the static host serves `admin/public/_headers`
  (or equivalent CSP/security headers). Add the API origin to `connect-src`
  when it is cross-origin.
- Build/export the mobile web preview with `cd mobile && npm run export:web`.
  Native builds use EAS or the Expo toolchain.
- Run `make contracts-check` in the release commit. Generated contract drift
  means the API schema and client types are out of sync.
- Configure secrets from `.env.example` and the component READMEs. Never commit
  real secrets. Confirm the JWT and OTP signing keys are distinct and strong
  outside development.
- Configure the canonical HTTPS app domain and platform association files.
  Keep the `cardtracker://` scheme as a fallback for older QR codes.
- Configure production SMTP and push-provider credentials. Decide who owns
  delivery incidents.

## 2. Database

- Use PostgreSQL in production. SQLite is only for development and tests.
- Run Alembic migrations as the schema owner: `cd backend && alembic upgrade
  head`.
- Run the API and workers as the separate non-owner/non-superuser application
  role used by Compose. Confirm RLS is enabled and forced on all tenant tables.
- Verify the migration round trip on a copy of the database, including
  `0024_cancellation_policy` and the notification policies.
- Confirm a backup exists and a restore has been tested. Record where backups
  live, how to request one, and who can restore.

## 3. Automated gates

Run in the release commit:

```bash
pre-commit run --all-files
make contracts-check
make test-backend
make test-backend-postgres
make test-admin
make test-mobile
```

CI additionally runs the legacy and SQL Server workflows. A change touching
only the platform still needs the generated contract to be current.

## 4. Application smoke checks

With the production-like deployment and non-owner role:

1. `GET /health` responds.
2. Staff sign-in works with the seeded/onboarded owner account; a wrong
   password is rejected.
3. The public shop directory and a shop storefront return stock with correct
   availability and price.
4. Create a guest hold, confirm and complete it in the admin, and verify the
   stock movement and notification state.
5. Cancel a `REQUESTED` hold with a reason; verify the cancel button is hidden
   after confirmation unless the owner opts in.
6. Create a special order, quote it, convert it, and verify the reservation uses
   the current shelf price.
7. Sign up a customer with email + password; complete the signup OTP, reset,
   and email-change paths with real SMTP.
8. Register a push device and verify an in-app + push notification arrives and
   appears in the delivery log.
9. Open the admin notification inbox as staff and verify unread counts and
   mark-as-read.
10. Scan a QR code and open an app link on a real Android and iOS device, both
    with the app installed and from a fresh browser.

## 5. Operational readiness

- Confirm notification failures, retries, and push-device diagnostics can be
  inspected.
- Confirm there is an owner for delivery/account-access incidents and a
  documented escalation path.
- Review rate limits: OTP and guest-create limits are in-process, so a
  multi-worker deployment needs Redis or equivalent before scaling.
- Review staff notification volume; add per-event preferences if the inbox is
  noisy.
- Run the signed-in multi-device session smoke: restore, refresh, logout,
  revoke-all, email change, and a customer action visible on both devices.

## 6. Pilot and rollback

- Onboard one shop first. Verify owner login, stock setup, contact details,
  notification settings, and the owner + customer end-to-end path.
- Use manual billing during the limited pilot.
- Review issues and operational effort before onboarding a second shop.
- Roll back by deploying the previous release artifacts and restoring the last
  verified database backup. Do not hand-edit migrations in a rollback; use the
  migration round trip already tested in step 2.
- Record tested URLs, device results, failures, and fixes in the pilot log.

Forward-looking work is tracked in [`../ROADMAP.md`](../ROADMAP.md).
