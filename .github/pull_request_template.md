## What changed

<!-- Short description of the change. -->

## Why

<!-- The problem this solves, or a link to the issue. -->

## Checklist

- [ ] Legacy checks pass when touching `legacy/` Python/Tkinter (`make check`, `make security`)
- [ ] Backend checks pass when touching `backend/` (Ruff, format, mypy, pytest)
- [ ] Admin checks pass when touching `admin/` (lint, typecheck, build, Playwright)
- [ ] Mobile checks pass when touching `mobile/` (lint, typecheck, web export, expo-doctor)
- [ ] Contracts regenerated when touching the API schema (`make contracts-check`)
- [ ] Markdown links resolve when touching docs (`make docs-check`)
- [ ] Added or updated tests for the change
- [ ] Updated `STATUS.md`, `CHANGELOG.md`, or the relevant `docs/`/README page if behaviour or setup changed
- [ ] No customer data, `cardtracker_shop.db`, `cardtracker_platform.db`, or `image_cache/` committed
