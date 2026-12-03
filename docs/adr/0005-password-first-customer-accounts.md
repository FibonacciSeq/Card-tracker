# 0005 — Use password-first customer accounts with OTP verification

- Status: Accepted
- Recorded: 2026-11-13

## Context

The first customer-account slice used an email OTP for every sign-in. That made
the account frictionless but meant every sign-in depended on email delivery,
the notification worker, and inbox access. Customers also asked for a normal
password flow that works across devices without waiting for a code.

Email remains the account identity and must still be verified. Password reset,
email change, and first-time signup need a trusted proof that the customer owns
the address.

## Decision

- Customer accounts are password-first. Signup verifies the email with a
  six-digit OTP, then sets a password.
- Returning customers sign in with email + password. Everyday sign-in sends no
  email.
- OTPs are limited to signup verification, password reset, and email change.
- OTP challenges carry a purpose (`login`, `signup`, `password_reset`, and
  `email_change`), and purposes are isolated so a code for one flow cannot be
  replayed in another.
- Password reset and email change revoke existing refresh sessions and issue a
  fresh session where appropriate.
- Access tokens are short-lived JWTs; refresh tokens are opaque, server-side,
  rotate on use, and support per-device logout plus revoke-all.
- A legacy passwordless account can set its first password through the same
  signup-verification flow.
- Deleting an account is a documented soft close that revokes sessions, stops
  delivery, and keeps shop history.

## Consequences

- Sign-in no longer depends on email delivery or the worker being healthy.
- Email verification, reset, and email-change still depend on the notification
  worker and production SMTP; those paths are part of pre-pilot checks.
- Signup is slightly longer because email verification precedes password
  creation.
- Existing OTP-only design notes are historical. Current behaviour is defined
  by this record, [`docs/product-decisions.md`](../product-decisions.md), and
  [`docs/customer-accounts.md`](../customer-accounts.md).

See [`docs/customer-accounts.md`](../customer-accounts.md) and the backend
customer-password tests.
